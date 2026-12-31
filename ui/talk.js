'use strict';

/* 左页：和谁在聊、聊了什么。 */
window.CB.talk = app => {
  const { $, el, add, icon, button, iconButton, link, toast, empty, dateOf, when, errorText } = window.CB;
  const { rpc, sync, setState, getState, available, demo } = app;
  const histories = new Map(), stickers = new Map(), loading = new Set();

  function safeMedia(value) {
    if (typeof value !== 'string' || !value || value.length > 28 * 1024 * 1024) return '';
    if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(value)) return value;
    try {
      const url = new URL(value, location.href);
      if (url.username || url.password) return '';
      if (url.protocol === 'file:' && location.protocol === 'file:') return url.href;
      if (url.origin === location.origin && url.protocol === location.protocol && /\.(png|jpe?g|webp|gif|svg)(?:$|\?)/i.test(url.pathname)) return url.href;
    } catch { /* 不认识的地址就当没有图 */ }
    return '';
  }
  const safeAudio = url => url.length <= 20 * 1024 * 1024 && (/^data:audio\/(mpeg|mp3|wav|x-wav|ogg|webm|mp4|x-m4a|flac|x-flac|opus|aac);base64,[a-z0-9+/=\s]+$/i.test(url) || (location.protocol === 'file:' && /^file:\/\//i.test(url)));
  function kindOf(message) {
    if (message.kind === 'emoji' || message.emoji_md5) return 'emoji';
    if (['image', 'voice'].includes(message.kind)) return message.kind;
    if (message.transcript) return 'voice';
    if (message.image_description) return 'image';
    const asset = Array.isArray(message.media) && message.media.find(item => ['image', 'voice', 'audio'].includes(item.kind));
    if (asset) return asset.kind === 'image' ? 'image' : 'voice';
    const text = String(message.text || '');
    return /^\[(图片|image)\]$/i.test(text) ? 'image' : /^\[(语音|voice)\]/i.test(text) ? 'voice' : 'text';
  }
  const unavailable = result => result?.available === false || result?.success === false;

  // 图片、语音识别完，先把结果贴到当前这份对话上，等下一次状态来了再对齐
  function patchMessage(session, id, change) {
    const current = getState().current_session;
    if (current?.id === session.id) setState({ current_session: { ...current, messages: current.messages.map(m => m.id === id ? { ...m, ...change } : m) } });
  }
  async function recognize(message, session, voice) {
    const result = await rpc(voice ? 'transcribe_voice' : 'analyze_image', { session_id: session.id, message_id: message.id });
    if (unavailable(result)) throw new Error(result.message || result.reason || '这条识别不了');
    await sync();
    const text = voice ? result.transcript || result.text : result.description || result.image_description || result.text;
    if (text) patchMessage(session, message.id, { [voice ? 'transcript' : 'image_description']: text });
  }
  function picture(source, alt) {
    const image = el('img', 'message-image'); image.src = source; image.alt = alt; image.loading = 'lazy';
    image.addEventListener('error', () => image.replaceWith(add(el('div', 'media-blank'), icon('image', 24)))); return image;
  }
  function sticker(message, session) {
    const root = el('div', 'bubble media media-emoji'), key = message.emoji_md5 || message.id, cached = stickers.get(key);
    if (cached) { const image = el('img', 'sticker-image'); image.src = cached; image.alt = message.image_description || '表情'; root.append(image); }
    else {
      root.append(add(el('div', 'media-blank'), icon('image', 20)));
      if (cached !== null && !loading.has(key) && available() && !demo) {
        loading.add(key);
        rpc('load_media', { session_id: session.id, message_id: message.id }).then(result => {
          const url = result?.data_url || ''; stickers.set(key, /^data:image\/(png|jpeg|gif|webp);base64,/i.test(url) ? url : null); app.render(true);
        }).catch(() => stickers.set(key, null)).finally(() => loading.delete(key));
      }
    }
    if (message.image_description) root.append(el('p', 'caption', message.image_description));
    else root.append(add(el('div', 'media-row'), iconButton('识别表情', 'scan', () => recognize(message, session, false), { disabled: !available() })));
    return root;
  }
  function content(message, session) {
    const kind = kindOf(message);
    if (kind === 'text') return el('div', 'bubble', message.text || '');
    if (kind === 'emoji') return sticker(message, session);
    const load = async () => {
      const result = await rpc('load_media', { session_id: session.id, message_id: message.id, asset_id: message.asset_id || null });
      if (unavailable(result)) throw new Error(result.message || result.reason || '没有找到原文件');
      return result.media_url || result.data_url || result.url || result.asset?.data_url || result.asset?.media_url || '';
    };
    const root = el('div', `bubble media media-${kind}`);
    if (kind === 'image') {
      const source = safeMedia(message.media_url), blank = add(el('div', 'media-blank'), icon('image', 24)), holder = source ? picture(source, message.image_description || '图片') : blank;
      const row = add(el('div', 'media-row'),
        source ? null : iconButton('看图', 'eye', async () => { const url = safeMedia(await load()); if (!url) throw new Error('这张图打不开'); $('.message-image, .media-blank', root)?.replaceWith(picture(url, '图片')); }, { disabled: !available() }),
        iconButton(message.image_description ? '重新识图' : '识图', 'scan', () => recognize(message, session, false), { disabled: !available() }));
      return add(root, holder, message.image_description ? el('p', 'caption', message.image_description) : null, row);
    }
    const wave = el('div', 'wave'); wave.setAttribute('aria-hidden', 'true');
    const seed = String(message.id || ''); for (let i = 0; i < 22; i++) { const bar = el('i'); bar.style.height = `${5 + (Math.abs(Math.sin(i * 1.7 + seed.length) * Math.cos(i * .6)) * 15).toFixed(0) * 1}px`; wave.append(bar); }
    const line = add(el('div', 'voice-line'),
      iconButton('播放', 'play', async () => {
        const url = await load(); if (!safeAudio(url)) throw new Error('这段语音放不了');
        let audio = $('audio', root); if (!audio) { audio = el('audio', 'message-audio'); audio.controls = true; audio.setAttribute('aria-label', '语音'); audio.addEventListener('error', () => toast('这种语音格式放不了', 'error')); root.append(audio); }
        audio.src = url; audio.play().catch(() => {});
      }, { disabled: !available() }),
      wave, message.duration ? el('span', 'num', `${message.duration}″`) : null,
      iconButton(message.transcript ? '重新转文字' : '转文字', 'scan', () => recognize(message, session, true), { disabled: !available() }));
    return add(root, line, message.transcript ? el('p', 'caption', message.transcript) : null);
  }

  function historyLine(session) {
    const meta = session.context_window;
    if (meta?.complete && meta.source === 'wechat_db') return el('div', 'history-line', meta.mode === 'latest' ? `最近 ${meta.message_count} 条` : '近 7 天');
    if (['ocr', 'manual'].includes(session.source)) return null;
    if (session.loading) return el('div', 'history-line', '正在读');
    if (app.sites.is(session.source) && session.messages?.every(m => m.preview)) return null;
    const data = histories.get(session.id) || { cursor: session.next_cursor ?? null, more: session.has_more !== false };
    if (!data.more) return el('div', 'history-line', '最早一条');
    return button('更早的消息', null, async () => {
      const result = await rpc('load_session_messages', { session_id: session.id, cursor: data.cursor, limit: 30 });
      data.cursor = result.next_cursor ?? null; data.more = Boolean(result.has_more && data.cursor !== null); histories.set(session.id, data);
      await sync();
      const current = getState().current_session, older = result.messages || result.items || [];
      if (older.length) {
        const unique = new Map();
        for (const m of [...older, ...(data.messages || []), ...(session.messages || []), ...(current?.id === session.id ? current.messages || [] : [])]) if (m.id !== undefined && m.id !== null) unique.set(m.id, m);
        data.messages = [...unique.values()];
        if (current?.id === session.id) setState({ current_session: { ...current, messages: data.messages, next_cursor: data.cursor, has_more: data.more } });
      } else if (result.available === false) toast(result.message || '没有更早的记录');
      app.render(true);
    }, { cls: 'btn-sm btn-ghost timeline-more' });
  }
  /* 往上翻出来的旧消息只在界面这边留着，新状态来了要并回去 */
  function reconcile(snapshot) {
    if (snapshot.current_session === null && Array.isArray(snapshot.sessions) && !snapshot.sessions.length) histories.clear();
    const current = snapshot.current_session, loaded = current ? histories.get(current.id) : null;
    if (!loaded?.messages?.length || ['ocr', 'manual'].includes(current.source)) return snapshot;
    const merged = new Map();
    for (const m of [...loaded.messages.filter(old => !old.preview), ...(current.messages || [])]) if (m.id !== undefined && m.id !== null) merged.set(m.id, m);
    loaded.messages = [...merged.values()];
    return { ...snapshot, current_session: { ...current, messages: loaded.messages, next_cursor: loaded.cursor, has_more: loaded.more } };
  }

  const view = window.CB.timeline({
    available, historyControl: historyLine,
    emptyState: session => session?.loading ? add(el('div', 'ghost-lines'), el('div', 'skeleton'), el('div', 'skeleton'), el('div', 'skeleton')) : empty(app.live() ? '在等新消息' : '还没有打开会话', button('选会话', 'people', () => app.catalog.open(), { cls: 'btn-primary', disabled: !available() })),
    // 隔了十分钟以上才写一次时刻
    dayLine: (message, before) => { const at = dateOf(message.timestamp), last = before && dateOf(before.timestamp); return at && (!last || at - last > 600000) ? when(message.timestamp) : ''; },
    messageNode: (message, session, { first, last }) => {
      const mine = message.side === 'me', node = el('article', `message ${mine ? 'me' : 'other'}${first ? ' first' : ''}`);
      node.dataset.messageId = message.id; node.title = when(message.timestamp);
      const name = message.sender_name || message.sender || '';
      return add(node, first && !mine && name && name !== session.title ? el('span', 'sender', name) : null, content(message, session),
        last && app.sites.is(session.source) ? link('读全文', 'eye', () => rpc('select_session', { session_id: session.id }), { cls: 'read-all', disabled: !available() || Boolean(session.loading) }) : null);   // 会话列表上只有这一句
    },
  });

  function switcher(current) {
    const state = getState(), meta = (state.analysis?.session_id === current?.id ? state.analysis?.context_window : null) || current?.context_window;
    const count = meta?.message_count ?? current?.messages?.length ?? 0;
    const b = add(el('button', 'session-switch'), add(el('span', 'avatar', current?.title?.slice(0, 1) || '·'), app.sites.mark(current?.source)),
      add(el('span', 'who'), add(el('span', 'who-name'), el('span', '', current?.title || '选会话'), icon('down', 13)),
        current ? el('span', 'who-sub', `${app.sites.is(current.source) ? `${app.sites.nameOf(current.source)} · ` : ''}${meta && meta.mode !== 'latest' ? '近 7 天 · ' : ''}${count} 条`) : null));
    b.type = 'button'; b.title = '换会话 Ctrl K'; b.disabled = !available(); b.addEventListener('click', () => app.catalog.open()); return b;
  }
  function goal(current) {
    if (!current?.id || current.source === 'manual') return null;
    const n = getState().memory_count || 0, text = getState().session_profile?.goal || '';
    const b = link(text || '目的与记忆', text ? 'goal' : null, () => app.people.openMemory(current), { cls: text ? 'on' : '', disabled: !available(), title: '目的与记忆' });
    if (n && !text) b.append(el('span', 'num', n)); return b;
  }
  let headKey = null;
  function render(leaf, force) {
    const current = getState().current_session;
    if (!leaf.firstChild) add(leaf, el('header', 'talk-head'), Object.assign(el('div', 'timeline')));
    const head = $('.talk-head', leaf), list = $('.timeline', leaf), state = getState();
    list.setAttribute('role', 'log'); list.setAttribute('aria-label', '聊天记录');
    const key = JSON.stringify([current?.id, current?.title, current?.source, current?.active, current?.loading, current?.messages?.length, state.analysis?.context_window, current?.context_window, state.memory_count, state.session_profile, state.auto_reply, available()]);
    if (force || key !== headKey) { headKey = key; head.hidden = !current; head.replaceChildren(switcher(current), add(el('div', 'talk-tools'), goal(current), app.auto.switcher(current))); }
    leaf.closest('.book')?.classList.toggle('blank', !current);
    view.update(list, current, force);
    if (current?.highlight_message_id != null) requestAnimationFrame(() => $('.message-hit', list)?.scrollIntoView({ block: 'center' }));
  }
  return { render, reconcile, switcher, safeMedia, kindOf };
};
