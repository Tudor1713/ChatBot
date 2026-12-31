/* 三个站共用的小工具，和执行指令的那一段。
   每次都是「读一眼 / 做一步」就返回，不在页面上留变量、计时器或监听。
   各站的脚本只交出一个 site：phase / threads / open / messages / composer，再加几个动作。 */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const shown = node => { if (!node) return false; const r = node.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
const tidy = s => String(s ?? '').replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
const classOf = node => String(node?.className?.baseVal ?? node?.className ?? '');
const count = s => { const t = tidy(s); return t ? Number(t.replace(/\D/g, '')) || 1 : 0; };
const TIMELIKE = /^(?:刚刚|刚才|now|just now|\d+\s*(?:秒|分钟|小时|天|周|s|m|h|d|w)前?|(?:(?:今天|昨天|前天|today|yesterday|星期[一二三四五六日天]|周[一二三四五六日天]|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:,? 20\d{2})?|(?:20\d{2}[年/.-])?\d{1,2}[月/.-]\d{1,2}日?)?\s*(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(?:\d{1,2}[:：]\d{2}\s*(?:am|pm)?)?))$/i;
const timelike = s => { const t = tidy(s); return Boolean(t) && t.length < 32 && TIMELIKE.test(t); };

/* 读一段话：图片形式的表情换成它的名字，换行留着 */
function words(node) {
  if (!node) return '';
  let out = '';
  const walk = n => {
    if (n.nodeType === 3) { out += n.nodeValue; return; }
    if (n.nodeType !== 1 || ['SCRIPT', 'STYLE', 'SVG', 'BUTTON'].includes(n.tagName.toUpperCase())) return;
    if (n.tagName === 'IMG') { const name = n.alt || n.title || ''; out += name && !/^\[.*\]$/.test(name) && /[\u4e00-\u9fff\w]/.test(name) ? `[${name}]` : name; return; }
    if (n.tagName === 'BR') { out += '\n'; return; }
    const block = /^(DIV|P|LI)$/.test(n.tagName);
    if (block && out && !out.endsWith('\n')) out += '\n';
    n.childNodes.forEach(walk);
  };
  walk(node);
  return tidy(out);
}
/* 一行里的几段文字，按先后 */
function pieces(node) {
  const list = [], walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const t = tidy(walker.currentNode.nodeValue); if (t) list.push({ text: t, node: walker.currentNode.parentElement }); }
  return list;
}
/* 顺着 React 的节点往上找页面自己手里的数据 */
function above(node, pick, depth = 12) {
  for (let hop = 0; node && hop < 3; hop++, node = node.parentElement) {
    const key = Object.keys(node).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
    for (let fiber = key && node[key], i = 0; fiber && i < depth; fiber = fiber.return, i++) {
      const props = fiber.memoizedProps;
      if (props && typeof props === 'object') { try { const got = pick(props); if (got) return got; } catch { /* 正在卸载的节点 */ } }
    }
  }
  return null;
}
const millis = v => { const n = typeof v === 'object' && v ? Number(v.getTime ? v.getTime() : v.toString()) : Number(v); return n > 1e17 ? Math.round(n / 1e6) : n > 1e14 ? Math.round(n / 1e3) : n > 1e11 ? n : n > 1e9 ? n * 1000 : 0; };
/* 往上找第一个能滚的 */
function scroller(node) { let pane = node; while (pane && pane !== document.body && !(pane.scrollHeight > pane.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(pane).overflowY))) pane = pane.parentElement; return pane && pane !== document.body ? pane : null; }
function toTop(pane) { if (!pane) return false; pane.scrollTop = /reverse/.test(getComputedStyle(pane).flexDirection) || pane.scrollTop < 0 ? -pane.scrollHeight : 0; pane.dispatchEvent(new Event('scroll', { bubbles: true })); return true; }
const place = node => { const r = node.getBoundingClientRect(); return r.top + r.height / 2; };

function press(node) {
  const r = node.getBoundingClientRect(), init = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) node.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, init));
}
const enter = node => ['keydown', 'keypress', 'keyup'].forEach(type => node.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true })));
const typed = box => !box ? '' : tidy('value' in box ? box.value : words(box));
function toEnd(box) {
  box.focus();
  if ('value' in box) { box.setSelectionRange(box.value.length, box.value.length); return; }
  const range = document.createRange(), selection = getSelection(); range.selectNodeContents(box); range.collapse(false); selection.removeAllRanges(); selection.addRange(range);
}
function wipe(box) {
  if (!typed(box)) return;
  box.focus();
  if ('value' in box) box.select(); else { const range = document.createRange(), selection = getSelection(); range.selectNodeContents(box); selection.removeAllRanges(); selection.addRange(range); }
  document.execCommand('delete');
}

function look() {
  const phase = site.phase(), out = { phase, url: location.href };
  if (phase !== 'ready') return out;
  out.me = site.me(); out.threads = site.threads(); out.folder = Boolean(site.inFolder?.());
  out.open = site.open();
  if (out.open) {
    out.messages = site.messages(Boolean(cmd.deep)).slice(-300);
    const box = site.box(); out.composer = { present: Boolean(box), text: typed(box) };
  }
  return out;
}

/* 消息里的图：页面自己解出来的（blob / data）直接画出来带走，别的只交地址 */
function picture() {
  const image = site.image(cmd.id); if (!image) return { reason: 'missing' };
  const src = image.currentSrc || image.src;
  if (!/^(blob|data):/.test(src)) return { src };
  if (!image.complete || !image.naturalWidth) return { reason: 'loading' };
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return { data: canvas.toDataURL('image/png') };
}

function run() {
  if (cmd.do === 'read') return look();
  if (cmd.do === 'login') return { ok: Boolean(site.login?.()) };
  if (site.phase() !== 'ready') return { ok: false, reason: 'not-ready' };
  if (cmd.do === 'open') { const row = site.row(cmd.id, cmd.title); if (!row) return { ok: false, reason: 'missing' }; row.scrollIntoView({ block: 'nearest' }); press(row); return { ok: true }; }
  if (cmd.do === 'folder') return { ok: Boolean(site.folder?.(cmd.into)) };
  if (cmd.do === 'older') return { ok: Boolean(site.older()) };
  if (cmd.do === 'more') { const pane = scroller(site.rows()[0]); if (!pane) return { ok: false }; const before = pane.scrollTop; pane.scrollTop = cmd.top ? 0 : before + pane.clientHeight * .85; pane.dispatchEvent(new Event('scroll', { bubbles: true })); return { ok: pane.scrollTop !== before }; }
  if (cmd.do === 'image') return picture();
  const box = site.box();
  if (!box) return { ok: false, reason: 'no-box' };
  /* 写和发之前都再认一次：现在开着的得是要找的那个人 */
  if (cmd.id && site.open()?.id !== cmd.id) return { ok: false, reason: 'moved' };
  if (cmd.do === 'write') { toEnd(box); document.execCommand('insertText', false, cmd.text); return { ok: true, text: typed(box) }; }
  if (cmd.do === 'wipe') { wipe(box); return { ok: true, text: typed(box) }; }
  if (cmd.do === 'submit') {
    if (typed(box).replace(/\s+/g, '') !== String(cmd.text).replace(/\s+/g, '')) return { ok: false, reason: 'changed', text: typed(box) };
    return { ok: Boolean(site.submit(box)) };
  }
  return { ok: false, reason: 'unknown' };
}
