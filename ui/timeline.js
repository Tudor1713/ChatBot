'use strict';

/* 聊天记录。没变的消息节点一直留在页面上：正在播的语音、选中的文字、焦点都不会断。
   先只摆最近一页，往上翻再补；只有贴着底部时才跟着新消息走。 */
window.CB.timeline = ({ messageNode, historyControl, emptyState, dayLine, available }) => {
  const { el, button } = window.CB;
  const states = new WeakMap(), pageSize = 200;
  const signatureOf = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
  const nearEnd = host => host.scrollHeight - host.scrollTop - host.clientHeight < 45;

  function begin(host, id, previous) {
    if (!previous) host.addEventListener('scroll', () => {
      const current = states.get(host); if (!current) return;
      if (nearEnd(host)) current.followEnd = true;
      else if (host.scrollTop < current.lastTop - 1) current.followEnd = false;
      current.lastTop = host.scrollTop;   // 图片、字体撑高时也会触发滚动，光变长不算往回翻
    }, { passive: true });
    previous?.observer.disconnect();
    const state = { id, limit: pageSize, total: 0, nodes: new Map(), historyKey: null, followEnd: true, lastTop: 0, started: false };
    state.observer = new ResizeObserver(() => { if (state.followEnd) host.scrollTop = host.scrollHeight; });
    states.set(host, state); return state;
  }

  function update(host, session, force = false) {
    const messages = session?.messages || [], id = session?.id || '';
    let state = states.get(host);
    if (state?.id !== id) state = begin(host, id, state);
    else if (!nearEnd(host) && messages.length > state.total) state.limit += messages.length - state.total;
    state.total = messages.length; host.dataset.session = id;
    const hit = session?.highlight_message_id;
    if (hit !== undefined && hit !== null) {
      const index = messages.findIndex(message => String(message.id) === String(hit));
      if (index >= 0) state.limit = Math.max(state.limit, messages.length - index);
    }
    const start = Math.max(0, messages.length - state.limit), desired = [], nodes = new Map(), seen = new Map();
    if (messages.length) {
      if (start > 0) {
        if (state.more?.dataset.start !== String(start)) {
          state.more = button(`更早的 ${Math.min(pageSize, start)} 条`, null, () => {
            const top = host.scrollTop, height = host.scrollHeight;
            state.limit += pageSize; update(host, session); host.scrollTop = top + host.scrollHeight - height;
          }, { cls: 'btn-sm btn-ghost timeline-more' });
          state.more.dataset.start = String(start);
        }
        desired.push(state.more);
      } else {
        const historyKey = JSON.stringify([session.context_window, session.source, session.next_cursor, session.has_more, session.loading]);
        if (state.history === undefined || force || historyKey !== state.historyKey) { state.history = historyControl(session); state.historyKey = historyKey; }
        if (state.history) desired.push(state.history);
      }
      // 最后一句我说的话之后，对方说的都算还没回
      let answered = messages.length - 1;
      while (answered >= 0 && messages[answered].side !== 'me') answered--;
      for (let index = start; index < messages.length; index++) {
        const message = messages[index], raw = String(message.id ?? `index:${index}`), nth = seen.get(raw) || 0; seen.set(raw, nth + 1);
        const key = `${raw}:${nth}`, before = index > start ? messages[index - 1] : null;
        const day = dayLine(message, before), first = !before || before.side !== message.side || (before.sender || '') !== (message.sender || '') || Boolean(day);
        const last = index === messages.length - 1 && Boolean(message.preview);
        const signature = signatureOf([message, session.title, session.source, available(), first, day, last, last && session.loading]);
        let cached = state.nodes.get(key);
        if (!cached || cached.signature !== signature || (force && message.emoji_md5)) {
          cached = { signature, node: messageNode(message, session, { first, last }), day: day ? el('div', 'when', day) : null };
          if (state.started && !state.nodes.has(key) && index === messages.length - 1) cached.node.classList.add('message-new');
        }
        const open = index > answered && index >= messages.length - 12;
        cached.node.classList.toggle('open-turn', open); cached.node.classList.toggle('open-last', open && index === messages.length - 1);
        cached.node.classList.toggle('message-hit', hit != null && String(message.id) === String(hit));
        if (cached.day) desired.push(cached.day);
        desired.push(cached.node); nodes.set(key, cached);
      }
      state.started = true;
    } else desired.push(emptyState(session));
    const keep = new Set(desired);
    for (const child of [...host.children]) if (!keep.has(child)) { state.observer.unobserve(child); child.remove(); }
    let cursor = host.firstChild;
    for (const node of desired) {
      if (cursor === node) cursor = cursor.nextSibling;
      else { host.insertBefore(node, cursor); state.observer.observe(node); }
    }
    state.nodes = nodes;
  }
  return { update };
};
