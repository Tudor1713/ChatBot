/* 抖音网页版私信 /chat。类名是「组件名 + 样式名」拼的，会话 id 不在节点上，要从 React 手里拿 */
const ROW = '[data-e2e="conversation-item"], div[class*="conversationConversationItemwrapper"]';
const rows = () => $$(ROW).filter(node => !node.parentElement.closest(ROW));
const chatId = v => typeof v === 'string' && v.length > 3 ? v : typeof v === 'number' || typeof v === 'bigint' ? String(v) : '';
const conversation = props => {
  for (const box of [props, props.conversation, props.conv, props.data, props.item, props.conversationInfo]) {
    if (!box || typeof box !== 'object') continue;
    const id = chatId(box.conversationId) || chatId(box.conversation_id) || chatId(box.convId) || (box !== props && chatId(box.id)); if (id) return id;
  }
  return '';
};
const title = row => tidy((($('[class*="conversationConversationItemtitle"]', row) || row).innerText || '').split('\n').map(tidy).find(Boolean)).replace(/\s*[（(]\s*\d+\s*[）)]$/, '');
const rowId = row => above(row, conversation) || `name:${title(row)}`;
const boxes = () => { const marked = $$('[data-message-server-id]').filter(node => !node.parentElement.closest('[data-message-server-id]')); return (marked.length ? marked : $$('.messageMessageBoxmessageBox')).sort((a, b) => place(a) - place(b)); };
const model = node => above($('[data-e2e="msg-item-content"]', node) || node, props => props.message && typeof props.message === 'object' && (props.message.serverId || props.message.conversationId) && props.message, 20);
const mineOf = node => Boolean($('.messageMessageBoxisFromMe, .MessageBoxContentisFromMe, [class*="isFromMe"]', node) || /isFromMe/.test(classOf(node)));

const site = {
  phase() {
    if ($$('#captcha_container, [id*="captcha_container"], .captcha_verify_container, iframe[src*="verifycenter/captcha"]').some(shown) || /验证码/.test(document.title)) return 'verify';
    if ($$('#login-panel-new, #douyin-login-new-id, [id^="douyin_login_comp"]').some(shown)) return 'login';
    if (!location.pathname.startsWith('/chat')) return 'away';
    if (rows().length || $('div[class*="conversationConversationListwrapper"]')) return 'ready';
    return 'loading';
  },
  me: () => ({ id: '', name: '' }),
  threads() {
    return rows().map(row => {
      const name = title(row), badge = $$('.ConversationItemUnReadCountdigitsNumberPop, .semi-badge-count, [class*="ConversationItemUnReadCount"]', row).map(n => tidy(n.textContent)).find(Boolean) || '';
      const rest = pieces(row).filter(p => p.text !== name && !(badge && p.text === badge)), time = rest.find(p => timelike(p.text)), draft = Boolean($('[class*="draftHintTag"]', row));
      const line = $('[class*="ConversationItemHint"], [class*="conversationConversationItemhint"], [class*="conversationConversationItemdesc"]', row);
      const preview = tidy(line ? words(line) : rest.filter(p => p !== time && !timelike(p.text) && !/^\d{1,2}$/.test(p.text)).map(p => p.text).join(''));
      return { id: rowId(row), title: name, group: Boolean($('[class*="commonConversationIcon"]', row)), folder: false, preview, draft, time: time?.text || '', unread: count(badge), active: /curConversation/.test(classOf(row) + classOf(row.firstElementChild) + classOf(row.parentElement)) };
    });
  },
  row(id) { return rows().find(row => rowId(row) === id); },
  open() {
    const row = rows().find(r => /curConversation/.test(classOf(r) + classOf(r.firstElementChild) + classOf(r.parentElement))), box = this.box();
    if (!row || !box) return null;
    const id = rowId(row), shownId = boxes().slice(-1).map(node => chatId(model(node)?.conversationId))[0];
    /* 输入框全站只有一个：右边的消息还是上一个人的，就当还没切过来 */
    if (shownId && !id.startsWith('name:') && shownId !== id) return null;
    return { id, title: title(row), group: Boolean($('[class*="commonConversationIcon"]', row)) };
  },
  messages() {
    return boxes().map(node => {
      const data = model(node) || {}, id = node.dataset.messageServerId || chatId(data.serverId), content = $('[data-e2e="msg-item-content"]', node) || node, has = s => Boolean($(s, content));
      if (!id || id === '0') return null;
      const failed = Boolean($('[class*="ContentSideSendStatusretry"]', node)), share = $('[class*="MessageItemShareAwemecontainer"]', content);
      const said = words($('[class*="TextMessageTextpureText"], [class*="TextMessageTexttextInnerContent"], [class*="MessageItemTextbubbleTextContent"]', content));
      let kind = 'text', text = said;
      if (has('[class*="MessageItemEmojiemojiBox"], [class*="MessageItemEmojiimage"]')) { kind = 'emoji'; text = '[表情]'; }
      else if (share) { const by = words($('[class*="MessageItemShareAwemeauthorName"]', content)), about = tidy(data.parsedContent?.title || data.parsedContent?.content_title || ''); text = `[${has('[class*="MessageItemShareAwemephotosTag"]') ? '图文' : '作品'}] ${[about, by && `@${by.replace(/^@/, '')}`].filter(Boolean).join(' ')}`.trim(); }
      else if (has('[class*="MessageItemUnsuportunsupport"], [class*="FilteredFilteredMessagefiltered"]')) text = '[手机上才能看的消息]';
      else if (!said && has('audio, [class*="Voice"], [class*="Audio"]')) { kind = 'voice'; text = '[语音]'; }
      else if (!said && has('video')) { kind = 'video'; text = '[视频]'; }
      else if (!said && this.image(id, node)) { kind = 'image'; text = '[图片]'; }
      else if (!said) text = words(content);
      const system = !$('[data-e2e="msg-item-content"]', node) && !mineOf(node) && !said;
      return { id, side: mineOf(node) ? 'me' : system ? 'system' : 'other', sender: words($('[class*="MessageBoxMessageTitletitleWrapper"]', node)), text, kind, failed, stamp: millis(data.createdAt ?? data.createTime ?? 0),
        time: words($('[class*="MessageBoxTimetimeLayout"]', node)), src: ['image', 'emoji'].includes(kind) ? this.image(id, node)?.src || '' : '' };
    }).filter(item => item && item.text);
  },
  image(id, node) {
    const box = node || boxes().find(n => (n.dataset.messageServerId || chatId(model(n)?.serverId)) === id); if (!box) return null;
    const content = $('[data-e2e="msg-item-content"]', box) || box;
    return $('[class*="MessageItemEmojiimage"]', content) || $$('img', content).filter(img => !/avatar|flame_icon|TextMessageTextemoji/i.test(img.src + classOf(img) + classOf(img.parentElement))).sort((a, b) => b.width * b.height - a.width * a.height)[0] || null;
  },
  box: () => { const all = $$('div.messageEditorinputArea[contenteditable="true"], [data-e2e="msg-input"] [contenteditable="true"]'); return all.find(shown) || null; },
  submit(box) {
    /* 有字了按钮才变红；没变就是编辑器没收下这段话，不点 */
    const button = $$('svg.messageMsgInputpublishBtn, .e2e-send-msg-btn').find(shown);
    if (!button || !(/publishRedBtn/.test(classOf(button)) || Number.parseFloat(getComputedStyle(button).opacity) >= .99)) return false;
    press(button); return true;
  },
  older: () => toTop(scroller($('div[class*="messageMessageListlist"]') || boxes()[0]?.parentElement)),
  rows
};
