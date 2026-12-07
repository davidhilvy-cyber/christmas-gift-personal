import { effects, features, music, newGift, themes } from './order.mjs';

export const textLimits = { to: 24, from: 24, message: 220, letter: 280, introText: 45, outroText: 45 };
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const textBytesLimit = 1850;
const photoEnvelopeLimit = 2830;
const sealedPhotoVersion = 'e2';
const limits = { e1: textBytesLimit, e2: photoEnvelopeLimit };
const associatedData = (version) => encoder.encode(version === sealedPhotoVersion ? 'xmas-gift/photo/v2' : 'xmas-gift/v1');
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const invalid = () => Error('链接不完整或格式不正确。请向送礼人重新索取原链接。');

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decode(text) {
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

function fromPlaintext(bytes) {
  return cleanGift(JSON.parse(decoder.decode(bytes)));
}

function shareBytes(gift) {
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

function cryptoApi() {
  if (!globalThis.crypto?.subtle) throw Error('此浏览器暂不支持安全加密。请复制网址到系统浏览器，以 HTTPS 访问后重试。');
  return globalThis.crypto;
}

function isJpeg(bytes) {
  return bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 &&
    bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
}

export async function createShare(gift, encrypted, preparePhoto) {
  let bytes = shareBytes(preparePhoto ? { ...gift, features: { ...gift.features, photos: true } } : gift);
  if (!encrypted) {
    if (preparePhoto) throw Error('带照片的礼物请使用加密分享。');
    if (gift.letter?.trim()) throw Error('带电子信的礼物请使用加密分享。');
    return { fragment: 'v1.' + encode(bytes), code: '' };
  }
  const api = cryptoApi();
  const version = preparePhoto ? sealedPhotoVersion : 'e1';
  if (preparePhoto) {
    // Keep the compressed JPEG binary inside the ciphertext to avoid encoding it twice.
    const available = photoEnvelopeLimit - 2 - bytes.length;
    const photo = await preparePhoto(available);
    if (!(photo instanceof Uint8Array) || photo.length > available || !isJpeg(photo)) {
      throw Error('照片未能压缩到链接可容纳的大小，请缩短文字或换一张照片。');
    }
    const envelope = new Uint8Array(2 + bytes.length + photo.length);
    new DataView(envelope.buffer).setUint16(0, bytes.length);
    envelope.set(bytes, 2);
    envelope.set(photo, 2 + bytes.length);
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
    if (version !== sealedPhotoVersion) return fromPlaintext(bytes);
    const metadataEnd = 2 + new DataView(bytes).getUint16(0);
    const photo = new Uint8Array(bytes).slice(metadataEnd);
    if (metadataEnd > textBytesLimit + 2 || !isJpeg(photo)) throw invalid();
    const gift = fromPlaintext(bytes.slice(2, metadataEnd));
    return { ...gift, sharedPhoto: photo };
  } catch {
    throw Error('解密失败。请确认解密码完整，且与这份礼物配对。');
  }
}
