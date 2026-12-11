import { newGift } from './order.mjs';
import { renderGift } from './gift.mjs?v=6';
import { parseShare, unlockShare } from './share.mjs?v=6';
import { openSharedAlbum } from './share-photo.mjs?v=6';
import { readStoredFile, storedGiftId, unlockStoredGift } from './stored-share.mjs?v=10';
import { element as el } from './util.mjs';

const root = document.querySelector('#gift-root');
let dispose;
let openRevision = 0;

function releasePhotos(photos) {
  photos?.forEach((photo) => URL.revokeObjectURL(photo));
}

function clearGift() {
  openRevision++;
  dispose?.();
  dispose = null;
}

function show(gift, photos) {
  const cleanup = renderGift(root, photos ? { ...gift, photos } : gift);
  dispose = () => {
    cleanup();
    releasePhotos(photos);
  };
}

function demo() {
  show({
    ...newGift(), to: '小满', from: '初雪', theme: 'rose', music: 'winter',
    message: '这一树星光，送给冬天里最闪亮的你。圣诞快乐！',
    letter: '愿未来许多个十二月，我们仍能分享同一份期待。',
    photos: ['./assets/sample-1.webp', './assets/sample-2.webp', './assets/sample-3.webp']
  });
}

function unlock(payload) {
  let downloaded;
  const revision = openRevision;
  const code = el('input', { id: 'code', type: 'password', required: true, maxlength: 64,
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '粘贴送礼人发来的解密码' });
  const submit = el('button', { type: 'submit', class: 'button button-gold', text: '打开我的礼物' });
  const status = el('p', { class: 'gift-status', role: 'status' });
  const form = el('form', { onsubmit: async (event) => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = '正在解密…';
    let photos;
    try {
      let gift;
      if (payload.id) {
        status.textContent = '正在读取加密礼物…';
        const origin = new URL('./gifts/' + payload.id + '.bin', location.href);
        const backup = 'https://raw.githubusercontent.com/davidhilvy-cyber/christmas-gift-personal/main/gifts/' + payload.id + '.bin';
        const progress = (bytes, retrying) => {
          if (revision !== openRevision) return;
          status.textContent = retrying ? '下载中断，正在自动重试…' : '正在下载加密礼物 · ' + Math.ceil(bytes / 1024) + ' KB';
        };
        if (!downloaded) {
          try { downloaded = await readStoredFile(origin, undefined, progress); }
          catch (error) {
            if (!error.retryable) throw error;
            status.textContent = '正在尝试备用路径…';
            downloaded = await readStoredFile(backup, undefined, progress);
          }
        }
        if (revision !== openRevision) return;
        status.textContent = '正在解密…';
        const opened = await unlockStoredGift(payload.id, downloaded, code.value);
        gift = opened.gift;
        photos = opened.photos.map(({ type, bytes }) => URL.createObjectURL(new Blob([bytes], { type })));
      } else gift = await unlockShare(payload, code.value);
      if (revision !== openRevision) { releasePhotos(photos); return; }
      if (gift.sharedAlbum) photos = await openSharedAlbum(gift.sharedAlbum);
      else if (gift.sharedPhoto) photos = [URL.createObjectURL(new Blob([gift.sharedPhoto], { type: 'image/jpeg' }))];
      if (revision !== openRevision) {
        releasePhotos(photos);
        return;
      }
      code.value = '';
      show(gift, photos);
    } catch (error) {
      releasePhotos(photos);
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  } }, el('label', { for: 'code', text: '礼物解密码' }), code, submit);
  root.replaceChildren(el('section', { class: 'unlock' },
    el('span', { class: 'brand-icon', text: '❄︎', 'aria-hidden': 'true' }),
    el('h1', { text: '圣诞之约' }), el('p', { text: '无需账号，输入送礼人单独发来的礼物解密码即可打开。' }), form, status));
}

function open() {
  clearGift();
  try {
    const id = storedGiftId(location.hash);
    if (id) { unlock({ id }); return; }
    const payload = parseShare(location.hash);
    if (payload.type === 'encrypted') unlock(payload);
    else if (payload.type === 'open') show(payload.gift);
    else demo();
  } catch (error) {
    root.replaceChildren(el('section', { class: 'unlock' }, el('h1', { text: '礼物暂不可用' }),
      el('p', { text: error.message }),
      el('a', { class: 'button button-quiet', href: './gift.html', text: '打开示例' })));
  }
}

open();
window.addEventListener('hashchange', open);
window.addEventListener('pagehide', clearGift);
window.addEventListener('pageshow', (event) => { if (event.persisted) open(); });
