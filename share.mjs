import { effects, features, music, newGift, themes } from './order.mjs';

export const textLimits = { to: 24, from: 24, message: 220, letter: 280, introText: 45, outroText: 45 };
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const textBytesLimit = 1850;
const photoEnvelopeLimit = 2830;
const sealedPhotoVersion = 'e2';
const sealedAlbumVersion = 'e3';
const limits = { e1: textBytesLimit, e2: photoEnvelopeLimit, e3: photoEnvelopeLimit };
const formats = { e1: 'xmas-gift/v1', e2: 'xmas-gift/photo/v2', e3: 'xmas-gift/photos/v3' };
const associatedData = (version) => encoder.encode(formats[version]);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const invalid = () => Error('链接不完整或格式不正确。请向送礼人重新索取原链接。');

export function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decode(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw invalid();
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
  if (encode(bytes) !== text) throw invalid();
  return bytes;
}

function flags(input, options) {
  return Object.fromEntries(Object.keys(options).map((key) => [key, input?.[key] !== false]));
}

export function cleanGift(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const gift = newGift();
  for (const [field, max] of Object.entries(textLimits)) {
    const value = input[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > max) throw invalid();
    gift[field] = value.trim();
  }
  if (typeof input.theme === 'string' && own(themes, input.theme)) gift.theme = input.theme;
  if (typeof input.music === 'string' && own(music, input.music)) gift.music = input.music;
  gift.effects = flags(input.effects, effects);
  gift.features = flags(input.features, features);
  return gift;
}

export function fromPlaintext(bytes) {
  return cleanGift(JSON.parse(decoder.decode(bytes)));
}

export function shareBytes(gift) {
  const safe = cleanGift(gift);
  const fields = Object.entries(safe).filter(([key, value]) => key !== 'photos' && key !== 'effects'
    && key !== 'features' && value !== '');
  const data = Object.fromEntries(fields);
  for (const kind of ['effects', 'features']) {
    const disabled = Object.entries(safe[kind]).filter(([, enabled]) => !enabled);
    if (disabled.length) data[kind] = Object.fromEntries(disabled);
  }
  const bytes = encoder.encode(JSON.stringify(data));
  if (bytes.length > textBytesLimit) throw Error('这份礼物的文字较长，请缩短祝福或电子信再生成链接。');
  return bytes;
}

export function cryptoApi() {
  if (!globalThis.crypto?.subtle) throw Error('此浏览器暂不支持安全加密。请复制网址到系统浏览器，以 HTTPS 访问后重试。');
  return globalThis.crypto;
}

function isJpeg(bytes) {
  return bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 &&
    bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
}

function validPhotoCount(count) {
  return Number.isInteger(count) && count >= 1 && count <= 9;
}

function validDimensions(dimensions, count) {
  return Array.isArray(dimensions) && dimensions.length === count && dimensions.every((size) =>
    Array.isArray(size) && size.length === 2 && size.every((edge) => Number.isInteger(edge) && edge >= 1 && edge <= 192)
  );
}

export async function createShare(gift, encrypted, preparePhoto, count = 1) {
  let bytes = shareBytes(preparePhoto ? { ...gift, features: { ...gift.features, photos: true } } : gift);
  if (!encrypted) {
    if (preparePhoto) throw Error('带照片的礼物请使用加密分享。');
    if (gift.letter?.trim()) throw Error('带电子信的礼物请使用加密分享。');
    return { fragment: 'v1.' + encode(bytes), code: '' };
  }
  const api = cryptoApi();
  const version = preparePhoto ? (count === 1 ? sealedPhotoVersion : sealedAlbumVersion) : 'e1';
  if (preparePhoto) {
    if (!validPhotoCount(count)) throw Error('每份礼物可发送 1 到 9 张照片。');
    const album = version === sealedAlbumVersion;
    const headerLength = album ? 3 + 2 * count : 2;
    // Keep the compressed JPEG binary inside the ciphertext to avoid encoding it twice.
    const available = photoEnvelopeLimit - headerLength - bytes.length;
    const compressed = await preparePhoto(available);
    const photo = album ? compressed?.jpeg : compressed;
    if (!(photo instanceof Uint8Array) || photo.length > available || !isJpeg(photo) ||
        (album && !validDimensions(compressed.dimensions, count))) {
      throw Error('照片未能压缩到链接可容纳的大小，请缩短文字或少选几张照片。');
    }
    const envelope = new Uint8Array(headerLength + bytes.length + photo.length);
    new DataView(envelope.buffer).setUint16(0, bytes.length);
    if (album) {
      envelope[2] = count;
      envelope.set(compressed.dimensions.flat(), 3);
    }
    envelope.set(bytes, headerLength);
    envelope.set(photo, headerLength + bytes.length);
    bytes = envelope;
  }
  const secret = api.getRandomValues(new Uint8Array(16));
  const iv = api.getRandomValues(new Uint8Array(12));
  const key = await api.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
  const cipher = await api.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associatedData(version) }, key, bytes);
  return { fragment: [version, encode(iv), encode(new Uint8Array(cipher))].join('.'), code: encode(secret) };
}

export function parseShare(hash) {
  if (!hash || hash === '#') return { type: 'empty' };
  if (hash.length > 3820) throw invalid();
  const [version, first, second, extra] = hash.slice(1).split('.');
  try {
    if (version === 'v1' && first && second === undefined) {
      const bytes = decode(first);
      if (bytes.length > textBytesLimit) throw invalid();
      const gift = fromPlaintext(bytes);
      if (gift.letter) throw invalid();
      return { type: 'open', gift };
    }
    if (own(limits, version) && first && second && extra === undefined) {
      const iv = decode(first);
      const cipher = decode(second);
      if (iv.length !== 12 || cipher.length < 17 || cipher.length > limits[version] + 16) throw invalid();
      return { type: 'encrypted', version, iv, cipher };
    }
  } catch {
    throw invalid();
  }
  throw invalid();
}

export async function unlockShare({ version, iv, cipher }, code) {
  const api = cryptoApi();
  try {
    const secret = decode(code.trim());
    if (secret.length !== 16) throw invalid();
    const key = await api.subtle.importKey('raw', secret, 'AES-GCM', false, ['decrypt']);
    const bytes = await api.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: associatedData(version) }, key, cipher);
    if (version === 'e1') return fromPlaintext(bytes);
    const metadataLength = new DataView(bytes).getUint16(0);
    const decoded = new Uint8Array(bytes);
    const album = version === sealedAlbumVersion;
    const count = album ? decoded[2] : 1;
    if (!validPhotoCount(count) || (album && count < 2) || metadataLength > textBytesLimit) throw invalid();
    const metadataStart = album ? 3 + count * 2 : 2;
    const metadataEnd = metadataStart + metadataLength;
    const photo = decoded.slice(metadataEnd);
    if (!isJpeg(photo)) throw invalid();
    const gift = fromPlaintext(decoded.subarray(metadataStart, metadataEnd));
    if (album) {
      const dimensions = Array.from({ length: count }, (_, index) => [decoded[3 + index * 2], decoded[4 + index * 2]]);
      if (!validDimensions(dimensions, count)) throw invalid();
      return { ...gift, sharedAlbum: { jpeg: photo, dimensions } };
    }
    return { ...gift, sharedPhoto: photo };
  } catch {
    throw Error('解密失败。请确认解密码完整，且与这份礼物配对。');
  }
}
