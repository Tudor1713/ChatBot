'use strict';

/* 右页：先说看懂了什么，再给五条不同走法，最后是怎么改。
   每一块各有自己的键，键没变就不动它：正在读的那条不会闪，输入框里的字和光标也一直在。 */
window.CB.read = app => {
  const { $, el, add, icon, button, iconButton, link, tabs, toast, fold, empty, alertBar, when, plainText } = window.CB;
  const { rpc, sync, action, getState, available } = app;
  const picks = new Map(), edits = new Map(), drafts = new Map(), pasts = new Map();
  let tab = 'replies', keys = {}, shown = { session: null, texts: '' };

  const current = () => getState().current_session;
  const analysisOf = session => { const a = getState().analysis; return a && session && a.session_id === session.id ? a : null; };
  const busyOn = session => getState().status.analysis === 'running' && (!getState().analysis_session || getState().analysis_session === session?.id);
  const candidatesOf = analysis => Array.isArray(analysis?.candidates) ? analysis.candidates.filter(item => item?.text) : [];
  const canSend = session => app.sites.is(session?.source) || getState().capabilities?.send !== false;
  const canFill = session => canSend(session) && Boolean(session?.active) && available();
  const fillLabel = session => app.sites.join('填入', session?.source);

  /* 展开的是哪条：自己点过的优先；没点过就是推荐的那条；排序还没回来时先都收着 */
  function openIndex(analysis, session, items) {
    const picked = items.findIndex(item => item.text === picks.get(session.id));
    if (picked >= 0) return picked;
    if (Number.isInteger(analysis.best_index) && items[analysis.best_index]) return analysis.best_index;
    return analysis.partial ? -1 : 0;
  }
  const textOf = (session, item) => edits.get(session.id)?.[item.text] ?? item.text;
  function setEdit(session, item, value) { const mine = edits.get(session.id) || {}; if (value === item.text) delete mine[item.text]; else mine[item.text] = value; edits.set(session.id, mine); }

  async function copy(text) { await rpc('copy_reply', { text }); toast('已复制'); }
  async function fillIn(session, item, index) {
    const text = textOf(session, item).trim(); if (!text) return;
    await rpc('fill_reply', { session_id: session.id, index, text: item.text, ...(text === item.text ? {} : { edited: text }) });
    await app.sites.filled(session.source);
  }
  function pick(session, item) { picks.set(session.id, item.text); app.render(); requestAnimationFrame(() => requestAnimationFrame(() => $('.reply.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))); }
  const analyze = session => action('analyze', { session_id: session?.id });
  async function regenerate(session, text) {
    await rpc('regenerate_replies', { session_id: session.id, instruction: text });
    drafts.delete(session.id); picks.delete(session.id); edits.delete(session.id);
    const input = $('.regen-row input'); if (input) input.value = '';
    await sync();
  }

  // ---- 读懂 -----------------------------------------------------------------
  function gauge(value) { const g = el('span', `gauge${value >= 6 ? ' high' : ''}`); for (let i = 1; i <= 9; i++) g.append(el('i', i <= value ? 'on' : '')); return g; }
  function facts(analysis) {
    const list = el('dl', 'facts'), put = (name, ...value) => add(list, el('dt', '', name), add(el('dd'), value));
    const said = analysis.read?.say, answers = analysis.answers || {}, yes = key => answers[key]?.noul;
    if (analysis.intent && said) put('来意', plainText(analysis.intent));
    if (analysis.need) put('需要', plainText(analysis.need));
    if (analysis.action) put('做法', plainText(analysis.action));
    if (typeof analysis.should_reply === 'boolean') put('时机', analysis.should_reply ? '现在回' : '先缓一缓');
    if (typeof analysis.risk === 'number') put('火气', gauge(analysis.risk), el('span', 'num', `${analysis.risk} / 9`));
    if (typeof yes('literal_question') === 'number') put('话里话', yes('literal_question') >= .5 ? '字面意思' : '另有所指');
    if (typeof yes('tension_resolved') === 'number') put('气氛', yes('tension_resolved') >= .5 ? '平稳' : '还绷着');
    return list.childElementCount ? list : null;
  }
  function reading(analysis, session, busy) {
    const root = el('section', `reading judgment-strip${busy ? ' busy' : ''}`); root.setAttribute('aria-label', '对方的意思');
    const state = getState(), dueAt = Number(state.analysis_due_at) || 0, due = dueAt - Date.now() / 1000 > 4 ? when(dueAt) : '';
    const stamp = el('span', 'stamp'), at = analysis?.updated_at ? when(analysis.updated_at) : '';
    if (busy) stamp.append(analysis?.partial ? '还在读' : '正在读');
    else if (due) stamp.append(`${due} 自动分析`);
    else if (analysis?.context_changed) { stamp.classList.add('stale'); stamp.append(el('b', '', '有新消息'), at ? ` · ${at}` : ''); }
    else if (at) stamp.append(at);
    const ready = available() && session?.messages?.length && !busy;
    const tools = add(el('div', 'tools'), analysis ? iconButton('重新分析 R', 'refresh', () => analyze(session), { disabled: !ready }) : null);
    add(root, busy ? el('div', 'ink-run') : null, add(el('div', 'reading-top'), stamp, tools));
    const say = analysis?.read?.say || (analysis?.judgment_available === false ? '' : plainText(analysis?.intent));
    if (say) {
      add(root, add(el('p', 'say'), (say.match(/[^。！？!?]+[。！？!?]*/g) || [say]).map(part => el('span', '', part))));
      const move = analysis.read?.move || (analysis.read?.say ? '' : plainText(analysis.action));
      if (move) add(root, add(el('p', 'move'), icon('turn', 15), el('span', '', move)));
      const more = facts(analysis); if (more) add(root, fold('依据', 'why', more, { cls: 'why' }));
    } else if (busy) add(root, add(el('div', 'ghost-lines'), el('div', 'skeleton tall'), el('div', 'skeleton')));
    else if (!analysis) {
      if (session?.messages?.length) add(root, el('p', 'say quiet', '还没读这段对话'), add(el('div', 'row-actions'), button('分析', null, () => analyze(session), { cls: 'btn-primary', disabled: !ready }))).lastChild.style.marginTop = '14px';
    }
    return root;
  }

  // ---- 五条回复 --------------------------------------------------------------
  function reply(item, index, { analysis, session, open, fresh }) {
    const best = index === analysis.best_index, card = el('article', `reply reply-card${open ? ' open' : ''}${best ? ' best' : ''}${fresh ? ' fresh' : ''}`);
    if (fresh) card.style.animationDelay = `${index * 45}ms`;
    const side = add(el('div', 'angle'), el('span', '', item.angle || `第 ${index + 1} 条`), best ? Object.assign(el('div', `seal-mark${shown.best !== item.text ? ' fresh' : ''}`, '荐'), { title: '推荐' }) : null);
    const text = el('p', 'text reply-text', textOf(session, item));
    const fillable = canFill(session), label = fillLabel(session), why = app.sites.is(session.source) ? app.sites.join('', session.source, app.sites.stateText(session.source)) : getState().capabilities?.send === false ? '' : '微信里没打开这个会话';
    if (!open) {
      card.tabIndex = 0; card.setAttribute('role', 'button'); card.title = `展开 ${index + 1}`;
      const choose = () => pick(session, item);
      card.addEventListener('click', choose); card.addEventListener('keydown', e => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(); } });
      return add(card, side, text, add(el('div', 'quick'), iconButton('复制', 'copy', () => copy(textOf(session, item))), fillable ? iconButton(label, 'fill', () => fillIn(session, item, index)) : null));
    }
    text.contentEditable = 'plaintext-only'; text.spellcheck = false; text.setAttribute('role', 'textbox'); text.setAttribute('aria-label', '回复，可以直接改');
    const undo = iconButton('改回原文', 'refresh', () => { setEdit(session, item, item.text); text.textContent = item.text; undo.hidden = true; }, { cls: 'undo' });
    undo.hidden = textOf(session, item) === item.text;
    text.addEventListener('input', () => { setEdit(session, item, text.textContent); undo.hidden = textOf(session, item) === item.text; });
    const send = button(label, 'fill', () => fillIn(session, item, index), { cls: 'btn-primary', disabled: !fillable, title: fillable ? `${label} Ctrl Enter` : why });
    const body = add(el('div', 'body'), text, item.reason ? el('p', 'note', item.reason) : null, item.flag ? add(el('p', 'flag'), icon('alert', 13), el('span', '', item.flag)) : null,
      add(el('div', 'do'), canSend(session) ? send : null, button('复制', 'copy', () => copy(textOf(session, item)), { cls: 'btn-ghost', title: '复制 C' }), undo));
    return add(card, side, body);
  }
  function replies(analysis, session, busy) {
    const items = candidatesOf(analysis), root = el('div', `replies${busy && items.length && !analysis.partial ? ' waiting' : ''}`);
    if (!items.length) {
      if (busy) return add(root, add(el('div', 'ghost-lines'), ...['92%', '78%', '86%', '64%', '80%'].map(width => { const n = el('div', 'skeleton'); n.style.width = width; n.style.margin = '6px 14px'; return n; })));
      return analysis ? empty('这次没写出回复', button('再试一次', 'refresh', () => regenerate(session, '')), null) : root;
    }
    const texts = items.map(item => item.text).join('\n'), fresh = shown.session === session.id && shown.texts !== texts, open = openIndex(analysis, session, items);
    items.forEach((item, index) => root.append(reply(item, index, { analysis, session, open: index === open, fresh })));
    shown = { session: session.id, texts, best: items[analysis.best_index]?.text }; return root;
  }

  // ---- 话题 -----------------------------------------------------------------
  const groupsOf = analysis => [['missed', '没聊完'], ['their', '对方喜欢'], ['mine', '我喜欢']].flatMap(([key, name]) => (analysis?.topics?.[key] || []).map((topic, i) => ({ ...topic, group: i ? '' : name })));
  function topics(analysis, session) {
    const root = el('div', 'topics'), all = groupsOf(analysis);
    if (!all.length) return empty('没翻到合适的话题', null, null);
    for (const topic of all) {
      const from = (topic.evidence_ids || []).map(id => topic.evidence?.find(m => String(m.id) === String(id)) || session?.messages?.find(m => String(m.id) === String(id))).filter(m => m?.text);
      add(root, add(el('article', 'topic'), el('div', 'angle', topic.group),
        add(el('div'), el('h4', '', topic.title), el('p', 'text', topic.opener), topic.reason ? el('p', 'note', topic.reason) : null,
          from.length ? fold('原话', `topic:${topic.title}`, from.map(m => el('blockquote', '', m.text)), { cls: 'why' }) : null),
        iconButton('复制', 'copy', () => copy(topic.opener))));
    }
    return root;
  }

  // ---- 之前 -----------------------------------------------------------------
  function past(session) {
    const root = el('div', 'pasts'), count = getState().reply_history_count || 0, saved = pasts.get(session.id);
    const paint = items => {
      root.replaceChildren();
      if (!items.length) { root.append(empty('还没有写过', null, null)); return; }
      for (const item of items) {
        const card = add(el('article', 'past'), add(el('div', 'past-top'), el('time', 'num', when(item.at)), item.reply_to ? el('q', '', item.reply_to) : null,
          item.sent ? Object.assign(el('span', 'tag ok', item.sent.status === 'sent' ? '自动发出' : '待确认')) : item.auto ? el('span', 'tag', '自动') : null));
        item.candidates.forEach((text, index) => add(card, add(el('div', 'past-line'), el('span', '', text), add(el('div', 'quick'), iconButton('复制', 'copy', () => copy(text)),
          canFill(session) ? iconButton(fillLabel(session), 'fill', async () => { await rpc('fill_history_reply', { session_id: session.id, entry_id: item.id, index }); await app.sites.filled(session.source); }) : null))));
        root.append(card);
      }
      root.append(add(el('div', 'past-foot'), button(`清空 ${items.length} 次`, 'trash', () => window.CB.ask(`清空和「${session.title || '对方'}」的 ${items.length} 次建议`, [], `清空 ${items.length} 次`, async () => { await rpc('reply_history_clear', { session_id: session.id }); pasts.delete(session.id); await sync(); app.render(true); }, { danger: true, no: '保留' }), { cls: 'btn-sm btn-ghost btn-danger-hover' })));
    };
    if (saved) paint(saved.items); else root.append(add(el('div', 'ghost-lines'), el('div', 'skeleton'), el('div', 'skeleton')));
    if (!saved || saved.count !== count) rpc('reply_history', { session_id: session.id }).then(result => { const items = result.items || []; pasts.set(session.id, { items, count }); paint(items); }).catch(err => root.replaceChildren(alertBar(window.CB.errorText(err))));
    return root;
  }

  // ---- 组装 -----------------------------------------------------------------
  let waiting = false;
  addEventListener('focusout', event => { if (waiting && event.target.isContentEditable) setTimeout(() => { if (!document.activeElement?.isContentEditable) { waiting = false; app.render(); } }, 500); });   // 留半秒给刚点下去的按钮
  function slot(host, name, key, build, force) {
    if (!force && keys[name] === key && host.childElementCount) return;
    const open = [...host.querySelectorAll('details[data-fold][open]')].map(d => d.dataset.fold), typing = document.activeElement?.isContentEditable && host.contains(document.activeElement);
    if (typing && keys[`${name}:session`] === current()?.id && !force) { waiting = true; return; }      // 正在改字，等改完再换
    keys[name] = key; keys[`${name}:session`] = current()?.id;
    host.replaceChildren(...[build()].flat().filter(Boolean));
    for (const d of host.querySelectorAll('details[data-fold]')) if (open.includes(d.dataset.fold)) d.open = true;
  }
  function composer() {
    const box = el('footer', 'composer'), chips = el('div', 'chips');
    for (const text of ['更短一点', '更热情', '更正式', '幽默一点', '先别答应']) { const b = el('button', 'chip', text); b.type = 'button'; b.addEventListener('click', () => regenerate(current(), text).catch(err => toast(window.CB.errorText(err), 'error'))); chips.append(b); }
    const row = el('form', 'regen-row'), input = el('input'); input.maxLength = 120; input.id = 'regen-ask'; input.autocomplete = 'off'; input.spellcheck = false;
    input.addEventListener('input', () => { const id = current()?.id; if (id) drafts.set(id, input.value); });
    const label = add(el('label', 'field'), el('span', 'lbl', '怎么改'), input); label.htmlFor = 'regen-ask';
    const go = button('换一批', 'refresh', () => regenerate(current(), input.value.trim())); go.classList.add('regen-go');
    row.addEventListener('submit', e => { e.preventDefault(); go.click(); });
    return add(box, chips, add(row, label, go));
  }
  function render(leaf, force) {
    const state = getState(), session = current(), analysis = analysisOf(session), busy = busyOn(session) || Boolean(session?.loading && !analysis), items = candidatesOf(analysis);
    if (!leaf.firstChild) add(leaf, el('div', 'read-head'), add(el('div', 'read-scroll'), el('div', 'read-alerts'), el('div', 'read-top'), el('div', 'answers-top'), el('div', 'answers-body')), composer());
    const at = selector => $(selector, leaf);
    if (session?.id !== keys.session) { keys = { session: session?.id }; tab = 'replies'; at('.read-scroll').scrollTop = 0; at('.regen-row input').value = drafts.get(session?.id) || ''; shown = { session: session?.id, texts: '' }; }
    const has = Boolean(analysis || busy), base = [session?.id, session?.active, busy, available()];
    slot(at('.read-head'), 'head', JSON.stringify([session?.id, session?.title, session?.messages?.length]), () => app.talk.switcher(session), force);
    slot(at('.read-alerts'), 'alerts', JSON.stringify([state.status.last_error, analysis?.warning, busy, session?.id]), () => [state.status.last_error ? alertBar(state.status.last_error, analysis && session?.messages?.length ? button('重试', null, () => analyze(session), { cls: 'btn-sm', disabled: busy || !available() }) : null) : null, analysis?.warning && !busy ? alertBar(analysis.warning) : null], force);
    slot(at('.read-top'), 'top', JSON.stringify([...base, analysis?.read, analysis?.intent, analysis?.updated_at, analysis?.context_changed, analysis?.partial, analysis?.answers, state.analysis_due_at, session?.messages?.length > 0]), () => reading(analysis, session, busy), force);
    const talk = groupsOf(analysis).length, count = state.reply_history_count || 0;
    if ((tab === 'topics' && !talk) || (tab === 'past' && !count)) tab = 'replies';
    const page = has ? tab : 'past';   // 还没读过时，只有以前写的可看
    slot(at('.answers-top'), 'tabs', JSON.stringify([has, count, page, talk, state.personas]), () => {
      if (!has && !count) return null;
      const people = state.personas?.labels || [];
      return add(el('div', 'answers-head'), tabs([...(has ? [['replies', '回复']] : []), ...(talk ? [['topics', '话题', talk]] : []), ...(count ? [['past', '之前', count]] : [])], page, id => { tab = id; app.render(true); }, '建议'),
        link(people.length ? people.join('、') : '我自己的语气', 'person', () => app.people.openPersonas(), { disabled: !available(), title: '语气' }));
    }, force);
    slot(at('.answers-body'), 'body', JSON.stringify([...base, page, page === 'past' ? count : [items, analysis?.best_index, analysis?.partial, picks.get(session?.id), analysis?.topics, Boolean(analysis)]]),
      () => !session || (!has && !count) ? null : page === 'topics' ? topics(analysis, session) : page === 'past' ? past(session) : replies(analysis, session, busy), force);
    const box = at('.composer'); box.hidden = !analysis; for (const b of box.querySelectorAll('button')) b.disabled = busy || !available();
    at('.regen-go').setAttribute('aria-busy', String(busy));
  }
  /* 键盘：1–5 展开哪条，C 复制，Ctrl Enter 填入，R 重新分析 */
  function key(event) {
    const session = current(), analysis = analysisOf(session), items = candidatesOf(analysis); if (!session) return false;
    const open = items.length ? openIndex(analysis, session, items) : -1;
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && open >= 0 && canFill(session)) { $('.reply.open .btn-primary')?.click(); return true; }
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input,textarea,select,[contenteditable]')) return false;
    if (/^[1-9]$/.test(event.key) && items[event.key - 1] && tab === 'replies') { pick(session, items[event.key - 1]); return true; }
    if (event.key.toLowerCase() === 'c' && open >= 0 && !String(getSelection())) { copy(textOf(session, items[open])).catch(err => toast(window.CB.errorText(err), 'error')); return true; }
    if (event.key.toLowerCase() === 'r' && session.messages?.length && !busyOn(session)) { analyze(session).catch(err => toast(window.CB.errorText(err), 'error')); return true; }
    return false;
  }
  return { render, key };
};
