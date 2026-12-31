'use strict';

/* 演示：?demo=1 时顶替桌面端。对话、分析、记忆都是编的，截图和测试用。 */
window.CB.demo = (() => {
  const ago = m => new Date(Date.now() - m * 60000).toISOString();
  const copy = value => structuredClone(value), sleep = ms => new Promise(r => setTimeout(r, ms));
  let app = null, s = null, talks = new Map(), memory, history, profiles = {}, style = null, chosen = ['caikangyong'];
  const first = 'demo-session-1';
  const people = [
    { id: 'tongjincheng', name: '童锦程', role: '直球真诚', group: 'persona', tagline: '把话说直，也给对方一个体面的理由。', scenes: ['恋爱', '暧昧', '朋友'], source: { url: 'https://github.com/hotcoffeeshake/tong-jincheng-skill' }, prompt: '先给结论，再举一个具体的例子。句子短，一句一顿。' },
    { id: 'caikangyong', name: '蔡康永', role: '温柔体面', group: 'persona', tagline: '态度要清楚，语气可以软。', scenes: ['婉拒', '客户', '长辈'], source: { url: 'https://github.com/Raymondhou0917/kangyongcai-skill' }, prompt: '先接住对方的处境，再说决定，再给一个做得到的替代。' },
    { id: 'hejiong', name: '何炅', role: '照顾所有人', group: 'persona', tagline: '先给台阶，让在场每个人都不难堪。', scenes: ['群聊', '圆场', '安慰'], source: { url: 'https://github.com/Asaceoo/gaoqiangshang-skills' }, prompt: '接住情绪，把台阶递过去，轻巧带过。' },
    { id: 'renqing', name: '人情世故', role: '方法', group: 'method', tagline: '不失礼，不吃亏，事情还能往前走。', scenes: ['领导', '长辈', '拒绝'], source: { url: 'https://github.com/IvyYang1999/renqing-shigu-skill' }, prompt: '接住，转向，给台阶，收口。' },
  ];
  const drafts = [
    { text: '好，那就加一个。我想用门店早高峰那段，今晚八点咱俩过一遍？', angle: '直接答应', reason: '两件事一次答完，时间也给了，对方只用点头。' },
    { text: '你说得对，开头是有点飘。我先换成具体场景，八点前发你，你看完我们再通个电话。', angle: '先改再聊' },
    { text: '可以呀，客户上次最在意的是哪一段来着？我就从那段写起。', angle: '反问一句' },
    { text: '场景我有两个备选，门店早高峰和售后回访。你更想要哪个？', angle: '给两个选' },
    { text: '今晚我得九点以后才空，十几分钟没问题，你那会儿方便吗？', angle: '改个时间' },
  ];
  const analysis = id => ({ session_id: id, read: { say: '方案没问题，开头还差一个具体场景。对方想今晚就定下来。', move: '先答应加场景，再给一个今晚的时间。' }, intent: '在问开头要不要换成更具体的场景，也在约今晚过一遍。', need: '明天提案前心里有底。', action: '接住建议，给出时间。', should_reply: true, risk: 1, answers: { literal_question: { noul: .91 }, tension_resolved: { noul: .93 } }, candidates: copy(drafts), best_index: 0,
    topics: { missed: [{ title: '客户上次的反馈', opener: '上次客户说的落地问题，后来有更具体的说法吗？', reason: '前天提过一句，没展开。', evidence_ids: ['demo-message-3'] }], their: [{ title: '讲得清楚的方案', opener: '你平时会留意哪些讲得特别清楚的方案？', reason: '一直在意表达具不具体。', evidence_ids: [] }], mine: [{ title: '用照片讲故事', opener: '我最近在练用照片讲故事，方案里放一组实拍怎么样？', evidence_ids: [] }] },
    context_window: { mode: 'week', message_count: 87, week_count: 87, complete: true, source: 'demo' }, latency_ms: 1840, updated_at: new Date().toISOString(), warning: '' });

  function start(host) {
    app = host; s = copy(app.getState()); const at = Date.now() / 1000;
    s.config = { ...s.config, has_api_key: true, base_url: 'https://demo.example.invalid/v1', model_name: 'deepseek-v4.1-flash', source: 'wechat_db' };
    const say = (id, side, text, m, extra = {}) => ({ id, side, sender: side === 'me' ? '我' : '林以宁', text, timestamp: ago(m), source: 'demo', ...extra });
    const messages = [say('demo-message-0', 'other', '明天提案的结构我重新看了一遍，整体方向没有问题。', 46), say('demo-message-1', 'me', '太好了。案例那部分我也补上了，晚点发你新版。', 44),
      say('demo-image', 'other', '[图片]', 19, { kind: 'image', media_url: 'demo-scene.svg' }), say('demo-message-2', 'other', '这张图可以放封面。', 19), say('demo-message-5', 'me', '好看，就它了。', 17),
      say('demo-voice', 'other', '[语音]', 5, { kind: 'voice', duration: 12 }), say('demo-message-3', 'other', '开头的用户洞察还是有点抽象，客户之前很在意落地。你觉得要不要放个更具体的场景？', 3), say('demo-sticker', 'other', '[表情：期待地搓手]', 3, { kind: 'emoji', emoji_md5: '0'.repeat(32), image_description: '期待地搓手' }), say('demo-message-4', 'other', '今晚能一起过一下就更好了，十几分钟应该就够。', 1)];
    s.current_session = { id: first, title: '林以宁', messages, source: 'wechat_db', active: true, type: 'private' };
    memory = { auto: true, self: [{ id: 'demo-self-1', text: '工作日晚上八点后才有空', source: 'manual', at }], sessions: { [first]: { title: '林以宁', items: [{ id: 'demo-mem-1', text: '负责客户沟通，喜欢先定方向再谈细节', source: 'manual', at }, { id: 'demo-mem-2', text: '下周三去客户公司做提案', source: 'auto', at }] } } };
    history = { [first]: [{ id: 'demo-h-1', at: at - 3600, reply_to: '整体方向没有问题。', candidates: ['太好了，那我把案例再补一补。', '收到，辛苦啦！'], auto: true, sent: { text: '收到，辛苦啦！', status: 'sent' } }, { id: 'demo-h-2', at: at - 90000, reply_to: '客户那边约到周三上午了。', candidates: ['好，我周二下班前把终稿给你。', '周三可以，几点？我早点到。', '收到，我把那天空出来。'], auto: false, sent: null }] };
    const rows = [['周思远', '第一场讲完了，反馈比想的好', 12], ['设计提案讨论组', '陈序：封面定第二版', 26], ['许知遥', '那家书店周末还开吗', 48], ['产品协作组', '[文件] 排期表', 95], ['陈序', '[图片]', 130], ['唐映宁', '谢谢你，帮大忙了', 210], ['周末徒步', '江岚：九点南门集合', 340], ['顾予安', '[语音] 18″', 1500], ['林悦', '好的，明天再确认一下', 1700], ['研发小队', '测试环境已经更新', 2900], ['程书', '书寄到了', 4400], ['许漫', '回头聊', 5800], ['摄影同行', '沈禾：这组光不错', 7300], ['沈禾', '[图片]', 8800], ['江岚', '路线我发群里了', 10000]];
    s.sessions = [{ id: first, title: '林以宁', count: messages.length, preview: messages.at(-1).text, updated: ago(1), source: 'wechat_db', auto_reply_eligible: true, auto_reply_type_known: true }, ...rows.map(([title, preview, m], i) => ({ id: `demo-more-${i}`, title, is_group: /组|队|同行|徒步/.test(title), preview, updated: ago(m), source: 'wechat_db', count: 3, auto_reply_eligible: i < 7, auto_reply_type_known: true }))];
    const site = (id, source, title, preview, m, unread = 0, extra = {}) => ({ id: `${source}:${id}`, title, preview, updated: ago(m), source, unread, count: 0, auto_reply_eligible: true, auto_reply_type_known: true, ...extra });
    s.sessions.splice(1, 0, site('demo-1', 'xhs', '山野小铺', '同款帐篷还有货吗', 6, 2), site('demo-2', 'douyin', '阿澈的厨房', '那条视频的配方能发我吗？', 9, 1), site('demo-3', 'xhs', '小满在路上', '收到啦，谢谢你', 70), site('demo-4', 'douyin', '露营搭子', '柚子：周六几点出发', 150, 0, { type: 'group', is_group: true })); s.sessions.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
    s.social = [{ id: 'xhs', name: '小红书', state: 'live', detail: '', unread: 2 }, { id: 'douyin', name: '抖音', state: 'live', detail: '', unread: 1 }, { id: 'x', name: 'X', state: 'off', detail: '', unread: 0 }];
    s.status = { capture: 'live', analysis: 'idle', detail: '', last_error: '', source: 'wechat_db' }; s.analysis = analysis(first); s.analysis_session = null; s.analysis_due_at = 0;
    s.appearance = { theme: 'paper', font_scale: 1, background_url: '', motion: true, intro_enabled: true, background_dim: .7 }; s.model_profile = { context_tokens: 1000000, max_output_tokens: 64000, effort: 'high' }; s.capabilities = { send: true, native_capture: true, native_database: true };
    s.auto_reply = { ...s.auto_reply, recent: [{ id: 'demo-auto-1', title: '周思远', at: ago(30), status: 'simulated', reason: 'demo_only' }] };
    talks = new Map([[first, copy(s.current_session)]]); counts();
  }
  function counts() {
    const id = s.current_session?.id; s.memory_count = memory.sessions[id]?.items.length || 0; s.memory_auto = memory.auto; s.reply_history_count = (history[id] || []).length; s.session_profile = { goal: '', context: '', auto_analyze: false, ...(profiles[id] || {}) };
    s.auto_analyze_selected = Object.entries(profiles).filter(([, p]) => p.auto_analyze).map(([k]) => ({ session_id: k, title: s.sessions.find(x => x.id === k)?.title || k }));
    s.my_style = { learned: Boolean(style), enabled: style?.enabled !== false, sample_count: style?.sample_count || 0, learned_at: style?.learned_at || null, busy: false };
    s.personas = { selected: [...chosen], labels: chosen.map(id => people.find(p => p.id === id)?.name).filter(Boolean), max: 3 };
  }
  /* 平台上的会话：没点开过只有列表那一句，点开才有全文 */
  function talk(x) {
    const say = (n, side, text, m, extra) => ({ id: `${x.id}-${n}`, side, sender: side === 'me' ? '我' : x.title, text, timestamp: ago(m), source: x.source, ...extra });
    if (x.id === 'xhs:demo-1') return [say(1, 'other', '你好，看到你那条徒步装备的笔记。', 9), say(2, 'me', '你好呀，想问哪一件？', 8), say(3, 'other', '灰绿色那顶双人帐篷。', 7), say(4, 'other', '同款帐篷还有货吗', 6)];
    return [say(0, 'other', x.preview, 1, { timestamp: x.updated, ...(x.source === 'douyin' ? { preview: true } : {}) })];
  }
  const push = () => { counts(); app.setState(copy(s)); };
  const session = p => p.session_id || s.current_session?.id;
  async function steps(id, list) {   // 和真的一样分几步到：先有回复，再排出推荐，最后是读懂和话题
    const full = { ...analysis(id), candidates: list }; s.status.analysis = 'running'; s.analysis_session = id; push(); await sleep(700);
    s.analysis = { ...full, best_index: null, read: null, intent: null, need: null, action: null, answers: {}, risk: null, should_reply: null, topics: null, partial: true, candidates: list.map(({ reason, ...item }) => item) }; push(); await sleep(600);
    s.analysis = { ...s.analysis, candidates: full.candidates, best_index: 0 }; push(); await sleep(400);
    s.analysis = full; s.status.analysis = 'idle'; s.analysis_session = null;
  }
  const on = {
    list_sessions(p) { const q = (p.query || '').toLowerCase(), all = s.sessions.filter(x => x.title.toLowerCase().includes(q) && (!p.source || ['all', 'collected'].includes(p.source) || p.source === x.source)), from = Number(p.cursor || 0), to = from + Number(p.limit || 12); return { items: copy(all.slice(from, to)), next_cursor: to < all.length ? String(to) : null, has_more: to < all.length, total: all.length, available: true }; },
    load_media(p) { const m = s.current_session?.messages.find(x => x.id === p.message_id); return m?.kind === 'image' ? { available: true, media_url: 'demo-scene.svg' } : { available: false, message: '演示里没有音频' }; },
    load_session_messages: () => ({ messages: [], has_more: false, next_cursor: null, available: true }),
    set_appearance(p) { Object.assign(s.appearance, p); push(); return { appearance: copy(s.appearance) }; },
    choose_background() { s.appearance.background_url = 'demo-scene.svg'; push(); return { appearance: copy(s.appearance) }; },
    clear_background() { s.appearance.background_url = ''; push(); return { appearance: copy(s.appearance) }; },
    transcribe_voice(p) { const m = s.current_session.messages.find(x => x.id === p.message_id); m.transcript = '我想说的是，今晚主要看看开头的案例，十几分钟就好。'; push(); return { transcript: m.transcript }; },
    analyze_image(p) { const m = s.current_session.messages.find(x => x.id === p.message_id); m.image_description = '一幅水墨远山，山间一轮红日。'; push(); return { description: m.image_description }; },
    test_connection: async () => { await sleep(500); return { success: true, message: '连上了 · 演示' }; },
    memory_view: p => ({ auto: memory.auto, session_id: p.session_id, items: copy(memory.sessions[p.session_id]?.items || []), self: copy(memory.self), profile: { goal: '', context: '', auto_analyze: false, ...(profiles[p.session_id] || {}) }, auto_analyze_scope: s.config.auto_analyze_scope || 'all', auto_analyze: Boolean(s.config.auto_analyze) }),
    memory_overview: () => ({ auto: memory.auto, self: copy(memory.self), people: Object.entries(memory.sessions).filter(([, x]) => x.items.length).map(([id, x]) => ({ session_id: id, title: x.title, count: x.items.length, preview: x.items.at(-1).text })) }),
    memory_add(p) { const item = { id: `demo-memory-${Date.now()}`, text: String(p.text).slice(0, 120), source: 'manual', at: Date.now() / 1000 }; (p.session_id === 'self' ? memory.self : (memory.sessions[p.session_id] ||= { title: s.current_session?.title || '', items: [] }).items).push(item); return { success: true, item }; },
    memory_update(p) { const item = [...memory.self, ...Object.values(memory.sessions).flatMap(x => x.items)].find(x => x.id === p.id); if (!item) throw new Error('这条记忆已经没有了'); item.text = p.text; item.source = 'manual'; },
    memory_delete(p) { memory.self = memory.self.filter(x => x.id !== p.id); for (const x of Object.values(memory.sessions)) x.items = x.items.filter(i => i.id !== p.id); },
    memory_auto(p) { memory.auto = Boolean(p.enabled); },
    session_profile_save(p) { const x = profiles[p.session_id] ||= { goal: '', context: '', auto_analyze: false }; for (const k of ['goal', 'context', 'auto_analyze']) if (k in p) x[k] = p[k]; },
    style_learn: async () => { await sleep(500); style = { profile: '- 句子很短，常分两三条发\n- 爱用「哈哈」「好嘞」，很少打句号\n- 对同事先说结论再补一句客气话\n- 答应时说「可以呀」', examples: ['好嘞', '可以呀，我晚点发你', '哈哈哈这也太巧了', '这周有点满，下周再约？'], enabled: true, sample_count: 286, learned_at: Date.now() / 1000 }; },
    style_get: () => copy(style), style_save(p) { if ('profile' in p) style.profile = p.profile; if ('enabled' in p) style.enabled = Boolean(p.enabled); },
    reply_history: p => ({ items: copy(history[p.session_id] || []) }), reply_history_clear(p) { delete history[p.session_id]; },
    personas_catalog: () => ({ selected: [...chosen], max: 3, catalog: copy(people), groups: [{ id: 'persona', label: '人物' }, { id: 'method', label: '方法' }] }), personas_select(p) { chosen = (p.ids || []).filter(id => people.some(x => x.id === id)).slice(0, 3); }, personas_source: () => ({ success: true }),
    save_config(p) { const c = { ...p.config }; for (const [secret, flag] of [['api_key', 'has_api_key'], ['reply_api_key', 'has_reply_api_key'], ['vision_api_key', 'has_vision_api_key'], ['stt_api_key', 'has_stt_api_key'], ['weflow_token', 'weflow_has_token']]) { if (c[secret]) c[flag] = true; delete c[secret]; } Object.assign(s.config, c); },
    start_capture() { s.status.capture = 'live'; if (s.current_session) s.current_session.active = true; }, pause_capture() { s.status.capture = 'paused'; },
    configure_auto_reply(p) { Object.assign(s.auto_reply, p, { enabled: false, paused: false, status: 'off' }); },
    start_auto_reply(p) { if (p.acknowledge_send !== true) throw new Error('开始前要确认'); Object.assign(s.auto_reply, { enabled: true, paused: false, status: 'running', resume: p.remember !== false }); },
    pause_auto_reply() { Object.assign(s.auto_reply, { enabled: true, paused: true, status: 'paused' }); }, stop_auto_reply() { Object.assign(s.auto_reply, { enabled: false, paused: false, status: 'emergency' }); },
    catch_up_auto_reply(p) { const x = s.auto_reply.allowlist.find(i => i.session_id === p.session_id); if (!x) throw new Error('这个会话不在名单里'); s.auto_reply.catchup = { session_id: p.session_id, status: 'skipped', reason: 'demo_only' }; s.auto_reply.recent = [{ id: `demo-${Date.now()}`, title: x.title, at: new Date().toISOString(), status: 'skipped', reason: 'demo_only' }, ...s.auto_reply.recent]; return { started: true }; },
    analyze: p => steps(session(p), copy(drafts)),
    regenerate_replies: p => steps(session(p), [['行，加一个具体场景。八点？', '更干脆'], ['开头我换，门店早高峰那段。八点前发你。', '先交活'], ['可以！你最想强调哪一点？', '问重点'], ['好嘞，今晚定下来，明天就稳了。', '打气'], ['我九点后有空，到时候打给你？', '改时间']].map(([text, angle], i) => ({ text, angle, ...(i ? {} : { reason: p.instruction ? `按「${p.instruction}」写的。` : '最短，也把时间定了。' }) }))),
    async copy_reply(p) { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(p.text).catch(() => {}); },
    fill_reply() {}, fill_history_reply() {}, set_compact: p => ({ enabled: p.enabled }), refresh_sources: () => ({ sources: ['演示数据'] }), open_data_folder() {},
    check_updates: () => ({ status: 'latest', message: '已经是最新', version: s.version }), open_update_release() {}, import_chat_records: () => ({ cancelled: true }),
    social_connect(p) { const x = s.social.find(i => i.id === p.id); x.state = 'login'; }, social_retry(p) { s.social.find(i => i.id === p.id).state = 'live'; }, social_forget(p) { Object.assign(s.social.find(i => i.id === p.id), { state: 'off', unread: 0 }); s.sessions = s.sessions.filter(i => i.source !== p.id); },
    social_set(p) { s.config.social_read = Boolean(p.read); }, social_show: () => ({ success: true }), social_hide() {},
    clear_history() { s.sessions = []; s.current_session = null; s.analysis = null; },
    manual_context(p) { const id = `demo-${Date.now()}`, messages = p.text.split('\n').filter(Boolean).map((t, i) => { const me = /^我[:：]/.test(t); return { id: `${id}-${i}`, side: me ? 'me' : 'other', sender: me ? '我' : p.title, text: t.replace(/^(我|对方)[:：]\s*/, ''), source: 'manual' }; }); s.current_session = { id, title: p.title, messages, source: 'manual', active: false }; s.sessions.unshift({ id, title: p.title, preview: messages.at(-1)?.text, source: 'manual' }); s.analysis = null; talks.set(id, copy(s.current_session)); },
    select_session(p) { const x = s.sessions.find(i => i.id === p.session_id); if (!x) throw new Error('找不到这个会话'); if (!talks.has(x.id)) talks.set(x.id, { ...x, active: false, messages: talk(x) }); const now = talks.get(x.id); if (['xhs', 'douyin', 'x'].includes(x.source)) now.active = true; s.current_session = copy(now); s.analysis = x.id === first ? analysis(first) : null; },
  };
  async function request(method, params = {}) {
    if (method === 'bootstrap') return copy(s);
    if (!on[method]) throw new Error(`演示里没有 ${method}`);
    const result = await on[method](params), quiet = /^(list_|load_|test_|check_|copy_|style_get|memory_view|memory_overview|personas_catalog|reply_history$)/.test(method);
    if (!quiet) push(); return result === undefined ? { success: true } : result;
  }
  return { start, request, snapshot: () => copy(s) };
})();
