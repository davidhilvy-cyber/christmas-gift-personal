import { newGift } from './order.mjs';
import { renderGift } from './gift.mjs';
import { parseShare, unlockShare } from './share.mjs?v=4';
import { element as el } from './util.mjs';

const root = document.querySelector('#gift-root');
let dispose;
function show(gift) {
  dispose?.();
  if (!gift.sharedPhoto) {
    dispose = renderGift(root, gift);
    return;
  }
  const photo = URL.createObjectURL(new Blob([gift.sharedPhoto], { type: 'image/jpeg' }));
  const cleanup = renderGift(root, { ...gift, photos: [photo] });
  dispose = () => {
    cleanup();
    URL.revokeObjectURL(photo);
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
  const code = el('input', { id: 'code', type: 'password', required: true, maxlength: 40,
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '粘贴送礼人发来的解密码' });
  const submit = el('button', { type: 'submit', class: 'button button-gold', text: '打开我的礼物' });
  const status = el('p', { class: 'gift-status', role: 'status' });
  const form = el('form', { onsubmit: async (event) => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = '正在解密…';
    try {
      const gift = await unlockShare(payload, code.value);
      if (!form.isConnected) return;
      code.value = '';
      show(gift);
    } catch (error) {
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
  dispose?.();
  dispose = null;
  try {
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
window.addEventListener('pagehide', () => dispose?.());
window.addEventListener('pageshow', (event) => { if (event.persisted) open(); });
