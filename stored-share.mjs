import { cryptoApi, decode, encode, fromPlaintext, shareBytes } from './share.mjs?v=6';

const magic = Uint8Array.of(88, 71, 70, 1);
const encoder = new TextEncoder();
const idPattern = /^[A-Za-z0-9_-]{22}$/;
const codePattern = /^[A-Za-z0-9_-]{43}$/;
const ivSize = 12;
const tagSize = 16;
const headerSize = magic.length + ivSize;
const photoEntrySize = 5;
const mimeTypes = ['image/jpeg', 'image/webp'];
export const maxStoredBytes = 5 * 1024 * 1024;
const invalid = () => Error('礼物数据无效或已损坏，请向送礼人重新索取。');
const aad = (id) => encoder.encode('xmas-gift/stored/v1/' + id);

export function validGiftId(id) {
  try { return idPattern.test(id) && decode(id).length === 16; } catch { return false; }
}

export function storedGiftId(hash) {
  if (!hash.startsWith('#p1.')) return null;
  const id = hash.slice(4);
  if (!validGiftId(id)) throw invalid();
  return id;
}

export function validStoredEnvelope(bytes) {
  return bytes instanceof Uint8Array && bytes.length >= headerSize + tagSize + 3 &&
    bytes.length <= maxStoredBytes && magic.every((byte, index) => bytes[index] === byte);
}

function imageType(bytes, type) {
  if (type === 'image/jpeg') return bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 &&
    bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
  return type === 'image/webp' && bytes.length >= 16 &&
    [82, 73, 70, 70].every((byte, i) => bytes[i] === byte) &&
    [87, 69, 66, 80].every((byte, i) => bytes[8 + i] === byte);
}

export async function createStoredGift(gift, photos) {
  const metadata = shareBytes(photos.length ? { ...gift, features: { ...gift.features, photos: true } } : gift);
  const entries = photos.map(({ bytes, type }) => {
    if (!(bytes instanceof Uint8Array) || !imageType(bytes, type)) throw invalid();
    return { bytes, kind: mimeTypes.indexOf(type) };
  });
  const start = 3 + entries.length * photoEntrySize;
  const size = entries.reduce((sum, { bytes }) => sum + bytes.length, start + metadata.length);
  if (entries.length > 9 || size + headerSize + tagSize > maxStoredBytes) {
    throw Error('礼物文件超出容量，请少选几张照片或改用均衡模式。');
  }
  const plain = new Uint8Array(size);
  const view = new DataView(plain.buffer);
  view.setUint16(0, metadata.length);
  plain[2] = entries.length;
  plain.set(metadata, start);
  let position = start + metadata.length;
  for (const [index, { bytes, kind }] of entries.entries()) {
    const field = 3 + index * photoEntrySize;
    plain[field] = kind;
    view.setUint32(field + 1, bytes.length);
    plain.set(bytes, position);
    position += bytes.length;
  }
  const api = cryptoApi();
  const id = encode(api.getRandomValues(new Uint8Array(16)));
  const secret = api.getRandomValues(new Uint8Array(32));
  const iv = api.getRandomValues(new Uint8Array(ivSize));
  const key = await api.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
  const cipher = await api.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(id) }, key, plain);
  const data = new Uint8Array(headerSize + cipher.byteLength);
  data.set(magic);
  data.set(iv, magic.length);
  data.set(new Uint8Array(cipher), headerSize);
  return { id, code: encode(secret), data };
}

export async function unlockStoredGift(id, data, code) {
  if (!validGiftId(id) || !validStoredEnvelope(data)) throw invalid();
  const api = cryptoApi();
  const secret = code.trim();
  let raw;
  try {
    if (!codePattern.test(secret)) throw invalid();
    const key = await api.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['decrypt']);
    raw = await api.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(magic.length, headerSize), additionalData: aad(id) },
      key, data.subarray(headerSize));
  } catch { throw Error('解密失败。请确认解密码完整，且与这份礼物配对。'); }
  const view = new DataView(raw);
  const opened = new Uint8Array(raw);
  if (opened.length < 3 || opened[2] > 9) throw invalid();
  const count = opened[2];
  const start = 3 + count * photoEntrySize;
  let position = start + view.getUint16(0);
  if (position > opened.length || position === start) throw invalid();
  const gift = fromPlaintext(opened.subarray(start, position));
  const photos = [];
  for (let index = 0; index < count; index++) {
    const field = 3 + index * photoEntrySize;
    const type = mimeTypes[opened[field]];
    const size = view.getUint32(field + 1);
    if (!type || size > opened.length - position) throw invalid();
    const bytes = opened.subarray(position, position + size);
    if (!imageType(bytes, type)) throw invalid();
    photos.push({ type, bytes });
    position += size;
  }
  if (position !== opened.length) throw invalid();
  return { gift, photos };
}

export async function readStoredFile(url, signal, onProgress) {
  const attempts = signal ? 1 : 2;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = signal ? null : new AbortController();
    let timer;
    const resetTimeout = () => {
      if (!controller) return;
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 30000);
    };
    resetTimeout();
    try {
      const downloader = attempt === 0 ? fetchStoredFile : fetchStoredBuffered;
      return await downloader(url, signal ?? controller.signal, (size) => {
        resetTimeout();
        onProgress?.(size, false);
      });
    } catch (error) {
      if (!error.retryable || attempt + 1 === attempts) throw error;
      onProgress?.(0, true);
    } finally { clearTimeout(timer); }
  }
}

function downloadError() {
  const error = Error('礼物文件下载中断。请重试，或把完整链接复制到 Safari / Chrome 打开。');
  error.retryable = true;
  return error;
}

async function bufferedBytes(response, expected) {
  const declared = response.headers.get('content-length');
  if (declared !== null && Number(declared) > maxStoredBytes) throw invalid();
  let data;
  try { data = new Uint8Array(await response.arrayBuffer()); } catch { throw downloadError(); }
  if (data.length > maxStoredBytes || (expected !== undefined && data.length !== expected)) throw downloadError();
  return data;
}
async function fetchStoredBuffered(url, signal, progress) {
  const options = { signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' };
  const request = async (headers) => {
    try { return await fetch(url, { ...options, ...(headers ? { headers } : {}) }); } catch { throw downloadError(); }
  };
  const check = (response) => {
    if (response.status === 404) throw Error('礼物文件暂未上线或已移除。请联系送礼人确认。');
    if (!response.ok) throw downloadError();
  };
  const finish = (data) => {
    if (!validStoredEnvelope(data)) throw invalid();
    progress(data.length);
    return data;
  };
  const full = async (response) => { check(response); return finish(await bufferedBytes(response)); };
  if (new URL(url, location.href).origin !== location.origin) return full(await request());
  const block = 64 * 1024;
  let data, offset = 0, total = 0;
  do {
    let response = await request({ Range: `bytes=${offset}-${offset + block - 1}` });
    if (offset === 0 && [400,403,405,416,501].includes(response.status)) return full(await request());
    check(response);
    if (response.status === 200 && offset === 0) return full(response);
    if (response.status !== 206) throw downloadError();
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
    if (!match) throw downloadError();
    const start = Number(match[1]), end = Number(match[2]), length = Number(match[3]);
    if (length < 35 || length > maxStoredBytes || start !== offset || end !== Math.min(offset + block - 1, length - 1) || (data && length !== total)) throw downloadError();
    if (!data) { total = length; data = new Uint8Array(total); }
    data.set(await bufferedBytes(response, end - start + 1), offset);
    offset = end + 1;
    progress(offset);
  } while (offset < total);
  return finish(data);
}

async function fetchStoredFile(url, signal, progress) {
  let response;
  try {
    response = await fetch(url, { signal, cache: 'no-store', credentials: 'omit',
      referrerPolicy: 'no-referrer', redirect: 'error' });
  } catch { throw downloadError(); }
  if (response.status === 429 || response.status >= 500) throw downloadError();
  if (response.status === 404) throw Error('礼物文件暂未上线或已移除。请联系送礼人确认。');
  if (!response.ok || Number(response.headers.get('content-length')) > maxStoredBytes) throw invalid();
  if (!response.body || typeof response.body.getReader !== 'function') {
    const data = await bufferedBytes(response);
    if (!validStoredEnvelope(data)) throw invalid();
    progress(data.length);
    return data;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => { throw downloadError(); });
      if (done) break;
      size += value.length;
      if (size > maxStoredBytes) { await reader.cancel(); throw invalid(); }
      chunks.push(value);
      progress(size);
    }
  } finally { reader.releaseLock(); }
  const data = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) { data.set(chunk, position); position += chunk.length; }
  if (!validStoredEnvelope(data)) throw invalid();
  return data;
}
