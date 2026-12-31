'use strict';

/* 界面零件：建节点、图标（Lucide）、按钮、开关、下拉、说明气泡、弹窗、轻提示。
   对话和模型写的内容一律走 textContent；innerHTML 只用来放下面这张固定的图标表。 */
window.CB = Object.assign(window.CB || {}, (() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; };
  const add = (node, ...children) => { for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) node.append(c); return node; };

  const paths = {
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    float: '<path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4"/><rect width="10" height="7" x="12" y="13" rx="2"/>',
    expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    play: '<path d="m7 4 13 8-13 8z"/>', pause: '<path d="M9 5v14M15 5v14"/>', stop: '<rect width="13" height="13" x="5.5" y="5.5" rx="2"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
    eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M10.73 5.08a10.74 10.74 0 0 1 11.21 6.57 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-1.45 2.49M14.08 14.16a3 3 0 0 1-4.24-4.24M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14M2 2l20 20"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    down: '<path d="m6 9 6 6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', left: '<path d="m15 18-6-6 6-6"/>',
    exit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    out: '<path d="M7 7h10v10M7 17 17 7"/>',
    turn: '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
    fill: '<path d="M5 4h1a3 3 0 0 1 3 3 3 3 0 0 1 3-3h1M13 20h-1a3 3 0 0 1-3-3 3 3 0 0 1-3 3H5M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7M9 7v10"/>',
    paste: '<path d="M15 2H9a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1Z"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M16 4h2a2 2 0 0 1 2 2v2M11 14h10M17 10l4 4-4 4"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    person: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
    voice: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8h8M7 12h10M7 16h6"/>',
    goal: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>',
    signal: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    winmin: '<path d="M6.5 12h11"/>', winmax: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    winrestore: '<path d="M9.5 9V6.5h8v8H15"/><rect x="6.5" y="9.5" width="8" height="8" rx="1.5"/>',
  };
  function icon(name, size) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    if (size) { s.style.width = s.style.height = `${size}px`; }
    s.innerHTML = paths[name] || ''; return s;
  }

  const errorText = error => error && error.message ? error.message : String(error || '没有完成');
  function toast(message, level = 'info', action = null) {
    const host = $('#toasts');
    for (const old of host.querySelectorAll('.toast')) if (old.dataset.text === String(message)) old.remove();
    while (host.children.length >= 3) host.firstElementChild.remove();
    const item = add(el('div', `toast${level === 'error' ? ' error' : ''}`), el('span', '', message)); item.dataset.text = String(message);
    const leave = () => { item.classList.add('leave'); setTimeout(() => item.remove(), 200); };
    if (action) { const b = el('button', 'btn btn-sm', action.label); b.type = 'button'; b.addEventListener('click', () => { leave(); action.run(); }); item.append(b); }
    host.append(item);
    if (host.showPopover) { host.popover = 'manual'; if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); }   // 重新弹一次，压在开着的弹窗上面
    setTimeout(leave, level === 'error' || action ? 6500 : 2600);
  }

  /* 按钮：点了就转、出错就提示、做完复原；busy 期间宽度不变。 */
  function wire(b, handler, disabled) {
    b.type = 'button'; b.disabled = Boolean(disabled);
    b.addEventListener('click', async event => {
      event.stopPropagation();
      if (!handler || b.getAttribute('aria-busy') === 'true') return;
      b.setAttribute('aria-busy', 'true');
      try { await handler(b, event); } catch (err) { toast(errorText(err), 'error'); }
      finally { b.removeAttribute('aria-busy'); }
    });
    return b;
  }
  function button(label, name, handler, { cls = '', disabled = false, title = '' } = {}) {
    const b = add(el('button', `btn ${cls}`.trim()), name ? icon(name) : null, el('span', '', label));
    if (title) b.title = title; return wire(b, handler, disabled);
  }
  function iconButton(title, name, handler, { cls = '', disabled = false } = {}) {
    const b = add(el('button', `icon-btn ${cls}`.trim()), icon(name)); b.title = title; b.setAttribute('aria-label', title.replace(/ +(Ctrl|Esc|[A-Z0-9]).*$/, ''));
    return wire(b, handler, disabled);
  }
  function link(label, name, handler, { cls = '', disabled = false, title = '' } = {}) {
    const b = add(el('button', `link ${cls}`.trim()), name ? icon(name, 14) : null, el('span', 'clip', label)); if (title) b.title = title; return wire(b, handler, disabled);
  }
  function tabs(items, selected, onPick, label) {
    const host = el('div', 'tabs'); host.setAttribute('role', 'tablist'); host.setAttribute('aria-label', label);
    for (const [id, text, count] of items) {
      const b = add(el('button', 'tab', text), count ? el('span', 'num', count) : null); b.type = 'button'; b.dataset.tab = id;
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(id === selected)); b.addEventListener('click', () => onPick(id)); host.append(b);
    }
    return host;
  }
  function toggle(checked, onChange, label, { name = '', disabled = false } = {}) {
    const b = el('button', 'switch'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(Boolean(checked))); b.setAttribute('aria-label', label); b.disabled = disabled;
    if (name) b.dataset.name = name;
    b.addEventListener('click', async () => {
      const next = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(next));
      try { await onChange?.(next); } catch (err) { b.setAttribute('aria-checked', String(!next)); toast(errorText(err), 'error'); }
    });
    return b;
  }
  function tip(text) {
    const b = el('button', 'tip', 'i'); b.type = 'button'; b.setAttribute('aria-label', '说明'); b.setAttribute('aria-expanded', 'false');
    let pop = null;
    const hide = () => { if (!pop) return; pop.classList.remove('show'); const gone = pop; pop = null; b.setAttribute('aria-expanded', 'false'); setTimeout(() => gone.remove(), 180); };
    const show = () => {
      if (pop) return; pop = el('div', 'tip-pop', text); pop.style.position = 'fixed';
      (b.closest('dialog, .drawer') || document.body).append(pop);
      const at = b.getBoundingClientRect(), box = pop.getBoundingClientRect(), host = pop.offsetParent?.getBoundingClientRect?.() || { left: 0, top: 0 };
      const fixedIn = b.closest('.drawer') ? host : { left: 0, top: 0 };
      const x = Math.max(12, Math.min(innerWidth - box.width - 12, at.left - 10)), y = at.bottom + box.height + 16 > innerHeight ? at.top - box.height - 8 : at.bottom + 8;
      pop.style.left = `${x - fixedIn.left}px`; pop.style.top = `${y - fixedIn.top}px`; requestAnimationFrame(() => pop?.classList.add('show')); b.setAttribute('aria-expanded', 'true');
    };
    b.addEventListener('mouseenter', show); b.addEventListener('mouseleave', hide); b.addEventListener('blur', hide);
    b.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); pop ? hide() : show(); });
    return b;
  }
  const line = (label, control, { hint = '', sub = false } = {}) => add(el('div', 'line'), add(el('div', `lead${sub ? ' sub' : ''}`), el('span', '', label), hint ? tip(hint) : null), control);
  function select(options, value, onChange, { name = '', label = '', cls = '', disabled = false } = {}) {
    const s = el('select', `ctl ${cls}`.trim()); if (name) { s.name = name; s.id = name; } if (label) s.setAttribute('aria-label', label); s.disabled = disabled;
    for (const [v, text] of options) s.append(new Option(text, v, false, String(v) === String(value)));
    if (onChange) s.addEventListener('change', () => Promise.resolve(onChange(s.value)).catch(err => toast(errorText(err), 'error')));
    return s;
  }
  function group(title, children, { count = null, end = null, hint = '' } = {}) {
    return add(el('section', 'group'), title ? add(el('div', 'group-head'), el('h4', '', title), count !== null ? el('span', 'num', count) : null, hint ? tip(hint) : null, end ? add(el('div', 'end'), end) : null) : null, children);
  }
  function fold(label, key, children, { cls = 'more', end = '' } = {}) {
    const d = el('details', cls); d.dataset.fold = key;
    return add(d, add(el('summary'), icon('right', 13), el('span', '', label), end ? el('span', 'end', end) : null), children);
  }
  const empty = (text, action = null, name = 'chat') => add(el('div', 'empty'), name ? icon(name) : null, el('span', '', text), action);
  const alertBar = (text, action = null) => { const n = add(el('div', 'alert'), icon('alert'), el('span', 'grow', text), action); n.setAttribute('role', 'alert'); return n; };

  /* 弹窗：标题 + 内容 + 底部按钮。同一时间只有一个。 */
  function dialog(title, { cls = '', foot = null, onClose = null } = {}) {
    const d = $('#editor'); if (d.open) d.close();
    d.className = `dlg ${cls}`.trim(); d.setAttribute('aria-label', title); d.tabIndex = -1; d.replaceChildren();
    const body = el('div', 'dlg-body'), close = () => d.close();
    add(d, add(el('div', 'dlg-head'), el('h3', '', title), iconButton('关闭 Esc', 'x', close)), body, foot ? add(el('div', 'dlg-foot'), foot) : null);
    if (onClose) d.addEventListener('close', onClose, { once: true });
    d.showModal(); d.focus({ preventScroll: true });
    return { dialog: d, body, close };
  }
  function ask(title, rows, yes, run, { danger = false, no = '先不', extra = null } = {}) {
    const go = button(yes, null, async () => { await run(); box.close(); }, { cls: danger ? 'btn-danger' : 'btn-primary' });
    const box = dialog(title, { foot: [button(no, null, () => box.close(), { cls: 'btn-ghost' }), go] });
    const list = el('dl', 'plain'); for (const [k, v] of rows) add(list, el('dt', '', k), el('dd', '', v));
    add(box.body, rows.length ? list : null, extra); go.focus({ preventScroll: true }); return box;
  }

  const clockText = date => date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  function dateOf(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = typeof value === 'number' ? value : /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
    const d = Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(value);
    return Number.isNaN(d.getTime()) || d.getFullYear() < 2000 ? null : d;
  }
  /* 今天只写时刻，昨天、今年、往年依次多写一点 */
  function when(value, short = false) {
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(String(value))) return String(value).slice(0, 5);
    const d = dateOf(value); if (!d) return '';
    const now = new Date(), day = new Date(now); day.setDate(now.getDate() - 1); const t = clockText(d);
    if (d.toDateString() === now.toDateString()) return t;
    const head = d.toDateString() === day.toDateString() ? '昨天' : `${d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '.'}${d.getMonth() + 1}.${d.getDate()}`;
    return short ? head : `${head} ${t}`;
  }
  const plainText = (value, fallback = '') => value === null || value === undefined || value === '' ? fallback
    : typeof value === 'object' ? Object.entries(value).map(([k, v]) => `${k} ${plainText(v)}`).join('；') : String(value);

  return { $, el, add, icon, errorText, toast, button, iconButton, link, tabs, toggle, tip, line, select, group, fold, empty, alertBar, dialog, ask, dateOf, when, plainText };
})());
