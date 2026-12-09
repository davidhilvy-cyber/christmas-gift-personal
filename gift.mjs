import { music, themes } from './order.mjs';
import { button, element as el, limit } from './util.mjs';

export function renderGift(root, order) {
  const theme = themes[order.theme];
  const gift = el('article', { class: 'gift' });
  gift.style.setProperty('--gift-accent', theme.color);
  const heading = el('header', { class: 'gift-heading' },
    el('div', { class: 'eyebrow', text: '✧  CHRISTMAS RENDEZVOUS' }),
    el('h1', { text: order.to ? '致 ' + order.to : '圣诞之约' }));
  if (order.features.intro) heading.append(el('p', { class: 'gift-intro', text: order.introText || '一份只给你的冬夜礼物' }));

  const stage = el('div', { class: 'gift-stage' });
  const poster = el('img', { class: 'poster', alt: '', src: './assets/theme-' + order.theme + '.webp' });
  const scene = el('div', { class: 'gift-scene' }, poster, stage);
  const status = el('p', { class: 'gift-status', role: 'status' });
  const actions = el('div', { class: 'gift-mode' });
  let engine = null;
  let loading = false;
  let retries = 0;
  let disposed = false;
  let camera = null;
  let pickedQuality = false;
  const mode = button('散开星云', () => {
    if (!engine) return;
    const next = engine.mode() === 'TREE' ? 'SCATTER' : 'TREE';
    engine.mode(next);
    mode.textContent = next === 'TREE' ? '散开星云' : '聚成圣诞树';
  });
  mode.disabled = true;
  const quality = el('select', {
    disabled: true,
    onchange: (event) => {
      pickedQuality = true;
      engine?.setQuality(event.target.value);
    }
  },
  el('option', { value: 'high', text: '高画质' }),
  el('option', { value: 'medium', text: '中画质' }),
  el('option', { value: 'low', text: '低画质' }));
  const audio = new Audio('./assets/' + order.music + '.mp3');
  audio.preload = 'none';
  const soundtrack = button('♪ 播放音乐', async () => {
    if (!audio.paused) { audio.pause(); return; }
    soundtrack.disabled = true;
    musicNotice.textContent = '正在打开「' + music[order.music] + '」…';
    try {
      if (audio.error) audio.load();
      await limit(audio.play(), 9000);
      musicNotice.textContent = '';
    } catch {
      audio.pause();
      musicNotice.textContent = '音乐暂时无法播放，请再次点按重试。';
    } finally { soundtrack.disabled = false; }
  });
  audio.loop = true;
  audio.addEventListener('play', () => { soundtrack.textContent = 'Ⅱ 暂停音乐'; });
  audio.addEventListener('pause', () => { soundtrack.textContent = '♪ 播放音乐'; });
  audio.addEventListener('error', () => { musicNotice.textContent = '音乐载入失败，可重新点按播放。'; });
  const musicNotice = el('p', { class: 'gift-status', role: 'status' });

  actions.append(mode);
  actions.append(el('label', { class: 'gift-quality' }, '画质', quality));
  if (order.features.music) actions.append(soundtrack);
  const cameraStatus = el('p', { class: 'gift-status', role: 'status' });
  const cameraOption = button('启用摄像头手势', toggleCamera);
  const dismissCamera = button('继续触屏', () => {
    cameraStatus.textContent = '可随时使用触屏拖动和切换星云。';
    dismissCamera.hidden = true;
  });
  if (order.features.gestures) {
    actions.append(cameraOption, dismissCamera);
    cameraStatus.textContent = '要启用摄像头手势吗？画面只在本机识别，不会显示。离开页面时摄像头自动关闭。';
  }

  gift.append(heading, scene, actions, status, cameraStatus, musicNotice);
  gift.append(el('p', { class: 'gift-message', text: order.message || '圣诞快乐！' }),
    el('p', { class: 'gift-signature', text: order.from ? '—— ' + order.from : '' }));

  const extras = el('div');
  let clearViewer;
  if (order.features.photos && order.photos.length) {
    const gallery = el('div', { class: 'gift-gallery' });
    const enlarged = el('img', { class: 'photo-large', alt: '放大的回忆照片', hidden: true });
    const photoStatus = el('p', { class: 'gift-status', role: 'status' });
    let selected = -1;
    const fullscreen = button('全屏查看照片', () => openViewer(selected));
    fullscreen.hidden = true;

    function openViewer(index) {
      if (index < 0) return;
      clearViewer?.();
      const image = el('img', { alt: '' });
      const position = el('p', { role: 'status' });
      const dialog = el('dialog', { class: 'photo-lightbox', 'aria-label': '全屏照片浏览' });
      const close = () => {
        dialog.remove();
        clearViewer = undefined;
        if (fullscreen.isConnected) fullscreen.focus({ preventScroll: true });
      };
      clearViewer = close;
      const show = (next) => {
        index = (next + order.photos.length) % order.photos.length;
        image.src = order.photos[index];
        image.alt = '全屏照片 ' + (index + 1);
        position.textContent = (index + 1) + ' / ' + order.photos.length;
      };
      dialog.append(el('div', { class: 'photo-lightbox-actions' }, button('关闭全屏', close),
        ...(order.photos.length > 1 ? [button('上一张照片', () => show(index - 1)), button('下一张照片', () => show(index + 1))] : []),
        position), image);
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
      dialog.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowLeft') show(index - 1);
        if (event.key === 'ArrowRight') show(index + 1);
      });
      show(index);
      document.body.append(dialog);
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    order.photos.forEach((source, index) => {
      const photo = el('img', { src: source, alt: '回忆照片 ' + (index + 1), loading: 'lazy' });
      photo.addEventListener('error', () => { photoStatus.textContent = '有照片暂不可用。可重新打开礼物重试。'; });
      const pick = el('button', { type: 'button', 'aria-label': '查看照片 ' + (index + 1), 'aria-pressed': 'false' }, photo);
      pick.addEventListener('click', () => {
        for (const item of gallery.querySelectorAll('button')) item.setAttribute('aria-pressed', 'false');
        if (selected === index) {
          selected = -1;
          enlarged.hidden = true;
          fullscreen.hidden = true;
          engine?.mode('TREE');
          mode.textContent = '散开星云';
          return;
        }
        selected = index;
        pick.setAttribute('aria-pressed', 'true');
        enlarged.src = source;
        enlarged.hidden = false;
        fullscreen.hidden = false;
        engine?.focus(index);
        mode.textContent = '聚成圣诞树';
      });
      gallery.append(pick);
    });
    gallery.append(enlarged);
    extras.append(el('section', { class: 'gift-extra', 'aria-label': '回忆照片' }, gallery, fullscreen, photoStatus));
  }
  if (order.features.letter && order.letter) {
    extras.append(el('details', { class: 'gift-extra' }, el('summary', { text: '✉ 打开藏着的信' }),
      el('article', { text: order.letter })));
  }
  if (order.features.box) {
    const box = button('✦ 打开礼物盒', () => {
      extras.hidden = !extras.hidden;
      box.setAttribute('aria-expanded', String(!extras.hidden));
      box.textContent = extras.hidden ? '✦ 打开礼物盒' : '✦ 收起礼物盒';
      farewell.hidden = extras.hidden;
    });
    box.setAttribute('aria-expanded', 'false');
    extras.hidden = true;
    gift.append(el('section', { class: 'gift-box' }, box));
  }
  const farewell = el('p', { class: 'gift-outro', text: order.outroText || '愿这个冬天，有人与你分享星光。', hidden: order.features.box });
  gift.append(extras);
  if (order.features.outro) gift.append(farewell);
  root.replaceChildren(gift);

  function fallback(message, retry = true) {
    stopCamera();
    engine?.dispose();
    engine = null;
    scene.classList.remove('live');
    mode.disabled = true;
    quality.disabled = true;
    status.textContent = message;
    if (retry) status.append(button('重试 3D', () => loadTree()));
  }

  async function loadTree() {
    if (loading || disposed) return;
    loading = true;
    status.textContent = '正在准备 3D 圣诞树…';
    try {
      const engineUrl = './core/engine.mjs?v=6' + (retries ? '&retry=' + retries : '');
      const { startTree } = await limit(import(engineUrl), 10_000);
      if (disposed) return;
      if (!window.WebGLRenderingContext) {
        fallback('此浏览器暂不可用 3D，已切换轻量画面。', false);
        return;
      }
      engine = startTree(stage, order, () => fallback('图形资源中断，已切换轻量画面。'));
      scene.classList.add('live');
      engine.mode();
      mode.disabled = false;
      if (pickedQuality) engine.setQuality(quality.value);
      quality.disabled = false;
      status.textContent = '拖动旋转 · 点按切换星云';
      engine.photosReady.then((count) => {
        if (!disposed && order.features.photos && count !== order.photos.length) {
          status.textContent = '部分照片未能挂到树上，可在照片区查看。';
        }
      });
    } catch {
      if (!disposed) fallback('3D 暂未加载，已切换轻量画面，祝福与音乐仍可打开。');
    } finally { loading = false; retries++; }
  }

  function stopCamera() {
    const attempt = camera;
    camera = null;
    attempt?.abort();
    cameraOption.textContent = '启用摄像头手势';
  }

  function stopCameraWhenHidden() {
    if (!document.hidden || !camera) return;
    stopCamera();
    cameraStatus.textContent = '页面已切到后台，摄像头已关闭。可重新启用手势。';
  }

  async function toggleCamera() {
    if (disposed || document.hidden) return;
    if (camera) { stopCamera(); cameraStatus.textContent = '摄像头已关闭，触屏仍可操作。'; return; }
    if (!engine) { cameraStatus.textContent = '请先打开 3D 画面。'; return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      cameraStatus.textContent = '此浏览器或连接暂不支持摄像头，可以继续触屏。';
      return;
    }
    const attempt = new AbortController();
    camera = attempt;
    dismissCamera.hidden = true;
    cameraOption.textContent = '关闭摄像头';
    cameraStatus.textContent = '等待摄像头授权…';
    try {
      const permission = navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 24 } }, audio: false
      }).then((opened) => {
        const stopTracks = () => opened.getTracks().forEach((track) => track.stop());
        if (attempt.signal.aborted || document.hidden) {
          stopTracks();
          throw Error('Camera cancelled');
        }
        attempt.signal.addEventListener('abort', stopTracks, { once: true });
        return opened;
      });
      const stream = await limit(permission, 30_000);
      if (attempt.signal.aborted) return;
      cameraStatus.textContent = '正在加载手势识别，可继续触屏…';
      const { startGestures } = await limit(import('./core/gestures.mjs?v=3&retry=' + retries++), 12_000);
      if (attempt.signal.aborted) return;
      await limit(startGestures({
        stream, signal: attempt.signal, status: (message, ended) => {
          if (camera !== attempt) return;
          if (cameraStatus.textContent !== message) cameraStatus.textContent = message;
          if (message.startsWith('张开') || message.startsWith('捏合')) mode.textContent = '聚成圣诞树';
          if (message.startsWith('握拳')) mode.textContent = '散开星云';
          if (ended) stopCamera();
        }
      }), 25_000);
    } catch (error) {
      if (camera === attempt) {
        stopCamera();
        cameraStatus.textContent = ['NotAllowedError', 'PermissionDeniedError'].includes(error.name)
          ? '摄像头未获授权，可以继续触屏操作。'
          : '摄像头或手势资源暂不可用，可以触屏或点击重试。';
      }
    }
  }

  if (order.features.gestures) document.addEventListener('visibilitychange', stopCameraWhenHidden);
  loadTree();

  return () => {
    disposed = true;
    clearViewer?.();
    document.removeEventListener('visibilitychange', stopCameraWhenHidden);
    stopCamera();
    audio.pause();
    audio.removeAttribute('src');
    engine?.dispose();
  };
}
