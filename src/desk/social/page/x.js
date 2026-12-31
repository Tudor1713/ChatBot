/* X Chat /i/chat。节点上都有 data-testid；会话 id 是「小号:大号」，网址里写成「小号-大号」 */
const mark = name => `[data-testid="${name}"]`;
const ROW = '[data-testid^="dm-conversation-item-"]', MESSAGE = '[data-testid^="message-"]:not([data-testid^="message-text-"])';
const idOf = node => node.dataset.testid.replace(/^dm-conversation-item-/, '');
const YOU = /^(?:You|你|您)\s*[:：]\s*/i;
const inPath = () => { const tail = decodeURIComponent(location.pathname.split('/i/chat/')[1] || '').split('/')[0]; if (!tail) return ''; const pair = /^(\d+)[-:](\d+)$/.exec(tail); return pair ? (BigInt(pair[1]) < BigInt(pair[2]) ? `${pair[1]}:${pair[2]}` : `${pair[2]}:${pair[1]}`) : tail; };
const messageId = node => node.dataset.testid.replace(/^message-/, '');
const mineOf = node => { const cls = classOf(node); return /justify-end|items-end/.test(cls) || (!/justify-start|items-start/.test(cls) && /flex-end|^end$/.test(getComputedStyle(node).justifyContent)); };

const site = {
  phase() {
    if (/\/(?:i\/flow\/login|login|i\/jf\/onboarding|logout)/.test(location.pathname)) return 'login';
    if (/\/account\/access/.test(location.pathname) || $$('iframe[src*="arkoselabs"], iframe[src*="challenges.cloudflare"]').some(shown)) return 'verify';
    if (!location.pathname.startsWith('/i/chat') && !location.pathname.startsWith('/messages')) return /(?:^|; )twid=/.test(document.cookie) ? 'away' : 'loading';
    if ($('input[pattern="[0-9]*"][maxlength="1"]') || /\/i\/chat\/(?:pin|recovery|setup|passcode)/.test(location.pathname)) return 'passcode';
    return $(`${ROW}, ${mark('dm-inbox-panel')}, ${mark('dm-conversation-panel')}, ${mark('dm-container')}`) ? 'ready' : 'loading';
  },
  me: () => ({ id: /(?:^|; )twid=(?:u%3D|u=)?(\d+)/.exec(document.cookie)?.[1] || '', name: '' }),
  threads() {
    return $$(ROW).map(row => {
      const parts = pieces(row), name = parts[0]?.text || '', at = parts.findIndex((p, i) => i > 0 && timelike(p.text)), rest = parts.filter((p, i) => i > 0 && i !== at && !/^[·•]$/.test(p.text)).map(p => p.text);
      const line = rest.join(' '), id = idOf(row);
      return { id, title: name, group: !/^\d+[:-]\d+$/.test(id), folder: false, preview: tidy(line.replace(YOU, '')), mine: YOU.test(line), draft: /^(?:Draft|草稿)/i.test(line), time: at > 0 ? parts[at].text : '',
        unread: $('svg[data-icon="icon-circle-fill"], [data-testid*="unread"]', row) ? 1 : 0, active: inPath() === id };
    });
  },
  row(id) { const row = $(`[data-testid="dm-conversation-item-${CSS.escape(id)}"]`); return row && ($('a[href*="/chat/"]', row) || row); },
  open() {
    const id = inPath(); if (!id || !$(mark('dm-conversation-panel'))) return null;
    return { id, title: pieces($(mark('dm-conversation-header')) || document.createElement('i'))[0]?.text || '', group: !/^\d+[:-]\d+$/.test(id) };
  },
  messages() {
    const list = $(mark('dm-message-list')) || $(mark('dm-conversation-panel')), out = [], walker = document.createTreeWalker(list, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let day = '', node = walker.nextNode();
    const skip = () => { let next = null; while (!(next = walker.nextSibling())) if (!walker.parentNode()) return null; return next; };
    while (node) {
      if (node.nodeType === 3) { if (timelike(node.nodeValue)) day = tidy(node.nodeValue); node = walker.nextNode(); continue; }
      if (!node.matches(MESSAGE)) { node = walker.nextNode(); continue; }
      const id = messageId(node), said = $(`[data-testid="message-text-${CSS.escape(id)}"]`, node), all = words(node), at = /(\d{1,2}[:：]\d{2}\s?(?:AM|PM)?)\s*$/i.exec(all.replace(/\n+/g, ' ')) || /\b(\d{1,2}[:：]\d{2}\s?(?:AM|PM)?)\b/i.exec(all);
      let text = words(said).replace(/(?:\s*\d{1,2}[:：]\d{2}\s?(?:AM|PM)?)+\s*$/i, '').trim(), kind = 'text';
      if (!text) {
        if ($('audio, [data-testid*="voice"], [data-testid*="audio"]', node)) { kind = 'voice'; text = '[语音]'; }
        else if ($('video', node)) { kind = 'video'; text = '[视频]'; }
        else if (this.image(id, node)) { kind = 'image'; text = '[图片]'; }
        else { const link = $('a[href^="http"]', node); text = link ? `[链接] ${tidy(link.innerText).split('\n')[0] || link.href}` : all.replace(at?.[0] || '', '').trim(); }
      }
      const today = /^(?:today|今天)$/i.test(day), clock = at?.[1] || '';
      if (id && text) out.push({ id, side: mineOf(node) ? 'me' : 'other', sender: '', text, kind, failed: /Failed, Try Again|发送失败|未能发送/i.test(all), stamp: 0, time: clock ? `${day && !today && !/\d[:：]\d/.test(day) ? `${day} ` : ''}${clock}` : '', src: kind === 'image' ? this.image(id, node)?.src || '' : '' });
      node = skip();
    }
    return out;
  },
  image(id, node) { const box = node || $(`[data-testid="message-${CSS.escape(id)}"]`); return box ? $$('img', box).filter(img => !/profile_images|emoji\/v2|abs(?:-0)?\.twimg/.test(img.src)).sort((a, b) => b.width * b.height - a.width * a.height)[0] || null : null; },
  box: () => $$('textarea[data-testid="dm-composer-textarea"], [data-testid="dm-composer-textarea"] textarea, [data-testid="dm-composer-textarea"][contenteditable="true"]').find(shown) || null,
  submit(box) { const button = $$(mark('dm-composer-send-button')).find(shown); if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') { button.click(); return true; } if (button) return false; box.focus(); enter(box); return true; },
  older: () => toTop(scroller($(mark('dm-message-list')))),
  rows: () => $$(ROW)
};
