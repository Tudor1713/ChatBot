'use strict';

/* 右侧抽屉：模型、自动回复、记忆、人物、外观；还有第一次打开时的那张卡。 */
window.CB.settings = app => {
  const { $, el, add, icon, button, iconButton, toast, tabs, toggle, line, tip, select, group, fold, dialog, ask, errorText } = window.CB;
  const { rpc, sync, setState, getState, available, demo } = app;
  const TABS = [['settings', '模型'], ['sites', '平台'], ['auto-reply', '自动回复'], ['memory', '记忆'], ['personas', '人物'], ['appearance', '外观']];
  const drawer = $('#drawer'), scrim = $('#drawer-scrim');
  let tab = null, lastKey = null, timer = null, back = null, revision = 0;

  function open(next = 'settings') {
    app.sites.close(); clearTimeout(timer); if (!tab) back = document.activeElement;
    tab = next; lastKey = null; drawer.hidden = scrim.hidden = false; drawer.setAttribute('aria-hidden', 'false'); drawer.offsetWidth;
    drawer.classList.add('open'); scrim.classList.add('open'); render(true);
    $('.drawer-head .tab[aria-selected="true"]', drawer)?.focus({ preventScroll: true });
  }
  function close() {
    if (!tab) return; tab = null; lastKey = null; drawer.classList.remove('open'); scrim.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true');
    timer = setTimeout(() => { drawer.hidden = scrim.hidden = true; drawer.replaceChildren(); }, 260);
    (back?.isConnected ? back : $('#settings-button'))?.focus({ preventScroll: true }); back = null;
  }
  /* 只在这一页用到的数据变了才重画，正在填的表单不会被别的状态冲掉 */
  function keyOf() {
    const s = getState();
    if (tab === 'settings') return [s.config, s.capabilities, s.model_profile, s.auto_analyze_selected, s.updates?.status, s.version, available()];
    if (tab === 'auto-reply') return [s.auto_reply, s.current_session?.id, s.current_session?.active, s.status.capture, available()];
    if (tab === 'sites') return [s.social, s.config.social_read, available()];
    if (tab === 'memory') return [revision, s.my_style, s.memory_auto];
    if (tab === 'personas') return [s.personas?.max];
    return [s.appearance];
  }
  function render(force = false) {
    if (!tab) return;
    const key = JSON.stringify([tab, keyOf()]); if (!force && key === lastKey) return;
    const same = lastKey && JSON.parse(lastKey)[0] === tab, top = same ? $('.drawer-body', drawer)?.scrollTop || 0 : 0, folds = same ? [...drawer.querySelectorAll('details[data-fold][open]')].map(d => d.dataset.fold) : [];
    const typing = same && drawer.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]),textarea,[contenteditable]');
    if (typing && !force) return;
    lastKey = key;
    const body = el('div', 'drawer-body'), page = { settings, sites: app.sites.render, 'auto-reply': app.auto.render, memory: app.people.memoryTab, personas: app.people.personaTab, appearance }[tab](), focus = drawer.contains(document.activeElement) && document.activeElement.dataset.tab;
    add(body, page.body || page);
    drawer.replaceChildren(...[add(el('div', 'drawer-head'), tabs(TABS, tab, id => { tab = id; render(true); $(`.drawer-head [data-tab="${id}"]`, drawer)?.focus({ preventScroll: true }); }, '设置'), iconButton('关闭 Esc', 'x', close)), body, page.foot].filter(Boolean));
    for (const d of drawer.querySelectorAll('details[data-fold]')) if (folds.includes(d.dataset.fold)) d.open = true;
    body.scrollTop = top; if (focus) $(`.drawer-head [data-tab="${focus}"]`, drawer)?.focus({ preventScroll: true });
  }

  // ---- 表单 -----------------------------------------------------------------
  function field(label, name, value, { type = 'text', placeholder = '', hint = '', rows = 0, mono = false, optional = false } = {}) {
    if (window.CB.models.handles(name)) return window.CB.models.field(label, name, value, optional);
    const title = add(el('label', '', label), hint ? tip(hint) : null), input = el(rows ? 'textarea' : 'input', `ctl${mono ? ' mono' : ''}`); title.htmlFor = name;
    if (rows) input.rows = rows; else input.type = type;
    input.value = value ?? ''; input.placeholder = placeholder; input.name = input.id = name; input.autocomplete = type === 'password' ? 'new-password' : 'off'; input.spellcheck = false;
    if (type !== 'password') return add(el('div', 'fld'), title, input);
    const eye = iconButton('显示', 'eye', () => { const hide = input.type === 'text'; input.type = hide ? 'password' : 'text'; eye.title = hide ? '显示' : '隐藏'; eye.setAttribute('aria-label', eye.title); eye.replaceChildren(icon(hide ? 'eye' : 'eyeoff')); });
    return add(el('div', 'fld'), title, add(el('div', 'with-end inside'), input, eye));
  }
  const pick = (label, name, value, options, extra) => line(label, select(options, value, null, { name, label, cls: 'short' }), extra);
  const flip = (label, name, on, hint) => line(label, toggle(on, null, label, { name }), { hint });
  function number(label, name, value, min, max, step, unit, hint) {
    const input = el('input', 'ctl'); Object.assign(input, { type: 'number', name, id: name, min, max, step, value: value ?? '' }); input.setAttribute('aria-label', label);
    return line(label, add(el('span', 'count-in'), input, el('span', '', unit)), { hint });
  }
  const saved = has => has ? '已保存' : '';
  function connection() {
    const c = getState().config;
    return [field('API Key', 'api_key', '', { type: 'password', mono: true, placeholder: saved(c.has_api_key) }), field('地址', 'base_url', c.base_url, { mono: true, placeholder: 'https://' }), field('模型', 'model_name', c.model_name)];
  }
  function read(form) {
    const out = {}; for (const [key, value] of new FormData(form).entries()) out[key] = String(value).trim();
    for (const s of form.querySelectorAll('.switch[data-name]')) out[s.dataset.name] = s.getAttribute('aria-checked') === 'true';
    for (const k of ['context_limit', 'debounce_ms', 'auto_analyze_wait', 'auto_analyze_count']) if (k in out) out[k] = Number(out[k]);
    return out;
  }
  function check(config) {
    if (!config.api_key && !getState().config.has_api_key) throw new Error('API Key 还没填');
    if (!config.base_url) throw new Error('地址还没填');
    let url; try { url = new URL(config.base_url); } catch { throw new Error('地址要以 http:// 或 https:// 开头'); }
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('地址要以 http:// 或 https:// 开头');
    if (!config.model_name) throw new Error('模型还没选');
    if ('context_limit' in config && (!Number.isInteger(config.context_limit) || config.context_limit < 3 || config.context_limit > 200)) throw new Error('显示条数在 3–200 之间');
    if ('debounce_ms' in config && (!Number.isFinite(config.debounce_ms) || config.debounce_ms < 400 || config.debounce_ms > 10000)) throw new Error('合并等待在 400–10000 毫秒之间');
  }
  function actions(form, said, label, done) {
    const say = (text, kind = '') => { said.className = `said ${kind}`; said.textContent = text; };
    const run = work => async () => { say(''); try { const config = read(form); check(config); await work(config); } catch (err) { say(errorText(err), 'err'); } };
    const test = button('测试连接', 'signal', run(async config => { const r = await rpc('test_connection', { config }); say(r.message || (r.success ? '连上了' : '没连上'), r.success === false ? 'err' : 'ok'); }), { cls: 'btn-ghost', disabled: !available() });
    const save = button(label, null, run(async config => { await rpc('save_config', { config }); for (const input of form.querySelectorAll('input[name$="api_key"], input[name="weflow_token"]')) input.value = ''; await sync(); done(); }), { cls: 'btn-primary', disabled: !available() });
    form.addEventListener('submit', e => { e.preventDefault(); save.click(); }); return [test, save];
  }
  function settings() {
    const state = getState(), c = state.config, form = el('form'), said = el('p', 'said'); form.id = 'config-form'; form.autocomplete = 'off'; said.setAttribute('role', 'status');
    const p = state.model_profile, spec = p ? el('p', 'stamp', [`${(p.context_tokens / 10000).toLocaleString()} 万上下文`, `思考 ${p.effort}`, `输出 ${p.max_output_tokens.toLocaleString()}`].join(' · ')) : null;
    form.append(group('模型', [connection(), spec]));

    const chosen = state.auto_analyze_selected || [];
    form.append(group('自动分析', [flip('新消息来了就分析', 'auto_analyze', c.auto_analyze),
      pick('哪些会话', 'auto_analyze_scope', c.auto_analyze_scope || 'all', [['all', '全部'], ['selected', '我选的']]),
      (c.auto_analyze_scope || 'all') === 'selected' ? el('p', 'said', chosen.length ? chosen.map(s => s.title).join('、') : '还没选。在会话的「目的与记忆」里打开') : null,
      pick('先等我回', 'auto_analyze_wait', c.auto_analyze_wait ?? 0, [[0, '不等'], [30, '30 秒'], [60, '1 分钟'], [120, '2 分钟'], [300, '5 分钟'], [600, '10 分钟'], [1800, '30 分钟']], { hint: '等这么久我还没回才分析，我回了就取消。' }),
      pick('连发几条就不等了', 'auto_analyze_count', c.auto_analyze_count ?? 0, [[0, '一直等'], [2, '2 条'], [3, '3 条'], [5, '5 条'], [10, '10 条']])]));

    const update = button(state.updates?.status === 'available' ? `更新到 ${state.updates.version}` : `${state.version || ''}`, 'refresh', showUpdates, { cls: 'btn-sm btn-ghost', disabled: !available(), title: '检查更新' }); update.id = 'check-updates';
    form.append(group('常用', [flip('认表情', 'stickers_auto', c.stickers_auto !== false, '收到表情时让模型看一眼，换成一句话；同一个表情只看一次。'), flip('窗口置顶', 'always_on_top', c.always_on_top), flip('自动检查更新', 'updates_auto', c.updates_auto !== false), line('版本', update)]));

    const cap = state.capabilities || {}, source = c.source === 'auto' ? 'ocr' : c.source;
    const origins = [...(cap.native_database === false ? [] : [['wechat_db', '微信数据库']]), ...(cap.native_capture === false ? [] : [['ocr', '微信窗口识别']]), ['archive', '导入的记录'], ['weflow', 'WeFlow']];
    const more = el('section', 'group');
    add(more, fold('读取微信', 'source', [pick('来源', 'source', source, origins, { hint: '微信数据库：微信登录着就行，窗口最小化也能读到新消息。' }), number('显示条数', 'context_limit', c.context_limit, 3, 200, 1, '条', '左页实时显示这么多条，分析时读最近 7 天。'), number('合并等待', 'debounce_ms', c.debounce_ms, 400, 10000, 100, 'ms', '对方连着发时，停了这么久才算说完。'),
        field('WeFlow 地址', 'weflow_url', c.weflow_url, { mono: true }), field('WeFlow 令牌', 'weflow_token', '', { type: 'password', mono: true, placeholder: saved(c.weflow_has_token) }),
        add(el('div', 'row-actions'), button('检查来源', 'refresh', async () => { const r = await rpc('refresh_sources'), found = Array.isArray(r) ? r : r?.sources; toast(found?.length ? found.map(s => typeof s === 'string' ? s : s.title || s.name || s.source).join('；') : r?.message || '没找到可读的来源'); }, { cls: 'btn-sm', disabled: !available() }))]),
      fold('我和对方', 'tone', [field('默认关系', 'relationship', c.relationship, { placeholder: '朋友' }), field('表达风格', 'style', c.style, { placeholder: '自然简洁' }), field('群聊里回谁', 'reply_to', c.reply_to || ''), field('我的兴趣', 'my_interests', c.my_interests || '', { rows: 2, placeholder: '摄影、徒步、电影' })]),
      fold('写回复的模型', 'reply', [field('模型', 'reply_model', c.reply_model, { optional: true }), field('地址', 'reply_base_url', c.reply_base_url, { mono: true, placeholder: c.base_url || '' }), field('API Key', 'reply_api_key', '', { type: 'password', mono: true, placeholder: saved(c.has_reply_api_key) })], { end: c.reply_model || '' }),
      fold('图片和语音', 'media', [flip('联网识别', 'media_allow_cloud', c.media_allow_cloud, '打开后，点了识别的图片和语音会发给下面的模型。'),
        ...[['vision', '看图'], ['stt', '听语音']].flatMap(([k, name]) => [field(`${name}模型`, `${k}_model`, c[`${k}_model`], { optional: true, mono: true }), field(`${name}地址`, `${k}_base_url`, c[`${k}_base_url`], { mono: true, placeholder: c.base_url || '' }), field(`${name} API Key`, `${k}_api_key`, '', { type: 'password', mono: true, placeholder: saved(c[`has_${k}_api_key`]) })]),
        pick('语音转写', 'stt_backend', c.stt_backend, [['auto', '自动'], ['cloud', '联网'], ['local', '本机模型']]), pick('转写接口', 'stt_protocol', c.stt_protocol || 'auto', [['auto', '自动'], ['multipart', 'OpenAI'], ['json', 'OpenRouter']]), field('本机语音模型目录', 'stt_local_model', c.stt_local_model, { mono: true })]),
      fold('本机数据', 'data', [flip('保留会话历史', 'save_history', c.save_history, '关着的话，退出后聊天和分析都不留。'), add(el('div', 'row-actions'), button('打开文件夹', 'folder', () => rpc('open_data_folder'), { cls: 'btn-sm', disabled: !available() }), button('清空会话历史', 'trash', clearHistory, { cls: 'btn-sm btn-danger', disabled: !available() }))]));
    form.append(more);
    const [test, save] = actions(form, said, '保存', () => { toast('已保存'); render(true); });
    return { body: form, foot: add(el('div', 'drawer-foot'), said, el('span', 'grow'), test, save) };
  }
  function clearHistory() {
    const n = getState().sessions.length;
    ask(`清空 ${n} 个会话的历史`, [['清掉', '聊天上下文和分析'], ['留着', '模型设置、记忆']], `清空 ${n} 个会话`, async () => { await rpc('clear_history'); await sync(); toast('已清空'); }, { danger: true, no: '保留' });
  }
  async function showUpdates() {
    const box = dialog('版本', {}), now = getState().version || '', rows = el('dl', 'plain'); add(rows, el('dt', '', '现在'), el('dd', 'num', now)); add(box.body, rows, add(el('div', 'ghost-lines'), el('div', 'skeleton')));
    try {
      const r = await rpc('check_updates'); if (!box.dialog.open || !box.body.isConnected) return;
      if (r.version && r.version !== now) add(rows, el('dt', '', '最新'), el('dd', 'num', r.version));
      box.body.replaceChildren(rows, el('p', 'said', r.message || '没查到，再试一次')); box.body.lastChild.style.marginTop = '12px';
      if (r.notes) box.body.append(el('pre', 'notes', r.notes));
      if (r.url) box.dialog.append(add(el('div', 'dlg-foot'), button('前往 GitHub 下载', 'out', () => rpc('open_update_release'), { cls: 'btn-primary' })));
    } catch (err) { if (box.body.isConnected) box.body.replaceChildren(rows, el('p', 'said err', errorText(err))); }
  }

  // ---- 外观 -----------------------------------------------------------------
  async function look(changes) {
    const a = getState().appearance || {}, r = await rpc('set_appearance', { font_scale: a.font_scale || 1, theme: a.theme || 'paper', ...changes });
    if (r.appearance) setState({ appearance: r.appearance }); else await sync();
  }
  function appearance() {
    const a = getState().appearance || {}, root = el('div'), themes = el('div', 'themes'), size = el('div', 'seg');
    for (const [id, name] of [['paper', '日纸'], ['aurora', '素笺'], ['night', '夜纸']]) { const b = add(el('button', `theme ${id}`), el('i'), el('span', '', name)); b.type = 'button'; b.setAttribute('aria-pressed', String((a.theme || 'paper') === id)); b.addEventListener('click', () => look({ theme: id }).catch(err => toast(errorText(err), 'error'))); themes.append(b); }
    for (const [k, name] of [[.9, '小'], [1, '标准'], [1.1, '大'], [1.2, '更大'], [1.3, '特大']]) { const b = el('button', '', name); b.type = 'button'; b.setAttribute('aria-pressed', String(Math.abs((a.font_scale || 1) - k) < .01)); b.addEventListener('click', () => look({ font_scale: k }).catch(err => toast(errorText(err), 'error'))); size.append(b); }
    const image = async method => { const r = await rpc(method); if (r.appearance) setState({ appearance: r.appearance }); else await sync(); };
    const back = [add(el('div', 'row-actions'), button(a.background_url ? '换一张' : '选图片', 'image', () => image('choose_background'), { cls: 'btn-sm', disabled: !available() }), a.background_url ? button('去掉', 'x', () => image('clear_background'), { cls: 'btn-sm btn-ghost', disabled: !available() }) : null)];
    if (a.background_url) { const dim = el('input'); Object.assign(dim, { type: 'range', id: 'background-dim', min: .3, max: .9, step: .1, value: a.background_dim ?? .7 }); dim.setAttribute('aria-label', '压淡'); dim.addEventListener('change', () => look({ background_dim: Number(dim.value) }).catch(err => toast(errorText(err), 'error'))); back.push(line('压淡', dim)); }
    return add(root, group('纸色', themes), group('字号', size), group('背景图', back),
      group('动效', [line('界面动效', toggle(a.motion !== false, v => look({ motion: v }), '界面动效')), line('打开时放开场', add(el('span', 'line'), iconButton('重播开场', 'play', () => { close(); app.playOpening(); }), toggle(a.intro_enabled !== false, v => look({ intro_enabled: v }), '打开时放开场')))]));
  }

  // ---- 第一次打开 -------------------------------------------------------------
  function onboarding() {
    const form = el('form', 'first-card'), mark = el('img', 'mark'), said = el('p', 'said'); form.id = 'onboarding-form'; form.autocomplete = 'off'; mark.src = 'mark.svg'; mark.alt = ''; said.setAttribute('role', 'status');
    add(form, add(el('div', 'brandline'), mark, el('h2', '', '接上你的模型')), connection(), said, add(el('div', 'row-actions'), actions(form, said, '开始', () => app.go())));
    return add(el('section', 'first-run'), form);
  }
  scrim.addEventListener('click', close);
  drawer.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || document.querySelector('dialog[open]')) return;
    const stops = [...drawer.querySelectorAll('button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),summary,[contenteditable],[tabindex="0"]')].filter(n => n.getClientRects().length), first = stops[0], last = stops.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  });
  return { open, close, render, onboarding, touch: () => { revision++; }, get tab() { return tab; } };
};
