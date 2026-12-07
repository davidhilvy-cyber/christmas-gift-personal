import { effects, features, music, themes } from './order.mjs';
import { cleanGift, createShare, textLimits } from './share.mjs?v=5';
import { compressSharedAlbum, compressSharedPhoto } from './share-photo.mjs?v=5';
import { renderGift } from './gift.mjs';
import { element as el } from './util.mjs';

const form = document.querySelector('#maker-form');
const field = (name) => form.elements.namedItem(name);
const get = (id) => document.getElementById(id);
const status = get('maker-status');
const share = get('share-result');
const notice = get('share-policy');
const photoSelect = get('shared-photo');
let photos = [];
let cleanupPreview;
let formRevision = 0;
let photoRevision = 0;

for (const [theme, info] of Object.entries(themes)) {
  get('theme-picker').append(el('label', {},
    el('input', { name: 'theme', type: 'radio', value: theme, checked: theme === 'gold' }),
    el('span', {}, el('img', { src: './assets/theme-' + theme + '.webp', alt: '' }), info.name)));
}
for (const [id, name] of Object.entries(music)) {
  get('music-picker').append(el('option', { value: id, text: name }));
}

function addOptions(target, kind, map) {
  for (const [id, label] of Object.entries(map)) {
    get(target).append(el('label', { class: 'maker-radio' },
      el('input', { type: 'checkbox', name: kind + '-' + id, checked: true }), label));
  }
}

addOptions('effect-picker', 'effect', effects);
addOptions('feature-picker', 'feature', features);

function currentGift() {
  const values = Object.fromEntries(Object.keys(textLimits).map((key) => [key, field(key).value]));
  const checked = (kind, options) => Object.fromEntries(
    Object.keys(options).map((key) => [key, field(kind + '-' + key).checked])
  );
  return cleanGift({
    ...values, theme: field('theme').value, music: field('music').value,
    effects: checked('effect', effects), features: checked('feature', features)
  });
}

function updateSharePolicy() {
  const hasPhoto = photoSelect.value !== '';
  if (hasPhoto || field('letter').value.trim()) field('share-mode').value = 'encrypted';
  const encrypted = field('share-mode').value === 'encrypted';
  get('share-consent').hidden = encrypted;
  notice.textContent = encrypted
    ? (hasPhoto ? '所选照片会在本机压缩成小贴图，连同文字一起加密。' : '文字会在本机加密。') +
      '请把链接与解密码分开发送，能同时取得两者的人可以解锁。'
    : '任何收到或转发到此链接的人都能看到祝福。请只填写经许可的昵称和普通祝福。';
}

function clearOutput() {
  formRevision++;
  share.hidden = true;
  get('share-url').value = '';
  get('share-code').value = '';
  get('open-link').removeAttribute('href');
  status.textContent = '';
}

document.addEventListener('input', (event) => {
  if (event.target.form !== form) return;
  if (event.target.name !== 'acknowledge') field('acknowledge').checked = false;
  clearOutput();
  updateSharePolicy();
});

function closePreview() {
  cleanupPreview?.();
  cleanupPreview = undefined;
  get('preview-root').replaceChildren();
  get('preview-panel').hidden = true;
}

async function addPhotos() {
  const picker = get('photo-picker');
  const available = Array.from(picker.files);
  if (!available.length) return;
  picker.value = '';
  clearPhotos();
  const revision = photoRevision;
  const limit = 12 * 1024 * 1024;
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif',
    'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence']);
  const candidates = available.filter((file) => file.size > 0 && file.size <= limit && (
    allowed.has(file.type) || ((!file.type || file.type === 'application/octet-stream') &&
      /\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name))
  )).slice(0, 9);
  get('photo-status').textContent = '正在读取本机照片…';
  const checked = [];
  for (const file of candidates) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const loaded = await new Promise((resolve) => {
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = url;
    });
    if (loaded) checked.push(url);
    else URL.revokeObjectURL(url);
    if (revision !== photoRevision) {
      checked.forEach((src) => URL.revokeObjectURL(src));
      return;
    }
  }
  photos = checked;
  get('photo-preview').replaceChildren(...photos.map((src, index) =>
    el('img', { src, alt: '本机照片 ' + (index + 1) })));
  const options = [el('option', { value: '', text: '不随礼物发送' })];
  if (photos.length > 1) options.push(el('option', { value: 'all', text: '发送全部 ' + photos.length + ' 张' }));
  options.push(...photos.map((_, index) => el('option', { value: String(index), text: '只发送照片 ' + (index + 1) })));
  photoSelect.replaceChildren(...options);
  get('photo-share-row').hidden = photos.length === 0;
  get('clear-photos').hidden = photos.length === 0;
  const result = photos.length ? '已加入 ' + photos.length + ' 张本机照片。' : '没有可预览的照片。';
  get('photo-status').textContent = photos.length < available.length
    ? result + ' 请检查照片数量和大小。浏览器无法读取的照片可转换为 JPG 或 PNG 后重试。'
    : result;
}

function clearPhotos() {
  photoRevision++;
  clearOutput();
  closePreview();
  photos.forEach((photo) => URL.revokeObjectURL(photo));
  photos = [];
  get('photo-preview').replaceChildren();
  get('photo-status').textContent = '';
  get('clear-photos').hidden = true;
  photoSelect.replaceChildren();
  get('photo-share-row').hidden = true;
  updateSharePolicy();
}

get('photo-picker').addEventListener('change', addPhotos);
get('clear-photos').addEventListener('click', clearPhotos);
get('close-preview').addEventListener('click', () => {
  closePreview();
  get('preview-button').focus();
});
get('preview-button').addEventListener('click', () => {
  closePreview();
  try {
    const panel = get('preview-panel');
    panel.hidden = false;
    cleanupPreview = renderGift(get('preview-root'), { ...currentGift(), photos });
    panel.scrollIntoView({ block: 'start' });
  } catch (error) {
    closePreview();
    status.textContent = error.message;
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearOutput();
  const revision = formRevision;
  updateSharePolicy();
  const encrypted = field('share-mode').value === 'encrypted';
  const selected = photoSelect.value === 'all' ? photos.slice() :
    (photoSelect.value === '' ? [] : [photos[Number(photoSelect.value)]]);
  const count = selected.length;
  if (!encrypted && !field('acknowledge').checked) {
    status.textContent = '请确认内容适合直接分享，也可以选择输入解密码。';
    field('acknowledge').focus();
    status.scrollIntoView({ block: 'nearest' });
    return;
  }
  try {
    if (count) status.textContent = '正在压缩和加密照片…';
    const preparePhoto = count > 1 ? (limit) => compressSharedAlbum(selected, limit) :
      (count === 1 ? (limit) => compressSharedPhoto(selected[0], limit) : undefined);
    const { fragment, code } = await createShare(currentGift(), encrypted, preparePhoto, count);
    if (revision !== formRevision) return;
    const url = new URL('./gift.html', location.href);
    url.hash = fragment;
    get('share-url').value = url.href;
    get('open-link').href = url.href;
    get('share-code').value = code;
    get('share-code-result').hidden = !code;
    get('photo-link-hint').hidden = !count;
    share.hidden = false;
    status.textContent = count ? '链接已生成，含 ' + count + ' 张加密照片。' :
      (photos.length ? '链接已生成。未选中的本机照片不会发送。' : '链接已生成。');
    get('copy-url').focus({ preventScroll: true });
    share.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (revision !== formRevision) return;
    status.textContent = error.message;
    status.scrollIntoView({ block: 'nearest' });
  }
});

async function copy(id, description) {
  const input = get(id);
  const value = input.value;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    if (input.value === value) status.textContent = '已复制' + description + '。';
  } catch {
    if (input.value !== value) return;
    input.focus();
    input.select();
    input.setSelectionRange(0, value.length);
    status.textContent = '请长按已选中的' + description + '，选择复制。';
  }
}

get('copy-url').addEventListener('click', () => copy('share-url', '链接'));
get('copy-code').addEventListener('click', () => copy('share-code', '解密码'));
window.addEventListener('pagehide', clearPhotos);
updateSharePolicy();
