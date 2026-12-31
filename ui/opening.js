'use strict';

/* 开场播放器。影片最后停在纸上的标志，这里在同一位置放一份真的标志接过来，
   缩成「标志 + ChatBot」，再落进标题栏。放不放写在网址里（?intro=0），不用等桌面端连上。
   点一下、Esc、回车、空格都能跳过；影片打不开、卡住，或者系统要求少动画，就只走标志那一段，也不出声。 */
window.CB = window.CB || {};
window.CB.opening = (() => {
  const LEAVE_AT = 7.5, SIDE = .7222, NIGHTFALL = 240, READY_CAP = 12000, STUCK = 2200;   // LEAVE_AT：标志已经画完、画面不再动的时刻
  const root = document.documentElement, query = new URLSearchParams(location.search), home = document.currentScript?.parentNode, first = document.querySelector('#opening');
  const stats = { state: 'idle', frames: 0, dropped: 0, drift: 0, pulls: 0, started: 0, left: 0, done: 0, reason: '' };
  let layer = null, video, dusk, lockup, word, leaving = false, appReady = false, onReady = null, timers = [];
  const wait = ms => new Promise(r => timers.push(setTimeout(r, ms))), quiet = () => query.get('motion') === '0' || matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion === 'reduced';
  const fade = (node, to, ms, easing = 'ease') => node.animate([{ opacity: getComputedStyle(node).opacity }, { opacity: to }], { duration: ms, easing, fill: 'forwards' }).finished.catch(() => {});
  const MOVE = 'cubic-bezier(.45,.05,.15,1)';

  function build() {
    const make = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
    layer = make('div'); layer.id = 'opening'; layer.setAttribute('aria-hidden', 'true'); dusk = make('div', 'dusk'); video = make('video'); lockup = make('div', 'lockup'); word = make('span'); word.textContent = 'ChatBot';
    const mark = make('img'); mark.src = 'mark.svg'; mark.alt = ''; lockup.append(mark, word);
    video.muted = true; video.playsInline = true; video.preload = 'auto'; video.disablePictureInPicture = true; layer.append(dusk, video, lockup); return layer;
  }
  /* 声音（opening.ogg）跟着影片走：影片是主时钟，差得多了才把声音拉回来，标志落位以后余音自己放完。
     声卡第一次打开要三百多毫秒，所以影片还在载入时就用听不见的音量先放着
     （音量是 0 时 Chromium 不开声卡，等于没预热），等它真走起来，影片一动再归零对齐。
     放不出来就当没有这回事，不影响开场。LEAD_IN 补的是跳转本身的延迟。 */
  const LEAD_IN = .05, DRIFT = .09, WARM_CAP = 700;
  let tune = null, pulled = 0;
  function drop(t) { if (tune === t) tune = null; t.pause(); t.removeAttribute('src'); t.load(); }
  function warm() { hush(); const t = tune = new Audio('opening.ogg'); t.volume = .0005; t.addEventListener('ended', () => drop(t)); t.play().catch(() => { if (tune === t) drop(t); }); }
  const warmed = () => new Promise(done => { const from = performance.now(), look = () => { if (!tune || tune.currentTime > .1 || performance.now() - from > WARM_CAP) done(); else setTimeout(look, 8); }; look(); });
  function sing() { if (!tune) return; pulled = performance.now(); tune.currentTime = video.currentTime + LEAD_IN; tune.volume = 1; }
  function follow() {
    if (!tune || tune.paused || tune.seeking || video.seeking || performance.now() - pulled < 400) return;
    const gap = tune.currentTime - video.currentTime; stats.drift = Math.round(gap * 1000);
    if (Math.abs(gap) > DRIFT) { pulled = performance.now(); stats.pulls++; tune.currentTime = video.currentTime + LEAD_IN; }
  }
  function hush(ms = 220) {
    const t = tune; if (!t) return; tune = null;
    const from = t.volume, at = performance.now(), id = setInterval(() => { const k = Math.min(1, (performance.now() - at) / ms); t.volume = from * (1 - k) ** 2; if (k === 1) { clearInterval(id); drop(t); } }, 16);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); });   // 收进托盘、最小化以后别在后台响
  // 一组「标志中心在哪、放大几倍」→ transform
  const place = (x, y, k) => `translate(${x - 11 * k}px, ${y - lockup.offsetHeight / 2 * k}px) scale(${k})`;
  const filmMark = () => { const h = Math.max(innerHeight, innerWidth * 9 / 16) + 2; return place(innerWidth / 2, innerHeight / 2, h * SIDE / 22); };
  const centered = () => { const k = Math.min(4, innerWidth / 130); return place(innerWidth / 2 - lockup.offsetWidth * k / 2 + 11 * k, innerHeight / 2, k); };
  function atHome() { const brand = document.querySelector('.titlebar .brand img')?.getBoundingClientRect(); return brand ? place(brand.left + brand.width / 2, brand.top + brand.height / 2, brand.width / 22) : centered(); }

  async function start() {
    root.classList.add('in-opening'); stats.state = 'film'; stats.started = performance.now(); leaving = false;
    addEventListener('keydown', onKey, true); layer.addEventListener('pointerdown', skip);
    if (quiet() || innerWidth < 700) { leave('mark'); return; }
    video.src = 'opening.webm'; warm(); fade(dusk, 1, NIGHTFALL);
    video.addEventListener('error', () => leave('error'), { once: true });
    video.addEventListener('ended', () => leave('end'), { once: true });
    const nightfall = wait(NIGHTFALL - 40);
    try { await new Promise((ok, no) => { if (video.readyState >= 3) ok(); video.addEventListener('canplay', ok, { once: true }); video.addEventListener('error', no, { once: true }); timers.push(setTimeout(no, 4000)); }); await Promise.all([nightfall, warmed()]); if (leaving) return; fade(video, 1, 60); await video.play(); sing(); }
    catch { if (!leaving) leave('error'); return; }
    let last = -1, still = 0;
    const watch = () => { if (leaving) return; if (document.hidden) { timers.push(setTimeout(watch, 250)); return; } still = video.currentTime > last ? 0 : still + 250; last = video.currentTime; if (still >= STUCK) leave('stuck'); else timers.push(setTimeout(watch, 250)); };
    watch();
    const tick = () => { if (leaving) return; stats.frames++; follow(); if (video.currentTime >= LEAVE_AT) leave('film'); else video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick); };
    tick();
  }
  /* 接过标志 → 缩成一组 → 等界面备好 → 落进标题栏、揭开纸 */
  async function leave(reason) {
    if (leaving) return; leaving = true; stats.reason = reason; stats.state = 'leave'; stats.left = performance.now(); stats.dropped = video.getVideoPlaybackQuality?.().droppedVideoFrames || 0;
    const mine = layer, film = reason === 'film' || reason === 'end', brisk = reason === 'skip';
    if (!film) hush();
    await document.fonts.load('600 16px "Noto Serif SC"', 'ChatBot').catch(() => {});
    if (film) {
      lockup.style.transform = filmMark(); await fade(lockup, 1, 90);
      video.style.display = dusk.style.display = 'none';
      const to = centered(); lockup.animate([{ transform: filmMark() }, { transform: to }], { duration: 820, easing: 'cubic-bezier(.6,0,.12,1)', fill: 'forwards' });
      word.animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 470, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'forwards' });
      await wait(820 + 80);
    } else {
      video.pause(); lockup.style.transform = centered(); word.style.opacity = 1; fade(video, 0, 180); fade(dusk, 0, 220); await fade(lockup, 1, 220); await wait(brisk ? 0 : 200);
    }
    if (!appReady) await Promise.race([new Promise(r => { onReady = r; }), wait(READY_CAP)]);
    if (mine !== layer) return;
    // 趁标志停着不动，把工作台先画好、把影片拆掉：这两件事各要卡一两百毫秒，留到落位时做就会顿一下
    const rest = wait(brisk ? 60 : 300); unload(); root.classList.add('pre-opening');
    for (let i = 0, calm = 0, at = performance.now(); i < 30 && calm < 3; i++) { await new Promise(r => requestAnimationFrame(r)); const now = performance.now(); calm = i > 1 && now - at < 24 ? calm + 1 : 0; at = now; }
    await rest; if (mine !== layer) return;
    const from = centered(), to = atHome(), ink = getComputedStyle(document.querySelector('.titlebar .brand') || document.body).color, small = document.querySelector('.brand-type')?.getClientRects().length === 0;
    let cover = '#f2ece0';
    if (root.dataset.theme === 'night') {   // 夜里先把纸熄成夜色，标志换成夜里那份，再往上走
      const mark = lockup.querySelector('img'), dark = mark.cloneNode(); dark.className = 'dark'; dark.style.filter = getComputedStyle(document.querySelector('.titlebar .brand img')).filter; lockup.append(dark);
      cover = getComputedStyle(root).getPropertyValue('--paper').trim(); const slow = { duration: 420, easing: 'ease', fill: 'forwards' };
      dark.animate([{ opacity: 0 }, { opacity: 1 }], slow); mark.animate([{ opacity: 1 }, { opacity: 0 }], slow); lockup.animate([{ color: '#2b2621' }, { color: ink }], slow);
      await mine.animate([{ backgroundColor: '#f2ece0' }, { backgroundColor: cover }], slow).finished.catch(() => {});
    }
    lockup.animate([{ transform: from }, { transform: to }], { duration: 640, easing: MOVE, fill: 'forwards' });
    if (small) word.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: 'forwards' });
    mine.animate([{ backgroundColor: cover }, { backgroundColor: `color-mix(in srgb, ${cover} 0%, transparent)` }], { duration: 420, delay: 160, easing: 'ease', fill: 'forwards' });
    root.classList.add('after-opening'); await wait(150); root.classList.remove('in-opening'); document.querySelector('.titlebar .brand').style.visibility = 'hidden';
    await wait(510); finish();
  }
  function unload() { if (!video) return; video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null; }
  function finish() {
    for (const t of timers) clearTimeout(t); timers = []; removeEventListener('keydown', onKey, true);
    root.classList.remove('in-opening'); const brand = document.querySelector('.titlebar .brand'); if (brand) brand.style.visibility = '';
    unload(); layer?.remove(); layer = null; stats.state = 'done'; stats.done = performance.now(); setTimeout(() => root.classList.remove('after-opening', 'pre-opening'), 700);
  }
  function skip() { leave('skip'); }
  function onKey(event) { event.stopPropagation(); if (['Escape', 'Enter', ' '].includes(event.key)) { event.preventDefault(); skip(); } }

  const api = {
    stats, get playing() { return Boolean(layer); }, get video() { return video; }, get tune() { return tune; },
    ready() { appReady = true; onReady?.(); },
    play() { if (layer) return; document.body.prepend(build()); start(); },
  };
  if (query.get('intro') === '0') { first?.remove(); stats.state = 'off'; }
  else { const next = build(); first ? first.replaceWith(next) : (home || document.body).prepend(next); start(); }
  return api;
})();
