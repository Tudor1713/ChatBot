/* 三个仿真站共用：几段假对话，加上测试用来「替对方说话」的入口。全是合成数据。 */
window.mock = (() => {
  const now = Date.now(), talks = new Map(), listeners = [];
  let open = null, seq = 100, silent = false, refuse = false;
  const add = (id, title, lines, extra = {}) => talks.set(id, { id, title, unread: 0, group: false, ...extra, messages: lines.map(([side, text, ago, more], i) => ({ id: `${id.replace(/\W/g, '')}m${i}`, side, text, at: now - ago * 60000, ...more })) });
  const draw = () => listeners.forEach(f => f());
  return {
    talks, add, draw, on: f => listeners.push(f), get open() { return open; },
    select(id) { open = id; const t = talks.get(id); if (t) t.unread = 0; draw(); },
    close() { open = null; draw(); },
    /* 对方来一句 */
    receive(id, text, more = {}) { const t = talks.get(id); t.messages.push({ id: `n${++seq}`, side: 'other', text, at: Date.now(), ...more }); if (open !== id) t.unread++; const moved = new Map([[id, t], ...[...talks].filter(([k]) => k !== id)]); talks.clear(); moved.forEach((v, k) => talks.set(k, v)); draw(); return t.messages.at(-1).id; },
    /* 我在输入框里点了发送 */
    send(text) { window.__submits = (window.__submits || 0) + 1; if (silent) return true; const t = talks.get(open), m = { id: `s${++seq}`, side: 'me', text, at: Date.now(), sending: true }; t.messages.push(m); draw(); setTimeout(() => { m.sending = false; m.failed = refuse; draw(); }, 300); return true; },
    behave(v) { silent = Boolean(v.silent); refuse = Boolean(v.refuse); },
    clock: at => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  };
})();
