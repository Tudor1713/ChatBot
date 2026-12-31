'use strict';

/* 选会话：搜索框就是标题，方向键走，回车开。加自动回复名单时可以多选。 */
window.CB.catalog = app => {
  const { $, el, add, icon, button, iconButton, tabs, toast, empty, alertBar, dialog, errorText, when } = window.CB;
  const { rpc, sync, getState, available } = app;
  const ROW = 60, host = $('#session-catalog');
  const s = { items: [], query: '', filter: 'all', cursor: null, more: false, total: null, busy: false, serial: 0, multi: false, picked: new Map(), done: null, at: 0, error: '', detail: '' };
  let timer = null, importing = '', social = null;

  const nameOf = item => String(item.title || item.name || item.display_name || item.remark || '未命名');
  const isGroup = item => Boolean(item.type === 'group' || item.is_group || String(item.id).endsWith('@chatroom'));
  function previewOf(item) {
    if (item.preview_status === 'pending') return '…';
    const last = item.last_message, raw = (typeof last === 'object' && last ? last.text : item.preview || last) || '', kind = typeof last === 'object' && last ? last.kind : item.kind || item.last_message_kind;
    const mark = kind === 'image' ? '[图片]' : kind === 'voice' ? '[语音]' : '';
    return !mark || String(raw).startsWith(mark) ? String(raw) : `${mark} ${raw}`.trim();
  }

  function open(done = null, { multi = false, selected = [], filter = 'all' } = {}) {
    if (host.open) { $('#session-search')?.focus({ preventScroll: true }); return; }
    Object.assign(s, { items: [], query: '', filter, cursor: null, more: false, busy: false, done, multi, at: 0, error: '', detail: '' }); s.serial++;
    s.picked = new Map(selected.map(item => [String(item.session_id), { ...item, session_id: String(item.session_id), type: item.type || (item.is_group ? 'group' : 'private') }]));
    const input = el('input'); input.id = 'session-search'; input.type = 'search'; input.placeholder = '好友或群聊'; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', '搜索会话');
    input.addEventListener('input', () => { clearTimeout(timer); s.query = input.value; s.serial++; s.busy = false; timer = setTimeout(() => fetchPage(true), 200); });
    const list = el('div', 'catalog-list'); let frame;
    list.addEventListener('scroll', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (rows().length > 80) paint(); if (s.more && !s.busy && list.scrollHeight - list.scrollTop - list.clientHeight < 200) fetchPage(false); }); });
    host.className = 'dlg'; host.replaceChildren(add(el('div', 'find'), icon('search', 18), input, iconButton('关闭 Esc', 'x', () => host.close())), el('div', 'sources'), list, el('div', 'catalog-foot'));
    host.showModal(); input.focus({ preventScroll: true }); fetchPage(true);
  }
  const rows = () => s.items.filter(item => !s.multi || item.auto_reply_eligible);
  async function fetchPage(reset) {
    if (s.busy) return;
    const serial = ++s.serial; s.busy = true;
    if (reset) { s.cursor = null; s.at = 0; }
    paint();
    try {
      const page = await rpc('list_sessions', { query: s.query.trim(), source: s.filter, cursor: reset ? null : s.cursor, limit: 24 });
      if (serial !== s.serial) return;
      if (reset) { s.items = []; $('.catalog-list', host).scrollTop = 0; }
      const seen = new Set(s.items.map(item => item.id));
      for (const item of page.items || []) if (item.id && !seen.has(item.id)) { s.items.push(item); seen.add(item.id); }
      merge(getState().catalog?.preview_updates);
      s.cursor = page.next_cursor ?? null; s.more = Boolean(page.has_more && s.cursor !== null); s.total = page.total ?? null; s.error = '';
      s.detail = page.available === false ? page.warning || page.detail || page.message || '还没连上会话来源' : page.warning || '';
    } catch (err) {
      if (serial !== s.serial) return;
      s.error = errorText(err); if (reset) s.items = getState().sessions.filter(item => !s.query || nameOf(item).includes(s.query));
    } finally { if (serial === s.serial) { s.busy = false; paint(); } }
  }
  function merge(updates) {
    const list = Array.isArray(updates) ? updates : updates && typeof updates === 'object' ? Object.entries(updates).map(([id, item]) => ({ id, ...item })) : [];
    let changed = false;
    for (const next of list) { const item = s.items.find(found => found.id === next.id); if (item && item.preview_status === 'pending') { Object.assign(item, next); changed = true; } }
    return changed;
  }
  async function choose(item, row) {
    const id = String(item.id);
    if (s.multi) {
      if (s.picked.has(id)) s.picked.delete(id);
      else {   // 屏幕识别的微信会话一次只能有一个，不能和微信的别的来源混用
        const wechat = [...s.picked.values()].filter(entry => !app.sites.is(entry.source));
        if (!app.sites.is(item.source) && (item.source === 'ocr' || wechat.some(entry => entry.source === 'ocr'))) for (const entry of wechat) s.picked.delete(entry.session_id);
        s.picked.set(id, { session_id: id, title: nameOf(item), is_group: isGroup(item), type: isGroup(item) ? 'group' : 'private', source: item.source, ...(item.auto_reply_type_known === false ? { type: undefined, auto_reply_type_known: false } : {}) });
      }
      paint(); return;
    }
    row.disabled = true;
    try { if (s.done) await s.done(item); else { await rpc('select_session', { session_id: item.id }); await sync(); app.go(); } host.close(); }
    catch (err) { toast(errorText(err), 'error'); row.disabled = false; }
  }
  function rowOf(item, index) {
    const id = String(item.id), on = s.multi ? s.picked.has(id) : id === String(getState().current_session?.id), name = nameOf(item);
    const row = add(el('button', `catalog-row${on ? ' selected' : ''}${index === s.at ? ' cursor' : ''}`), add(el('span', 'avatar'), isGroup(item) ? icon('people', 16) : el('span', '', name.slice(0, 1)), app.sites.mark(item.source)),
      add(el('span', 'catalog-copy'), add(el('span', 'catalog-title'), el('span', '', name), item.unread ? el('span', 'num unread', item.unread) : null), el('span', 'catalog-preview', previewOf(item))),
      s.multi ? add(el('span', 'tick'), icon('check', 12)) : el('time', '', when(item.updated || item.timestamp, true)));
    row.type = 'button'; row.tabIndex = -1; row.dataset.sessionId = id; if (s.multi) row.setAttribute('aria-pressed', String(on));
    row.addEventListener('click', () => choose(item, row)); return row;
  }
  function paint() {
    if (!host.open) return;
    const list = $('.catalog-list', host), items = rows(), top = list.scrollTop, many = items.length > 80;
    const from = many ? Math.max(0, Math.floor(top / ROW) - 6) : 0, to = many ? Math.min(items.length, from + 40) : items.length;
    const gap = n => { const space = el('div'); space.style.height = `${n * ROW}px`; return space; };
    const kinds = [['all', '全部'], ['wechat_db', '微信'], ...app.sites.connected().map(site => [site.id, site.name]), ...(getState().config.source === 'weflow' ? [['weflow', 'WeFlow']] : []), ['import', '导入的'], ['collected', '读过的']];
    $('.sources', host).replaceChildren(...(s.multi ? [] : [tabs(kinds, s.filter, id => { s.filter = id; s.serial++; s.busy = false; fetchPage(true); }, '来源')]));
    const body = [];
    if (s.error) body.push(alertBar(s.error, button('重试', null, () => fetchPage(true), { cls: 'btn-sm' })));
    else if (s.detail && !s.busy) body.push(alertBar(s.detail, app.sites.is(s.filter) ? button('打开', null, () => { host.close(); return app.sites.open(s.filter); }, { cls: 'btn-sm' }) : button('去设置', null, () => { host.close(); app.settings.open('settings'); }, { cls: 'btn-sm' })));
    if (from) body.push(gap(from));
    items.slice(from, to).forEach((item, i) => body.push(rowOf(item, from + i)));
    if (to < items.length) body.push(gap(items.length - to));
    if (!items.length) body.push(s.busy ? add(el('div', 'ghost-lines'), ...[1, 2, 3, 4].map(() => { const n = el('div', 'skeleton'); n.style.margin = '14px 12px'; return n; })) : empty(s.query ? '没有这个名字' : s.multi ? '还没有能实时收消息的会话' : '还没有会话', null));
    list.replaceChildren(...body); list.scrollTop = top;
    const foot = $('.catalog-foot', host), number = s.multi ? `已选 ${s.picked.size}` : s.total === null ? (s.items.length ? `${s.items.length}` : '') : `${s.total}`;
    foot.replaceChildren(...(s.multi
      ? [el('span', 'count', number), button('先不', null, () => host.close(), { cls: 'btn-ghost' }), button('用这些', null, async () => { await s.done?.([...s.picked.values()]); host.close(); }, { cls: 'btn-primary' })]
      : [iconText('粘贴对话', 'paste', () => { host.close(); paste(); }), iconText('导入文件', 'upload', () => bring('files')), iconText('导入文件夹', 'folder', () => bring('folder')), el('span', 'count', importing || number)]));
    for (const b of foot.querySelectorAll('.import')) b.disabled = Boolean(importing) || !available();
  }
  const iconText = (label, name, run) => button(label, name, run, { cls: `btn-sm btn-ghost${name === 'paste' ? '' : ' import'}` });
  async function bring(mode) {
    importing = '正在导入'; paint();
    try {
      const result = await rpc('import_chat_records', { mode });
      if (result.cancelled) return;
      if (result.success === false) throw new Error(result.message || '没有导入成功');
      toast(`已导入 ${result.sessions ?? result.session_count ?? 0} 个会话 · ${result.messages ?? result.message_count ?? 0} 条`);
      await sync(); importing = ''; if (host.open) await fetchPage(true);
    } finally { importing = ''; paint(); }
  }
  function paste() {
    const title = el('input', 'ctl'), text = el('textarea', 'ctl'); title.id = 'manual-title'; text.id = 'manual-text'; text.rows = 9;
    title.value = getState().current_session?.title || ''; text.placeholder = '对方：明天的方案可以再聊聊吗？\n我：可以，你想重点看哪一部分？';
    const go = button('放进工作台', null, async () => {
      if (!title.value.trim() || !text.value.trim()) throw new Error('名字和对话都要填');
      await rpc('manual_context', { title: title.value.trim(), text: text.value.trim() }); box.close(); await sync(); app.go();
    }, { cls: 'btn-primary' });
    const box = dialog('粘贴对话', { foot: go });
    const field = (name, control) => { const label = el('label', '', name); label.htmlFor = control.id; return add(el('div', 'fld'), label, control); };
    add(box.body, field('对方', title), field('对话', text)); (title.value ? text : title).focus();
  }
  host.addEventListener('keydown', event => {
    const items = rows(); if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key) || !items.length || event.isComposing) return;
    if (event.key === 'Enter') { if (event.target.closest('button:not(.catalog-row)')) return; event.preventDefault(); const row = $(`.catalog-row[data-session-id="${CSS.escape(String(items[s.at]?.id))}"]`, host); if (row) choose(items[s.at], row); return; }
    event.preventDefault(); s.at = Math.max(0, Math.min(items.length - 1, s.at + (event.key === 'ArrowDown' ? 1 : -1)));
    const list = $('.catalog-list', host); if (items.length > 80) list.scrollTop = Math.max(0, s.at * ROW - list.clientHeight / 2);
    paint(); $('.catalog-row.cursor', host)?.scrollIntoView({ block: 'nearest' });
  });
  host.addEventListener('click', event => { if (event.target === host) host.close(); });
  host.addEventListener('close', () => { s.serial++; s.busy = false; clearTimeout(timer); });
  function onState(state) {
    if (importing) { const p = state.catalog?.progress; if (p) { importing = `${Number(p.sessions || 0)} 个会话 · ${Number(p.messages || 0)} 条`; const n = $('.catalog-foot .count', host); if (n) n.textContent = importing; } }
    if (host.open && merge(state.catalog?.preview_updates)) paint();
    const key = JSON.stringify((state.social || []).map(site => [site.id, site.state, site.unread])), moved = social !== null && key !== social; social = key;
    if (moved && host.open && !s.busy && !s.query && (s.filter === 'all' || app.sites.is(s.filter)) && $('.catalog-list', host).scrollTop < ROW && s.items.length <= 24) fetchPage(true);
  }
  return { open, onState, isGroup };
};
