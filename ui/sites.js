'use strict';

/* 小红书、抖音、X：设置里的「平台」一页，和占住整块正文的平台网页。
   网页是桌面端的一层原生窗口，盖在 .site-slot 上面；这里只画边框，并把位置告诉桌面端。 */
window.CB.sites = app => {
  const { $, el, add, icon, button, iconButton, toast, toggle, line, group, ask, errorText } = window.CB;
  const { rpc, sync, getState, available, demo } = app;
  const NAMES = { xhs: '小红书', douyin: '抖音', x: 'X' }, MARKS = { xhs: '红', douyin: '抖', x: 'X' };
  const STATES = { off: ['没连', ''], connecting: ['正在连', 'stale'], live: ['在读', 'live'], login: ['要登录', 'err'], verify: ['要做个验证', 'err'], passcode: ['要输聊天密码', 'err'], error: ['打不开', 'err'], paused: ['已暂停', ''] };
  const NEEDS = ['login', 'verify', 'passcode'], host = $('#site-page');
  let shown = null, leave = false, frame = 0, retry = 0, observer = null;

  const is = source => Object.hasOwn(NAMES, source || '');
  const nameOf = source => NAMES[source] || '微信';
  /* 接在汉字前后时，字母要空一格 */
  const join = (before, source, after = '') => { const name = nameOf(source), gap = /^[A-Za-z]/.test(name) ? ' ' : ''; return `${before}${before && gap}${name}${after && gap}${after}`; };
  const all = () => Array.isArray(getState().social) ? getState().social : [];
  const of = id => all().find(site => site.id === id) || { id, name: NAMES[id], state: 'off', unread: 0, detail: '' };
  const connected = () => all().filter(site => site.state !== 'off');
  const live = () => all().filter(site => site.state === 'live');
  const trouble = () => all().find(site => NEEDS.includes(site.state));
  /* 头像右下角一个字，认得出是哪家 */
  const mark = source => is(source) ? el('i', 'from', MARKS[source]) : null;

  // ---- 网页 -----------------------------------------------------------------
  function place() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(async () => {
      const slot = $('.site-slot', host); if (!shown || !slot) return;
      const box = slot.getBoundingClientRect(), id = shown;
      try {
        const result = await rpc('social_show', { id, rect: [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)] });
        if (result?.success === false && shown === id) { clearTimeout(retry); retry = setTimeout(place, 500); }
      } catch (err) { toast(errorText(err), 'error'); close(); }
    });
  }
  function head() {
    const site = of(shown), [text, dot] = STATES[site.state] || STATES.off;
    $('.site-head', host).replaceChildren(iconButton('返回 Esc', 'left', close), el('h3', '', NAMES[shown]), el('i', `dot ${dot}`), el('span', 'said', text), el('span', 'grow'), iconButton('重新打开', 'refresh', () => rpc('social_retry', { id: shown }), { disabled: !available() }));
  }
  async function open(id) {
    if (!is(id)) return;
    const state = of(id).state;
    if (state === 'off') { await rpc('social_connect', { id }); await sync(); } else if (state === 'error') await rpc('social_retry', { id });
    app.settings.close(); leave = state === 'off' || NEEDS.includes(state); shown = id;
    host.replaceChildren(el('header', 'site-head'), add(el('div', 'site-slot'), add(el('div', 'ghost-lines'), el('div', 'skeleton tall'), el('div', 'skeleton'), el('div', 'skeleton'))));
    host.setAttribute('aria-label', NAMES[id]); host.hidden = false; $('#app').classList.add('has-site'); head();
    observer?.disconnect(); observer = new ResizeObserver(place); observer.observe($('.site-slot', host)); place();
    $('.site-head .icon-btn', host).focus({ preventScroll: true });
  }
  function close() {
    if (!shown) return; shown = null; clearTimeout(retry); observer?.disconnect(); observer = null;
    host.hidden = true; host.replaceChildren(); $('#app').classList.remove('has-site');
    rpc('social_hide').catch(() => {}); $('#main').focus({ preventScroll: true });
  }
  /* 登录好了就自己收起来 */
  function onState() {
    if (!shown) return;
    const site = of(shown); head();
    if (NEEDS.includes(site.state)) leave = true;
    if (leave && site.state === 'live') { close(); toast(join('', site.id, '连上了'), 'info', { label: '选会话', run: () => app.catalog.open(null, { filter: site.id }) }); }
    else if (site.state === 'off') close();
  }

  // ---- 设置里的一页 -----------------------------------------------------------
  function leaveSite(site) {
    ask(join('退出', site.id), [['清掉', '登录、读到的私信、名单里的人'], ['留着', '记忆、模型设置']], '退出登录', async () => { await rpc('social_forget', { id: site.id }); await sync(); toast(join('', site.id, '已退出')); }, { danger: true });
  }
  function render() {
    const root = el('div'), list = el('div');
    for (const id of Object.keys(NAMES)) {
      const site = of(id), [text, dot] = STATES[site.state] || STATES.off, off = site.state === 'off', need = NEEDS.includes(site.state);
      const go = off || need ? button('登录', null, () => open(id), { cls: 'btn-sm btn-primary', disabled: !available() })
        : site.state === 'error' ? button('重试', 'refresh', () => rpc('social_retry', { id }), { cls: 'btn-sm', disabled: !available() })
          : button('打开', null, () => open(id), { cls: 'btn-sm', disabled: !available() || site.state === 'paused' });
      if (need && site.state !== 'login') $('span', go).textContent = site.state === 'verify' ? '去验证' : '去输入';
      list.append(add(el('div', 'person site-row'), el('span', 'avatar small', MARKS[id]),
        add(el('span', 'copy'), el('b', '', NAMES[id]), off ? null : add(el('span', 'state'), el('i', `dot ${dot}`), `${site.state === 'error' && site.detail ? site.detail : text}${site.state === 'live' && site.unread ? ` · ${site.unread} 条未读` : ''}`)),
        go, off ? null : iconButton('退出登录', 'exit', () => leaveSite(site), { disabled: !available() })));
    }
    return add(root, group('私信', list), group('新消息', line('来了就读全文', toggle(getState().config.social_read, value => rpc('social_set', { read: value }).then(sync), '来了就读全文', { disabled: !available() }), { hint: '读全文等于点开会话，对方会看到已读。关着时先按会话列表上那一句给建议；你点开的会话和自动回复名单里的会话照样读全文。' })));
  }

  // ---- 填进去 ----------------------------------------------------------------
  /* 填好以后把网页亮出来，自己看一眼再按发送 */
  async function filled(source) {
    if (demo) { toast(join('演示数据，没有写进', source)); return; }
    toast(join('已填入', source)); if (is(source)) await open(source);
  }
  return { is, nameOf, join, mark, connected, live, trouble, open, close, onState, render, filled, get shown() { return shown; }, stateText: id => (STATES[of(id).state] || STATES.off)[0] };
};
