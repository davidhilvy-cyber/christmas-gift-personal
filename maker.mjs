import { effects, features, music, themes } from './order.mjs';
import { cleanGift, createShare, parseShare, textLimits, unlockShare } from './share.mjs?v=6';
import { compressSharedAlbum, compressSharedPhoto, drawPhoto, loadImage, openSharedAlbum, preparePhotoFiles } from './share-photo.mjs?v=6';
import { createStoredGift, unlockStoredGift } from './stored-share.mjs?v=6';
import { renderGift } from './gift.mjs?v=6';
import { element as el } from './util.mjs';

const form = document.querySelector('#maker-form');
const field = (name) => form.elements.namedItem(name);
const get = (id) => document.getElementById(id);
const status = get('maker-status');
const share = get('share-result');
const notice = get('share-policy');
const photoSelect = get('shared-photo');
const publicPages = 'https://davidhilvy-cyber.github.io/christmas-gift-personal/';
let publisher;
let photos = [];
let cleanupPreview;
let formRevision = 0;
let photoRevision = 0;
let prepared;
let working;
let publishing = false;
let routeChosen = false;

if (location.hostname === '127.0.0.1') {
  fetch('/_publisher/config', { cache: 'no-store', credentials: 'same-origin' }).then((res) => res.ok ? res.json() : null)
    .then((config) => {
      if (config?.pages !== publicPages) return;
      publisher = config;
      get('publisher-guide').hidden = true;
      const inProgress = working || prepared;
      if (!routeChosen && !inProgress) field('photo-route').value = 'short';
      updateSharePolicy();
    }).catch(() => {});
}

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
  const shareMode = field('share-mode');
  if (hasPhoto || (field('letter').value.trim() && shareMode.value === 'direct')) shareMode.value = 'encrypted';
  const encrypted = shareMode.value !== 'direct';
  get('text-short-option').hidden = hasPhoto;
  get('share-consent').hidden = encrypted;
  notice.textContent = encrypted
    ? (hasPhoto ? '所选照片和文字会在本机加密。' : '文字会在本机加密。') +
      '请把链接与解密码分开发送，能同时取得两者的人可以解锁。'
    : '任何收到或转发到此链接的人都能看到祝福。请只填写经许可的昵称和普通祝福。';
  const legacy = field('photo-route').value === 'legacy';
  field('photo-quality').disabled = legacy;
  get('photo-route-status').textContent = legacy
    ? '在当前网页即可生成。照片会压缩到兼容链接的容量，清晰度较低。'
    : publisher ? '本机发布台可把加密礼物发布到 GitHub Pages。预览时不会发布。'
      : '官网可先预览高清成品。发布短链接请打开本机发布台。';
}

function hideShare() {
  share.hidden = true;
  get('share-url').value = '';
  get('share-code').value = '';
  get('open-link').removeAttribute('href');
  status.textContent = '';
}

function clearOutput() {
  formRevision++;
  hideShare();
  closePreview();
  get('photo-review').hidden = true;
  get('photo-comparisons').replaceChildren();
  prepared?.outputs.forEach(({ url }) => URL.revokeObjectURL(url));
  prepared = undefined;
}

document.addEventListener('input', (event) => {
  if (event.target.form !== form) return;
  if (event.target.name === 'photo-route') routeChosen = true;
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
    if (loaded && image.naturalWidth * image.naturalHeight <= 64_000_000) checked.push({ url, crop: null });
    else URL.revokeObjectURL(url);
    image.removeAttribute('src');
    if (revision !== photoRevision) {
      checked.forEach((photo) => URL.revokeObjectURL(photo.url));
      return;
    }
  }
  photos = checked;
  paintSelections();
  const options = [el('option', { value: '', text: '不随礼物发送' })];
  if (photos.length > 1) options.push(el('option', { value: 'all', text: '发送全部 ' + photos.length + ' 张' }));
  options.push(...photos.map((_, index) => el('option', { value: String(index), text: '只发送照片 ' + (index + 1) })));
  photoSelect.replaceChildren(...options);
  get('photo-share-row').hidden = photos.length === 0;
  get('photo-settings').hidden = photos.length === 0;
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
  photos.forEach((photo) => URL.revokeObjectURL(photo.url));
  photos = [];
  get('photo-preview').replaceChildren();
  get('photo-status').textContent = '';
  get('clear-photos').hidden = true;
  photoSelect.replaceChildren();
  get('photo-share-row').hidden = true;
  get('photo-settings').hidden = true;
  updateSharePolicy();
}

function paintSelections() {
  get('photo-preview').replaceChildren(...photos.map((photo, index) => el('div', {},
    el('img', { src: photo.url, alt: '本机照片 ' + (index + 1) }),
    el('button', { type: 'button', class: 'button button-quiet', text: photo.crop ? '调整裁剪' : '裁剪',
      'aria-label': '裁剪照片 ' + (index + 1), onclick: () => cropPhoto(photo) }))));
}

async function cropPhoto(photo) {
  const revision = photoRevision;
  try {
    const image = await loadImage(photo.url);
    if (revision !== photoRevision) return;
    const crop = { aspect: 0, zoom: 1, x: .5, y: .5, ...photo.crop };
    const canvas = el('canvas', { 'aria-label': '裁剪后照片预览' });
    const redraw = () => drawPhoto(canvas, image, crop, 340);
    const control = (name, key, min, max, step) => {
      const input = el('input', { type: 'range', min, max, step, value: crop[key],
        oninput: (event) => { crop[key] = Number(event.target.value); redraw(); } });
      return el('label', {}, name, input);
    };
    const aspect = el('select', { onchange: (event) => { crop.aspect = Number(event.target.value); redraw(); } },
      ...[[0,'原比例'],[.8,'竖幅 4:5'],[1,'方形 1:1'],[1.5,'横幅 3:2']].map(([value,text]) => el('option', { value, text })));
    aspect.value = String(crop.aspect);
    const dialog = el('dialog', { class: 'photo-crop', 'aria-label': '调整照片裁剪' });
    function close() { if (dialog.close) dialog.close(); else dialog.remove(); }
    function apply(next) {
      if (revision === photoRevision) { photo.crop = next; clearOutput(); paintSelections(); }
      close();
    }
    dialog.append(el('h2', { text: '调整照片裁剪' }), canvas, el('label', {}, '裁剪比例', aspect),
      control('缩放主体', 'zoom', 1, 4, .05), control('横向位置', 'x', 0, 1, .01), control('纵向位置', 'y', 0, 1, .01),
      el('div', { class: 'maker-actions' },
        el('button', { type: 'button', class: 'button button-quiet', text: '取消', onclick: close }),
        el('button', { type: 'button', class: 'button button-quiet', text: '清除裁剪', onclick: () => apply(null) }),
        el('button', { type: 'button', class: 'button button-gold', text: '应用裁剪', onclick: () => apply(crop) })));
    dialog.addEventListener('close', () => dialog.remove());
    redraw();
    document.body.append(dialog);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
  } catch (error) { status.textContent = error.message; }
}

function selectedPhotos() {
  if (photoSelect.value === 'all') return photos.slice();
  return photoSelect.value === '' ? [] : [photos[Number(photoSelect.value)]].filter(Boolean);
}

function prepare() {
  if (prepared) return Promise.resolve(prepared);
  if (working?.revision === formRevision) return working.result;
  const revision = formRevision;
  const sources = selectedPhotos();
  const short = !sources.length || field('photo-route').value === 'short';
  const gift = currentGift();
  const mode = field('photo-quality').value;
  const result = (async () => {
    let result;
    if (short) {
      const encoded = await preparePhotoFiles(sources, mode);
      const { id, code, data } = await createStoredGift(gift, encoded);
      const opened = await unlockStoredGift(id, data, code);
      const urls = opened.photos.map(({ type, bytes }) => URL.createObjectURL(new Blob([bytes], { type })));
      result = { id, code, data, size: data.length, short, gift: opened.gift, urls,
        link: new URL('gift.html#p1.' + id, publicPages).href, entries: opened.photos };
    } else {
      const count = sources.length;
      let size;
      const { fragment, code } = await createShare(gift, true, async (budget) => {
        const shot = count > 1 ? await compressSharedAlbum(sources, budget) : await compressSharedPhoto(sources[0], budget);
        size = shot.jpeg?.length ?? shot.length;
        return shot;
      }, count);
      const link = new URL('./gift.html#' + fragment, publisher?.pages ?? location.href).href;
      const opened = await unlockShare(parseShare('#' + fragment), code);
      const urls = opened.sharedAlbum ? await openSharedAlbum(opened.sharedAlbum) :
        [URL.createObjectURL(new Blob([opened.sharedPhoto], { type: 'image/jpeg' }))];
      result = { code, link, size, short, gift: opened, urls };
    }
    try {
      result.outputs = await Promise.all(result.urls.map(async (url, index) => {
        const loaded = await loadImage(url);
        return { url, width: loaded.naturalWidth, height: loaded.naturalHeight,
          type: result.entries?.[index].type, bytes: result.entries?.[index].bytes.length };
      }));
      if (revision !== formRevision) throw Error('照片或设置已改变，请重新预览。');
      return prepared = { ...result, sources };
    } catch (error) {
      result.urls.forEach((url) => URL.revokeObjectURL(url));
      throw error;
    }
  })();
  working = { revision, result };
  result.finally(() => { if (working?.result === result) working = undefined; }).catch(() => {});
  return result;
}

function fileSize(bytes) { return (bytes / 1024).toFixed(1) + ' KiB'; }

async function showReview() {
  const hasPhotos = selectedPhotos().length > 0;
  if (!hasPhotos && field('share-mode').value !== 'stored') {
    status.textContent = '请先在「随礼物发送」中选择照片。';
    return;
  }
  const revision = formRevision;
  status.textContent = hasPhotos ? '正在压缩、加密并解码成品照片…' : '正在加密礼物…';
  try {
    const result = await prepare();
    if (revision !== formRevision) return;
    get('photo-review-heading').textContent = hasPhotos ? '分享成品照片' : '加密礼物预览';
    get('photo-review-meta').textContent = (hasPhotos ? result.outputs.length + ' 张照片 · ' : '纯文字礼物 · ') +
      (result.short ? '加密文件 ' : '照片数据 ') + fileSize(result.size) + ' · 完整链接 ' + result.link.length + ' 字符';
    get('photo-comparisons').replaceChildren(...result.outputs.map(({ url, width, height, type, bytes }, index) =>
      el('section', { class: 'photo-review-row' }, el('h3', { text: '照片 ' + (index + 1) + ' · ' + width + ' × ' + height +
        (type ? ' · ' + type.slice(6).toUpperCase() + ' · ' + fileSize(bytes) : '') }),
        el('div', { class: 'photo-compare' },
          el('figure', {}, el('img', { src: result.sources[index].url, alt: '原始照片 ' + (index + 1), loading: 'lazy' }), el('figcaption', { text: '原始照片' })),
          el('figure', {}, el('img', { src: url, alt: '最终照片 ' + (index + 1), loading: 'lazy' }), el('figcaption', { text: '收礼人看到的成品' }))))));
    get('storage-consent').hidden = !result.short || !publisher;
    get('accept-storage').checked = false;
    const confirm = get('confirm-photo-share');
    const needsPublisher = result.short && !publisher;
    confirm.hidden = needsPublisher;
    confirm.disabled = false;
    confirm.textContent = result.short ? '发布并复制短链接' : '确认成品并生成链接';
    get('use-web-share').hidden = !needsPublisher;
    get('review-publisher-guide').hidden = !needsPublisher;
    get('photo-review-status').textContent = needsPublisher
      ? '本页可预览高清效果。你也可以在当前网页先生成兼容链接。' : '';
    get('photo-review').hidden = false;
    status.textContent = '';
    get('photo-review-heading').scrollIntoView({ block: 'start' });
  } catch (error) { if (revision === formRevision) status.textContent = error.message; }
}

get('photo-picker').addEventListener('change', addPhotos);
get('clear-photos').addEventListener('click', clearPhotos);
get('inspect-photos').addEventListener('click', showReview);
get('use-web-share').addEventListener('click', () => {
  const withPhotos = selectedPhotos().length > 0;
  if (withPhotos) {
    routeChosen = true;
    field('photo-route').value = 'legacy';
  } else field('share-mode').value = 'encrypted';
  clearOutput();
  updateSharePolicy();
  if (withPhotos) void showReview();
  else form.requestSubmit();
});
get('close-preview').addEventListener('click', () => {
  closePreview();
  get('preview-button').focus();
});
get('preview-button').addEventListener('click', async () => {
  closePreview();
  const revision = formRevision;
  try {
    const exact = selectedPhotos().length ? await prepare() : null;
    if (revision !== formRevision) return;
    const panel = get('preview-panel');
    panel.hidden = false;
    cleanupPreview = renderGift(get('preview-root'), exact ? { ...exact.gift, photos: exact.urls } :
      { ...currentGift(), photos: photos.map(({ url }) => url) });
    panel.scrollIntoView({ block: 'start' });
  } catch (error) {
    if (revision !== formRevision) return;
    closePreview();
    status.textContent = error.message;
  }
});

function reveal(link, code, count = 0, short = false) {
  get('share-url').value = link;
  get('open-link').href = link;
  get('share-code').value = code;
  get('share-code-result').hidden = !code;
  get('photo-link-hint').hidden = !count && !short;
  get('photo-link-hint').textContent = short ? '已核验线上密文。请把短链接与解密码分开发送。' :
    '兼容长链接在微信或 QQ 打不开时，请复制整条链接到手机系统浏览器。';
  share.hidden = false;
  status.textContent = count ? (short ? '短链接已发布，含 ' : '链接已生成，含 ') + count + ' 张加密照片。' :
    short ? '加密短链接已发布。' : (photos.length ? '链接已生成。未选中的本机照片不会发送。' : '链接已生成。');
  get('copy-url').focus({ preventScroll: true });
  share.scrollIntoView({ block: 'nearest' });
}

get('confirm-photo-share').addEventListener('click', async () => {
  const result = prepared;
  if (!result || publishing) return;
  if (!result.short) { reveal(result.link, result.code, result.outputs.length); return; }
  if (!publisher) return;
  const outcome = get('photo-review-status');
  if (!get('accept-storage').checked) { outcome.textContent = '请先确认你了解公开密文和仓库历史的保存方式。'; return; }
  const controls = [...form.elements, get('accept-storage'), get('confirm-photo-share')].filter((input) => !input.disabled);
  publishing = true;
  controls.forEach((input) => { input.disabled = true; });
  outcome.textContent = '正在提交加密文件并等待 GitHub Pages 上线，请保持此页面开启…';
  try {
    const response = await fetch('/_publisher/gift/' + result.id, { method: 'POST', body: result.data,
      headers: { 'Content-Type': 'application/octet-stream' }, cache: 'no-store' });
    const receipt = await response.json();
    if (!response.ok) throw Error(receipt.error || '发布请求未完成。');
    if (!receipt.live) {
      outcome.textContent = 'GitHub 已收到文件，Pages 还未完成上线。请在此页面重新核验原礼物。';
      get('confirm-photo-share').textContent = '重新核验上线';
      return;
    }
    outcome.textContent = '线上加密文件已核验。';
    reveal(result.link, result.code, result.outputs.length, true);
    try {
      await navigator.clipboard.writeText(result.link);
      outcome.textContent = '已复制短链接。请另行发送解密码。';
    } catch { outcome.textContent = '线上加密文件已核验，可点击「复制礼物链接」。'; }
  } catch (error) { outcome.textContent = error.message; }
  finally {
    controls.forEach((input) => { input.disabled = false; });
    updateSharePolicy();
    publishing = false;
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (publishing) return;
  hideShare();
  const revision = formRevision;
  updateSharePolicy();
  const encrypted = field('share-mode').value === 'encrypted';
  if (selectedPhotos().length || field('share-mode').value === 'stored') { await showReview(); return; }
  if (!encrypted && !field('acknowledge').checked) {
    status.textContent = '请确认内容适合直接分享，也可以选择输入解密码。';
    field('acknowledge').focus();
    status.scrollIntoView({ block: 'nearest' });
    return;
  }
  try {
    const { fragment, code } = await createShare(currentGift(), encrypted);
    if (revision !== formRevision) return;
    const url = new URL('./gift.html', publisher?.pages ?? location.href);
    url.hash = fragment;
    reveal(url.href, code);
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
window.addEventListener('beforeunload', (event) => {
  if (publishing) { event.preventDefault(); event.returnValue = ''; }
});
updateSharePolicy();
