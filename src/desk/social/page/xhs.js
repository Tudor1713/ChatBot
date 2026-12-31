/* 小红书网页版私信 /chat（12-24 按官网脚本核对） */
const plain = v => v && typeof v === 'object' ? ('_value' in v ? v._value : '_rawValue' in v ? v._rawValue : v) : v;
const user = () => window.__INITIAL_STATE__?.user;
const KIND = { 2: 'image', 7: 'emoji', 9: 'voice', 11: 'video', 13: 'emoji', 16: 'emoji' };
const LABEL = { image: '[图片]', emoji: '[表情]', voice: '[语音]', video: '[视频]' };
const PURE = [4, 5, 8, 10, 12, 15, 18];

/* 生产版的 Vue 不在节点上留组件，要从根往下找到每个气泡手里的 message */
function bubbles() {
  const found = new Map(), root = $('#app')?._vnode || $('#app')?.__vue_app__?._container?._vnode, queue = root ? [root] : [];
  for (let i = 0; i < queue.length && i < 9000; i++) {
    const node = queue[i], message = node.component?.props?.message;
    if (message?.messageId) { found.set(String(message.messageId), millis(message.createTime ?? message.createdAt)); continue; }
    if (node.component?.subTree) queue.push(node.component.subTree);
    if (node.suspense?.activeBranch) queue.push(node.suspense.activeBranch);
    if (Array.isArray(node.children)) for (const child of node.children) if (child && typeof child === 'object') queue.push(child);
  }
  return found;
}

const site = {
  phase() {
    if (/captcha/i.test(location.pathname) || $$('[class*="red-captcha"], #red-captcha').some(shown)) return 'verify';
    const logged = plain(user()?.loggedIn);
    if ($$('.login-modal, .login-container').some(shown) || logged === false) return 'login';
    if (!location.pathname.startsWith('/chat')) return logged ? 'away' : 'loading';
    return $('.xhs-im-conv-list, .xhs-im-conv-item') ? 'ready' : 'loading';
  },
  login() { const button = $$('#login-btn, .login-btn').find(shown); if (button && !$$('.login-modal, .login-container').some(shown)) button.click(); return Boolean(button); },
  me() { const info = plain(user()?.userInfo) || {}; return { id: String(info.userId || info.user_id || ''), name: tidy(info.nickname) }; },
  inFolder: () => Boolean($('.xhs-im-conv-list__back-btn')),
  threads() {
    return $$('.xhs-im-conv-item[data-conv-id]').map(row => {
      const kind = row.dataset.convKind || '', summary = $('.xhs-im-conv-item__summary-text', row), prefix = $('.xhs-im-conv-item__at-prefix', row);
      let preview = words(summary); const head = words(prefix);
      if (head && preview.startsWith(head)) preview = tidy(preview.slice(head.length));
      return { id: row.dataset.convId, title: words($('.xhs-im-conv-item__name', row)), group: kind === 'group', folder: kind === 'stranger-folder', preview, draft: /草稿/.test(head),
        time: words($('.xhs-im-conv-item__time', row)), unread: count($('.xhs-im-conv-item__badge', row)?.textContent) || ($('.xhs-im-conv-item__mute-dot', row) ? 1 : 0), active: /--active/.test(row.className) };
    });
  },
  row: id => $(`.xhs-im-conv-item[data-conv-id="${CSS.escape(id)}"]`),
  folder(into) { const target = into ? $('.xhs-im-conv-item[data-conv-kind="stranger-folder"]') : $('.xhs-im-conv-list__back-btn'); target?.click(); return target; },
  open() {
    const list = $('.xhs-im-msg-list'); if (!list) return null;
    const row = $('.xhs-im-conv-item--active[data-conv-id]'), path = location.pathname.split('/')[2], id = row?.dataset.convId || (path && decodeURIComponent(path)) || '';
    return id ? { id, title: words($('.xhs-im-chat-window__header-name')) || words($('.xhs-im-conv-item__name', row || document.body)), group: row ? row.dataset.convKind === 'group' : undefined } : null;
  },
  messages(deep) {
    const list = $('.xhs-im-msg-list'), exact = deep ? bubbles() : new Map(), out = [];
    let time = '';
    for (const node of $$('.xhs-im-msg-list__time-divider, .chat-item[data-message-id]', list)) {
      if (!node.classList.contains('chat-item')) { time = words(node); continue; }
      const id = node.dataset.messageId, type = Number(node.dataset.contentType), content = $('.chat-item__content', node), failed = Boolean($('.chat-item__status-btn--failed', node));
      if (!id || (!failed && $('.chat-item__status-loading', node))) continue;
      const mine = Boolean($('.chat-item__content--right', node) || content?.classList.contains('chat-item__content--right')), pure = PURE.includes(type) || Boolean($('.chat-item__pure', node));
      const kind = KIND[type] || 'text', note = words($('.xhs-im-bubble-card-note-title', node)), author = words($('.xhs-im-bubble-card-author-name', node));
      let text = pure ? words($('.xhs-im-hint__text', node) || $('.chat-item__pure', node) || node) : LABEL[kind] || (note ? `[笔记] ${note}${author ? `（${author}）` : ''}` : words($('.xhs-im-bubble__text', node) || content));
      const quoted = !pure && words($('.chat-item__ref-content', node)); if (quoted && kind === 'text') text = `${text}\n（回复：${quoted.slice(0, 80)}）`;
      out.push({ id, side: pure ? 'system' : mine ? 'me' : 'other', sender: words($('.chat-item__nickname', node)), text, kind, failed, stamp: exact.get(id) || 0, time: words($('.chat-item__time', node)) || time, src: ['image', 'emoji'].includes(kind) ? this.image(id)?.src || '' : '' });
      time = '';
    }
    return out;
  },
  image: id => $('.xhs-im-bubble__image img, img.xhs-im-bubble__image, .xhs-im-bubble__emoji img, img.xhs-im-bubble__emoji, .chat-item__content img:not([class*="avatar"])', $(`.chat-item[data-message-id="${CSS.escape(id)}"]`) || document.createElement('i')),
  box: () => $$('.xhs-im-input-bar-editor[contenteditable="true"]').find(shown) || null,
  submit(box) { box.focus(); enter(box); return true; },
  older: () => toTop($('.xhs-im-msg-list')),
  rows: () => $$('.xhs-im-conv-item[data-conv-id]')
};
