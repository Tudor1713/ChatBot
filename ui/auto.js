'use strict';

/* 自动回复：会话名旁边的开关、抽屉里的名单和规则。发送前的确认只问一次，摆清楚会怎么发。 */
window.CB.auto = app => {
  const { $, el, add, icon, button, iconButton, toast, line, tip, select, toggle, group, fold, empty, dialog, ask, when, errorText } = window.CB;
  const { rpc, sync, getState, available, demo } = app;
  let catchId = '';

  const now = () => getState().auto_reply || {};
  const running = a => a.enabled && !a.paused && a.status !== 'emergency';
  const waitingFor = a => { const names = [...new Set((a.allowlist || []).map(item => app.sites.join('等', item.source)))]; return names.length === 1 ? names[0] : '等平台连上'; };
  const label = a => a.status === 'emergency' ? ['已停止', 'err'] : a.status === 'error' ? ['出错了', 'err'] : a.status === 'blocked' ? [a.waiting_for_target ? '等名单里的会话' : waitingFor(a), 'stale']
    : a.enabled && a.paused ? ['已暂停', 'stale'] : a.enabled ? ['在回', 'live'] : ['没开', ''];
  const REASONS = { not_mentioned: '没有 @我', unverified_session: '会话没核对上', session_not_visible: '微信没显示这个会话', cooldown: '隔得太近', hourly_limit: '这小时到上限', daily_limit: '今天到上限', no_reply_needed: '不用回', duplicate: '重复消息', unsupported_message: '这类消息不回', send_failed: '没确认发出', signature_appended: '回复已备好', demo_only: '演示数据' };
  const reasonOf = item => REASONS[item.reason] || String(item.reason || '').slice(0, 160);
  const CATCH = { judging: '在判断', sending: '在发', sent: '已补回一条', skipped: '看过，没发', failed: '没补成' };

  function pill(host) {
    const a = now(), show = (getState().capabilities?.send !== false || a.allowlist?.some(item => app.sites.is(item.source))) && (a.enabled || a.status === 'emergency'); host.hidden = !show; if (!show) return;
    const [text, dot] = label(a), n = a.allowlist?.length || 0;
    host.className = 'pill'; host.replaceChildren(el('i', `dot ${dot}`), el('span', 'label', '自动回复'), el('span', 'num', running(a) && a.status !== 'blocked' ? n : text)); host.title = `自动回复 · ${text}`; host.setAttribute('aria-label', host.title);
  }
  /* 名单里去掉一个人不会让其他人停下 */
  async function remove(id) {
    const a = now(), was = running(a), next = (a.allowlist || []).filter(entry => entry.session_id !== id);
    await rpc('configure_auto_reply', { allowlist: next, ...policy() });
    if (was && next.length) await rpc('start_auto_reply', { acknowledge_send: true, remember: a.resume !== false });
    await sync();
  }
  function switcher(session) {
    const state = getState();
    const social = app.sites.is(session?.source);
    if (!session || (!social && state.capabilities?.send === false) || (!social && !['wechat_db', 'weflow', 'ocr'].includes(session.source)) || (session.source === 'ocr' && !session.active)) return null;
    const a = now(), listed = (a.allowlist || []).some(entry => entry.session_id === session.id), on = listed && running(a);
    const b = add(el('button', 'auto-switch'), el('span', '', '自动回复'), el('span', 'knob')); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(on)); b.disabled = !available();
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { if (on) { await remove(session.id); toast(`不再替你回「${session.title}」`); } else await confirmOne(session, listed); }
      catch (err) { toast(errorText(err), 'error'); } finally { b.disabled = !available(); }
    });
    return b;
  }
  function terms(a, group) {
    return [['会话', group === null ? `${a.allowlist?.length || 0} 个` : group ? '群聊' : '好友'], ['群聊', a.group_mode === 'all' ? '所有新消息' : '只回 @我'], ['上限', `每小时 ${a.hourly_limit || 8} · 每天 ${a.daily_limit || 40}`], ...(a.wait_me_seconds ? [['先等我', `${a.wait_me_seconds} 秒`]] : [])].filter(([name]) => group !== false || name !== '群聊');
  }
  function resumeLine(a) { const t = toggle(a.resume !== false, null, '重启后接着回'); return { node: line('重启后接着回', t), get on() { return t.getAttribute('aria-checked') === 'true'; } }; }
  async function confirmOne(session, listed) {
    const a = now(); let allowlist = a.allowlist || [];
    const grouped = Boolean(session.is_group || session.type === 'group' || String(session.id).endsWith('@chatroom')); let group = grouped;
    if (!listed) {
      const known = session.source !== 'ocr' || Boolean(session.type);
      const typed = await askTypes([{ session_id: String(session.id), title: session.title, is_group: grouped, source: session.source, auto_reply_type_known: known, type: session.type || (known ? (grouped ? 'group' : 'private') : undefined) }]);
      if (!typed) return; group = typed[0].is_group; allowlist = [...allowlist.filter(item => item.source === session.source || app.sites.is(item.source) || app.sites.is(session.source)), ...typed];
    }
    const resume = resumeLine(a);
    ask(`替你回「${session.title}」`, terms(a, group), '开始自动回复', async () => {
      await rpc('configure_auto_reply', { allowlist, ...policy() });
      await rpc('start_auto_reply', { acknowledge_send: true, remember: resume.on }); await sync(); toast(demo ? '演示数据，不会真的发' : '开始自动回复');
    }, { extra: resume.node });
  }
  function confirmAll() {
    const a = now(), resume = resumeLine(a), form = $('.auto-rules');
    if (form && !form.reportValidity()) return;
    ask('开始自动回复', terms(a, null), '开始自动回复', async () => {
      await rpc('configure_auto_reply', { allowlist: now().allowlist || [], ...policy(form) });
      await rpc('start_auto_reply', { acknowledge_send: true, remember: resume.on }); await sync(); toast(demo ? '演示数据，不会真的发' : '开始自动回复');
    }, { extra: resume.node });
  }
  /* 屏幕识别分不清好友和群聊，要问一句 */
  function askTypes(chosen) {
    const entries = chosen.map(item => ({ ...item })), unknown = entries.filter(item => !item.auto_reply_type_known && !item.type);
    const done = () => entries.map(item => ({ session_id: item.session_id, title: item.title, is_group: item.type === 'group', type: item.type || (item.is_group ? 'group' : 'private') }));
    if (!unknown.length) return Promise.resolve(done());
    return new Promise(resolve => {
      let answer = null;
      const next = button('下一步', null, () => { answer = done(); box.close(); }, { cls: 'btn-primary', disabled: true });
      const box = dialog('好友还是群聊', { foot: next, onClose: () => resolve(answer) });
      for (const item of unknown) box.body.append(line(item.title, select([['', '选一个'], ['private', '好友'], ['group', '群聊']], '', value => { item.type = value || undefined; next.disabled = unknown.some(entry => !entry.type); }, { cls: 'short', label: item.title })));
    });
  }
  function stop() {
    ask('停掉自动回复', [], '马上停', async () => { await rpc('stop_auto_reply', { emergency: true }); await sync(); toast('自动回复已停'); }, { danger: true, no: '继续回' });
  }
  function catchUp(session) {
    const group = Boolean(session.is_group || session.type === 'group'), me = el('input', 'ctl short'); me.maxLength = 80; me.autocomplete = 'off'; me.setAttribute('aria-label', '我在群里的名字');
    ask(`给「${session.title || '这个会话'}」补回一条`, [['看', '最新一轮没回的消息'], ['发', '最多一条，不用回就不发']], '补回一条', async () => {
      const result = await rpc('catch_up_auto_reply', { session_id: session.session_id, acknowledge_send: true, ...(group ? { own_display_name: me.value.trim() } : {}) });
      if (result?.started !== true) throw new Error(result?.message || '没有开始'); await sync();
    }, { extra: group ? line('我在群里的名字', me) : null });
  }

  // ---- 抽屉 -----------------------------------------------------------------
  function number(name, value, min, max, unit) {
    const input = el('input', 'ctl'); input.type = 'number'; input.name = name; input.setAttribute('aria-label', label); input.min = min; input.max = max; input.step = 1; input.value = Number.isFinite(Number(value)) ? Number(value) : min;
    return add(el('span', 'count-in'), input, el('span', '', unit));
  }
  function policy(form = $('.auto-rules')) {
    const a = now(), read = (name, fallback, least = 1) => { const raw = form?.elements?.namedItem(name)?.value, n = Number(raw); return raw !== undefined && raw !== '' && Number.isFinite(n) && n >= least ? Math.round(n) : fallback; };
    const mode = form?.elements?.namedItem('group_mode')?.value || a.group_mode;
    return { group_mode: mode === 'all' ? 'all' : 'mention_only', debounce_seconds: read('debounce_seconds', a.debounce_seconds || 4), cooldown_seconds: read('cooldown_seconds', a.cooldown_seconds ?? 45), hourly_limit: read('hourly_limit', a.hourly_limit || 8), daily_limit: read('daily_limit', a.daily_limit || 40), wait_me_seconds: Math.min(180, read('wait_me_seconds', a.wait_me_seconds || 0, 0)) };
  }
  function render() {
    const a = now(), [text, dot] = label(a), list = a.allowlist || [], root = el('div');
    const act = a.enabled ? [a.paused ? button('继续', 'play', confirmAll, { cls: 'btn-sm btn-primary', disabled: !available() }) : button('暂停', 'pause', async () => { await rpc('pause_auto_reply', {}); await sync(); }, { cls: 'btn-sm', disabled: !available() }), button('停止', 'stop', stop, { cls: 'btn-sm btn-danger', disabled: !available() })]
      : [button('开始', 'play', confirmAll, { cls: 'btn-sm btn-primary', disabled: !available() || !list.length })];
    root.append(add(el('section', 'group'), add(el('div', 'line'), add(el('div', 'lead'), el('i', `dot ${dot}`), el('span', '', text), a.enabled || a.sent_day ? el('span', 'said', `这小时 ${Number(a.sent_hour || 0)} / ${Number(a.hourly_limit || 0)} · 今天 ${Number(a.sent_day || 0)} / ${Number(a.daily_limit || 0)}`) : null), act)));
    if (a.enabled && a.detail && a.status !== 'running') root.firstChild.append(el('p', 'said', a.detail));

    const people = el('div');
    for (const item of list) people.append(add(el('div', 'person'), add(el('span', 'avatar small'), item.is_group ? icon('people', 14) : el('span', '', (item.title || '·').slice(0, 1)), app.sites.mark(item.source)), add(el('span', 'copy'), el('b', '', item.title || item.session_id), item.is_group ? el('span', '', a.group_mode === 'all' ? '群聊' : '群聊 · 只回 @我') : null), iconButton('移出名单', 'x', () => remove(item.session_id))));
    const more = () => app.catalog.open(async picked => { const typed = await askTypes(picked); if (!typed) return; await rpc('configure_auto_reply', { allowlist: typed, ...policy() }); await sync(); }, { multi: true, selected: list });
    if (!list.length) people.append(empty('名单是空的', button('加会话', 'plus', more, { cls: 'btn-sm', disabled: !available() }), null));
    root.append(group('回复名单', people, { count: list.length || null, end: list.length ? iconButton('加会话', 'plus', more, { disabled: !available() }) : null }));

    const form = el('form', 'auto-rules'); form.addEventListener('submit', e => e.preventDefault());
    const save = button('保存规则', null, async () => {
      if (!form.reportValidity()) return; const was = running(now());
      await rpc('configure_auto_reply', { allowlist: now().allowlist || [], ...policy(form) }); await sync();
      toast(was ? '规则已保存，自动回复停在这里' : '规则已保存', 'info', was ? { label: '接着回', run: confirmAll } : null);
    }, { cls: 'btn-sm', disabled: !available() });
    add(form, line('群聊', select([['mention_only', '只回 @我'], ['all', '所有新消息']], a.group_mode === 'all' ? 'all' : 'mention_only', null, { name: 'group_mode', cls: 'short', label: '群聊' })),
      line('先等我', number('wait_me_seconds', a.wait_me_seconds || 0, 0, 180, '秒'), { hint: '对方来消息后先等这么久，这期间我自己回了就不再替我回。0 是不等。' }),
      line('等对方说完', number('debounce_seconds', a.debounce_seconds, 2, 15, '秒')), line('同一会话间隔', number('cooldown_seconds', a.cooldown_seconds, 15, 3600, '秒')),
      line('每小时最多', number('hourly_limit', a.hourly_limit, 1, 30, '条')), line('每天最多', number('daily_limit', a.daily_limit, 1, 100, '条')), add(el('div', 'row-actions'), save));
    form.lastChild.style.cssText = 'justify-content:flex-end;padding-top:8px';
    root.append(group('规则', form));

    const visible = getState().current_session;
    if (list.length) {
      if (!list.some(item => item.session_id === catchId)) catchId = (list.find(item => item.session_id === visible?.id) || list[0]).session_id;
      const picked = list.find(item => item.session_id === catchId), here = picked.session_id === visible?.id && (picked.source === 'wechat_db' ? getState().status?.capture === 'live' : visible?.active);
      const c = a.catchup, state = c ? [CATCH[c.status], reasonOf(c)].filter(Boolean).join(' · ') : '';
      root.append(group('补回漏掉的', [add(el('div', 'line'), select(list.map(item => [item.session_id, item.title || item.session_id]), catchId, value => { catchId = value; app.settings.render(true); }, { label: '会话' }),
        button('补回一条', null, () => catchUp(picked), { disabled: !available() || !here || ['judging', 'sending'].includes(c?.status), title: here ? '' : '先打开这个会话' })), state ? el('p', 'said', state) : null]));
    }
    const recent = (a.recent || []).slice(-12).reverse();
    if (recent.length) {
      const events = el('div');
      for (const item of recent) { const kind = { sent: ['已发', 'sent'], simulated: ['演示', ''], skipped: ['没发', ''], failed: ['失败', 'failed'] }[item.status] || ['已处理', '']; events.append(add(el('div', 'event'), el('time', '', when(item.at, true)), el('span', '', item.title || '未知会话'), el('span', `res ${kind[1]}`, kind[0]), reasonOf(item) ? el('small', '', reasonOf(item)) : null)); }
      root.append(group('最近', events));
    }
    return root;
  }
  return { pill, switcher, render };
};
