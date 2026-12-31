'use strict';

/* 主程序：和桌面端通话、合并状态、画标题栏，再把左右两页交给 talk.js / read.js。 */
(() => {
  const CB = window.CB, { $, el, add, icon, button, toast, errorText } = CB;
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  const blank = () => ({ config: { base_url: '', model_name: '', has_api_key: false, relationship: '朋友', style: '自然简洁', auto_analyze: true, context_limit: 30, save_history: false, always_on_top: false, source: 'ocr', weflow_url: 'http://127.0.0.1:5031', debounce_ms: 1800 }, status: { capture: 'idle', analysis: 'idle', detail: '', last_error: '', source: 'ocr' }, auto_reply: { enabled: false, paused: false, status: 'off', detail: '', allowlist: [], group_mode: 'mention_only', debounce_seconds: 4, cooldown_seconds: 45, hourly_limit: 8, daily_limit: 40, sent_hour: 0, sent_day: 0, recent: [] }, sessions: [], current_session: null, analysis: null, personas: { selected: [], labels: [], max: 3 }, appearance: null, version: '2.9.0' });
  let state = blank(), bridge = null, shell = null, online = false, ready = false, compact = innerWidth <= 640, counter = 0, queued = false, force = false;
  const pending = new Map();

  // ---- 通话 -----------------------------------------------------------------
  const SLOW = { import_chat_records: 600, analyze: 180, regenerate_replies: 180, test_connection: 180, fill_reply: 60, fill_history_reply: 60, load_session_messages: 70, load_media: 70, transcribe_voice: 180, analyze_image: 180, style_learn: 180 };
  function rpc(method, params = {}) {
    if (demo) return CB.demo.request(method, params);
    if (!bridge) return Promise.reject(new Error('要从 ChatBot 的图标打开'));
    return new Promise((resolve, reject) => {
      const id = String(++counter), timeout = setTimeout(() => { pending.delete(id); reject(new Error('等太久了，再试一次')); }, (SLOW[method] || 45) * 1000);
      pending.set(id, { resolve, reject, timeout });
      try { bridge.request(JSON.stringify({ id, method, params })); } catch (err) { clearTimeout(timeout); pending.delete(id); reject(err); }
    });
  }
  async function sync() { const snapshot = await rpc('bootstrap'); if (snapshot) { ready = true; setState(snapshot); } return snapshot; }
  async function action(method, params = {}, done = '') { const result = await rpc(method, params); if (done) toast(done); await sync(); return result; }
  /* 桌面端只发变了的那几项，这里并进手上的整份 */
  function setState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    if (app.talk) snapshot = app.talk.reconcile(snapshot);
    state = { ...state, ...snapshot, config: { ...state.config, ...(snapshot.config || {}) }, status: { ...state.status, ...(snapshot.status || {}) } };
    if (!Array.isArray(state.sessions)) state.sessions = [];
    state.auto_reply = { ...blank().auto_reply, ...(state.auto_reply || {}) };
    for (const k of ['allowlist', 'recent']) if (!Array.isArray(state.auto_reply[k])) state.auto_reply[k] = [];
    render();
  }
  function render(all = false) { force ||= all; if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; const f = force; force = false; paint(f); }); }

  // ---- 标题栏和外观 -----------------------------------------------------------
  const CAPTURE = { idle: ['开始读取', ''], searching: ['在找微信', 'stale'], live: ['在读微信', 'live'], waiting: ['等微信', 'stale'], paused: ['已暂停', ''], error: ['读不到', 'err'] };
  const watching = () => ['live', 'searching'].includes(state.status.capture);
  const stuck = () => state.status.capture === 'error' && state.config.source !== 'archive';   // 微信读不到：点一下是重试，不是暂停
  const live = () => watching() || app.sites.connected().some(site => site.state !== 'paused');
  /* 标题栏那一格：只连了微信就说微信；连了别的，说一共在读几家；哪家要登录就先说哪家 */
  function reading() {
    const archive = state.config.source === 'archive', own = archive ? ['选记录', ''] : CAPTURE[state.status.capture] || CAPTURE.idle, need = app.sites.trouble(), sites = app.sites.live();
    if (need) return [app.sites.join('', need.id, app.sites.stateText(need.id)), 'err', app.sites.join('打开', need.id)];
    if (!app.sites.connected().some(site => site.state !== 'paused')) return own;
    if (stuck()) return ['读不到微信', 'err', `${state.status.detail ? `${state.status.detail} · ` : ''}点一下重试`];
    const names = [...(state.status.capture === 'live' ? ['微信'] : []), ...sites.map(site => site.name)];
    return names.length ? [names.length === 1 ? app.sites.join('在读', sites[0]?.id) : `在读 ${names.length} 家`, 'live', `${names.join('、')} · 点一下暂停`] : own;
  }
  function chrome() {
    const archive = state.config.source === 'archive', [text, dot, says] = reading(), b = $('#status-toggle');
    b.disabled = !available(); b.hidden = !configured(); b.replaceChildren(el('i', `dot ${dot}`), el('span', 'label', text));
    b.title = says ? says : archive ? '选一段记录' : live() ? '点一下暂停' : state.status.detail && state.status.capture === 'error' ? state.status.detail : '点一下开始读'; b.setAttribute('aria-label', `${text}，${b.title}`);
    app.auto.pill($('#auto-reply-pill'));
    const small = $('#compact-button'); $('#app').classList.toggle('compact', compact); small.replaceChildren(icon(compact ? 'expand' : 'float')); small.title = compact ? '回到大窗' : '悬浮小窗'; small.setAttribute('aria-label', small.title);
    const a = state.appearance || {}, html = document.documentElement;
    html.dataset.theme = ['aurora', 'night'].includes(a.theme) ? a.theme : 'paper'; html.dataset.fontScale = String(Math.round((a.font_scale || 1) * 100)); html.dataset.motion = a.motion === false ? 'reduced' : 'full';
    const image = $('#scene-background'), url = app.talk.safeMedia(a.background_url); image.hidden = !url; if (url && image.src !== url) image.src = url;
    html.classList.toggle('has-scene-background', Boolean(url)); html.style.setProperty('--background-dim', a.background_dim ?? .7);
  }
  const configured = () => Boolean(state.config.has_api_key && state.config.base_url && state.config.model_name);
  const available = () => online || demo;

  function paint(all) {
    chrome(); app.sites.onState(); app.settings.render(all); app.catalog.onState(state);
    if (!ready && !demo) return;
    const main = $('#main');
    if (!configured()) { if (!$('#onboarding-form', main)) main.replaceChildren(app.settings.onboarding()); return; }
    let book = $('.book', main);
    if (!book) { book = add(el('div', 'book'), el('section', 'leaf leaf-talk'), el('section', 'leaf leaf-read')); book.children[0].setAttribute('aria-label', '对话'); book.children[1].setAttribute('aria-label', '回复'); main.replaceChildren(book); all = true; }
    app.talk.render(book.children[0], all); app.read.render(book.children[1], all);
  }

  const app = { rpc, sync, action, setState, getState: () => state, render, available, live, demo, go: () => { app.sites.close(); app.settings.close(); render(true); $('#main').focus({ preventScroll: true }); }, playOpening: () => CB.opening.play() };
  app.sites = CB.sites(app); app.auto = CB.auto(app); app.people = CB.people(app); app.settings = CB.settings(app); app.catalog = CB.catalog(app); app.talk = CB.talk(app); app.read = CB.read(app);
  CB.app = app;

  // ---- 窗口 -----------------------------------------------------------------
  function attachShell(channel) {   // 无边框窗口：标题栏是页面画的，移动和缩放交给系统
    shell = channel?.objects?.shell || null; if (!shell) return;
    const bar = $('#titlebar'), box = $('#window-controls'), at = kind => $(`[data-window="${kind}"]`, box); box.hidden = false;
    const paintMax = on => { at('maximize').replaceChildren(icon(on ? 'winrestore' : 'winmax')); at('maximize').title = on ? '还原' : '最大化'; at('maximize').setAttribute('aria-label', at('maximize').title); };
    at('minimize').append(icon('winmin')); at('close').append(icon('x')); paintMax(false);
    box.addEventListener('click', e => { const kind = e.target.closest('[data-window]')?.dataset.window; if (kind === 'minimize') shell.minimize(); else if (kind === 'maximize') shell.toggleMaximize(); else if (kind === 'close') shell.close(); });
    shell.maximizedChanged?.connect(paintMax); shell.isMaximized?.(paintMax);
    const free = target => !target.closest('button,a,input,select,textarea,.window-controls'); let press = null;
    bar.addEventListener('mousedown', e => { press = e.button === 0 && free(e.target) ? { x: e.screenX, y: e.screenY } : null; });
    addEventListener('mousemove', e => { if (!press || !(e.buttons & 1)) { press = null; return; } if (Math.abs(e.screenX - press.x) + Math.abs(e.screenY - press.y) < 4) return; press = null; shell.startMove(); });
    addEventListener('mouseup', () => { press = null; }); bar.addEventListener('dblclick', e => { if (free(e.target)) shell.toggleMaximize(); });
  }
  const begin = () => requestAnimationFrame(() => requestAnimationFrame(() => CB.opening.ready()));   // 等第一页画好
  function startDemo() { online = true; CB.demo.start(app); setState(CB.demo.snapshot()); begin(); }
  const notice = (message, level) => { if (level !== 'error' || message !== state.status.last_error) toast(message, level); };   // 页面上已经写着的错，不再弹一遍
  function connect() {
    if (typeof qt !== 'undefined' && typeof QWebChannel !== 'undefined') {
      new QWebChannel(qt.webChannelTransport, channel => {
        attachShell(channel); if (demo) { startDemo(); return; }
        bridge = channel.objects.bridge; if (!bridge) { offline(); return; } online = true;
        bridge.response.connect(raw => {
          try {
            const r = typeof raw === 'string' ? JSON.parse(raw) : raw, wait = pending.get(String(r.id)); if (!wait) return;
            clearTimeout(wait.timeout); pending.delete(String(r.id)); r.ok ? wait.resolve(r.data) : wait.reject(new Error(typeof r.error === 'string' ? r.error : r.error?.message || '没有完成'));
          } catch { toast('桌面端的回话读不懂', 'error'); }
        });
        bridge.event.connect(raw => { try { const e = typeof raw === 'string' ? JSON.parse(raw) : raw; if (e.type === 'state') setState(e.data); if (e.type === 'toast') setTimeout(notice, 80, e.data?.message || '', e.data?.level); } catch { /* 坏消息直接丢掉，不把原文露出来 */ } });
        sync().then(begin).catch(err => { ready = true; begin(); toast(errorText(err), 'error'); render(true); });
      });
    } else if (demo) startDemo(); else offline();
  }
  function offline() { ready = true; begin(); $('#offline-notice').hidden = false; $('#offline-notice').replaceChildren(CB.alertBar('要从 ChatBot 的图标打开')); render(true); }

  $('#settings-button').append(icon('settings'));
  $('#settings-button').addEventListener('click', () => app.settings.tab ? app.settings.close() : app.settings.open('settings'));
  $('#compact-button').addEventListener('click', async () => { const enabled = !compact; try { await rpc('set_compact', { enabled }); compact = enabled; render(true); } catch (err) { toast(errorText(err), 'error'); } });
  $('#status-toggle').addEventListener('click', () => { const need = app.sites.trouble(); if (need) { app.sites.open(need.id).catch(err => toast(errorText(err), 'error')); return; } if (state.config.source === 'archive' && !app.sites.connected().length) { app.catalog.open(); return; } action(live() && !stuck() ? 'pause_capture' : 'start_capture').catch(err => toast(errorText(err), 'error')); });
  $('#auto-reply-pill').addEventListener('click', () => app.settings.open('auto-reply'));
  $('.brand').addEventListener('click', e => { e.preventDefault(); app.go(); });
  $('#editor').addEventListener('mousedown', e => { if (e.target !== $('#editor')) return; const r = $('#editor').getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('#editor').close(); });
  document.addEventListener('keydown', e => {
    if (e.isComposing || document.querySelector('dialog[open]')) return;
    const cmd = e.ctrlKey || e.metaKey;
    if (cmd && e.key === ',') { e.preventDefault(); app.settings.tab ? app.settings.close() : app.settings.open('settings'); return; }
    if (cmd && e.key.toLowerCase() === 'k' && configured()) { e.preventDefault(); app.sites.close(); app.settings.close(); app.catalog.open(); return; }
    if (e.key === 'Escape' && app.settings.tab) { app.settings.close(); return; }
    if (app.sites.shown) { if (e.key === 'Escape') app.sites.close(); return; }
    if (!app.settings.tab && configured() && app.read.key(e)) e.preventDefault();
  });
  addEventListener('resize', () => { const next = innerWidth <= 640; if (next !== compact) { compact = next; render(); } });
  connect();
})();
