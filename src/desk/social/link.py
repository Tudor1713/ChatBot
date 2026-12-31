"""控制器这一侧：三个站的会话怎么进来、怎么出去。混进 Controller 用，不单独成对象。

微信那条线用 live_id 和 status['capture'] 记着「现在读的是谁、读得顺不顺」，
这里一概不动它们；每个站自己的状态在 snapshot()['social'] 里。
"""
from __future__ import annotations

import time

from .feed import message_id
from .sites import SITES, is_social, site_of

FRESH = 300         # 超过五分钟的算补上来的旧消息，不提醒也不自动回
NEEDS = {'login': '{}要重新登录', 'verify': '{}要你做个验证', 'passcode': '{}要输入聊天密码', 'off': '{}没有连上'}


class SocialLink:
    social = None
    social_open = None          # 我亲手点开的那个会话；切走了就不再替我读
    social_next = None          # 读完全文接着就要分析的会话
    social_loading = frozenset()

    def attach_social(self, hub):
        self.social = hub
        self.social_loading = set()
        hub.watch = self._social_watch
        hub.event.connect(self._on_social)
        hub.stateChanged.connect(self._on_social_state)
        self.social_states = {}
        hub.configure(self._social_sites(), self.store.config['social_read'])

    def _social_sites(self):
        return [name for name in str(self.store.config.get('social_sites') or '').split(',') if name in SITES]

    def _social_watch(self):
        if not self.auto_policy['enabled'] or self.auto_paused:
            return set()
        return {item['session_id'] for item in self.auto_allowlist if is_social(item.get('source'))}

    def _social_public(self):
        return self.social.status() if self.social else []

    def _social_look(self):
        if self.social:
            self.social.viewing = self.current_id if self.current_id == self.social_open else None

    def _social_listed(self):
        """自动回复名单里用到的那几个站，各自的状态。"""
        used = {item.get('source') for item in self.auto_allowlist if is_social(item.get('source'))}
        return [item for item in self._social_public() if item['id'] in used]

    def _social_trouble(self):
        for item in self._social_listed():
            if item['state'] in NEEDS:
                return NEEDS[item['state']].format(SITES[item['id']].label)
            if item['state'] == 'error':
                return SITES[item['id']].label + item['detail']
        return ''

    def _social_usable(self):
        return any(item['state'] not in NEEDS for item in self._social_listed())

    def _wechat_listed(self):
        return any(not is_social(item.get('source')) for item in self.auto_allowlist)

    def _saved_social_target(self, sid):
        """名单存着的平台会话；刚启动时目录还没读到，按存的认。"""
        saved = next((item for item in self.auto_allowlist if item['session_id'] == sid and is_social(item.get('source'))), None)
        return {'id': sid, 'title': saved.get('title'), 'type': saved.get('type'), 'source': saved['source']} if saved else None

    def _target_live(self, source, sid):
        """这个会话现在能不能写进去。"""
        if is_social(source):
            return bool(self.social and not self.paused_by_user and self.social.live(sid))
        return self.status['capture'] == 'live' and (source == 'wechat_db' or sid == self.live_id)

    # ---- 进来 -------------------------------------------------------------------
    def _on_social_state(self):
        if self.closed or not self.social:
            return
        for item in self.social.status():
            before, self.social_states[item['id']] = self.social_states.get(item['id']), item['state']
            if before == 'live' and item['state'] in ('login', 'verify', 'passcode'):
                self.toast.emit(NEEDS[item['state']].format(SITES[item['id']].label), 'error')
        self.emit()

    def _on_social(self, kind, data):
        if self.closed or self.paused_by_user or not self.social:
            return
        if kind == 'catalog':
            self._remember_catalog([self._catalog_item(item) for item in self.social.sessions(data['source'])])
            self.emit()
        elif kind == 'touched':
            self._drop_waiting(data['session_id'], '你已在别处看过或回过')
            self.emit()
        elif kind == 'messages' and data.get('messages'):
            self._take_social(data)

    def _take_social(self, data):
        sid, now = data['session_id'], time.time()
        historical = bool(data.get('historical')) or now - data.get('observed_at', now) > FRESH
        session = self.sessions.setdefault(sid, {'id': sid, 'title': data['title'], 'source': data['source'],
                                                 'messages': [], 'updated': now})
        session.update(title=data['title'] or session['title'], type=data['type'], source=data['source'])
        if not data.get('preview'):
            session['messages'] = [m for m in session['messages'] if not m.get('preview')]
        if not historical and (self.current_id is None or self.follow_live):
            self.current_id = sid
        self._merge_messages(sid, session, {**data, 'historical': historical}, historical)
        self._sync_hub()
        self.emit()

    def _open_social(self, sid):
        """点开看全文。先切过去，读到了再补上；这一步会让对方看到已读。"""
        with self.catalog_lock:
            meta = dict(self.catalog_items.get(sid) or {})
        if sid not in self.sessions:
            if not meta:
                raise ValueError('会话目录已过期，请重新打开会话选择窗口。')
            self.sessions[sid] = {'id': sid, 'title': meta.get('title') or '未命名会话', 'source': site_of(sid),
                                  'type': meta.get('type') or 'private', 'messages': [], 'updated': time.time()}
        self.current_id, self.follow_live = sid, False
        if self._target_live(site_of(sid), sid) or not self.sessions[sid]['messages']:
            self.social_open = sid
            if sid not in self.social_loading:
                self.social_loading.add(sid)
                future = self.pool.submit(self._session_page_task, self.store.full_config(), sid, None, 40)
                future.add_done_callback(lambda done: self._emit_session_done(sid, 'social', done))
        self.emit()
        return self.snapshot()

    def _read_first(self, sid):
        """要分析的会话手里只有列表上那一句：先点开读全文，读完接着分析。"""
        if not any(m.get('preview') for m in self.sessions[sid]['messages']) or not self._target_live(site_of(sid), sid):
            return False
        self.social_next = sid
        self._open_social(sid)
        return True

    def _social_loaded(self, sid, page, error):
        self.social_loading.discard(sid)
        session = self.sessions.get(sid)
        if session is None:
            return
        if error:
            self.toast.emit(error, 'error')
        else:
            kept = {m['id']: m for m in session['messages'] if not m.get('preview')}
            merged = {**{m['id']: m for m in page.get('items', [])}, **kept}
            session['messages'] = sorted(merged.values(), key=lambda m: (m.get('timestamp') or 0, m['id']))[-500:]
            session.update(next_cursor=page.get('next_cursor'), has_more=bool(page.get('has_more')), updated=time.time())
            self._absorb_stickers(sid, session['messages'])
            self.store.save_history([s for s in self.sessions.values() if s.get('source') != 'import'])
        if self.social_next == sid:
            self.social_next = None
            if session['messages']:
                self.pending, self.pending_manual = sid, True
                self._run_pending()
        self._sync_hub()
        self.emit()

    def _social_page_task(self, sid, cursor, limit):
        """before 就是那一页最早一条的编号，不会过期。"""
        if not self.social:
            raise ValueError('内置浏览器没有启动。')
        page = self.social.ask(sid, 'open', before=str(cursor) if cursor else None, limit=min(60, int(limit))).result(timeout=60)
        items = page['items']
        following = items[0]['id'] if page['more'] and items else None
        return {'items': items, 'next_cursor': following, 'has_more': bool(following), 'source': site_of(sid),
                'available': True, 'scope': 'social_history', 'order': 'chronological', 'direction': 'older'}

    @staticmethod
    def _keep_order(older, existing):
        """翻上来的旧消息没有准确时间时，也得排在已有的前面。"""
        have = {m.get('id') for m in existing}
        first = min((m.get('timestamp') or 0 for m in existing), default=0)
        older = [m for m in older if m.get('id') not in have]
        if first and older and (older[-1].get('timestamp') or 0) >= first:
            for index, message in enumerate(reversed(older), 1):
                message['timestamp'] = min(message.get('timestamp') or first, first - index * .001)
        return older

    # ---- 会话目录 ----------------------------------------------------------------
    def _social_rows(self, query, source='all'):
        rows = [self._catalog_item({**row, 'updated': row['timestamp']}) for row in (self.social.sessions(source) if self.social else [])
                if query.casefold() in row['title'].casefold()]
        return sorted(rows, key=lambda row: row['updated'], reverse=True)

    def _social_catalog_page(self, query, cursor, limit, source):
        rows = self._social_rows(query, source)
        offset = self._read_catalog_cursor(cursor, source, query)['offset'] if cursor else 0
        following = self._catalog_cursor({'source': source, 'query': query, 'offset': offset + limit}) if offset + limit < len(rows) else None
        state = next((item for item in self._social_public() if item['id'] == source), {'state': 'off'})
        words = {**NEEDS, 'connecting': '正在连{}', 'error': '{}' + str(state.get('detail') or ''), 'paused': '{}已暂停'}
        warning = words[state['state']].format(SITES[source].label) if state['state'] in words else None
        return {'items': rows[offset:offset + limit], 'next_cursor': following, 'has_more': bool(following), 'source': source,
                'scope': 'all_available', 'available': not warning, 'warning': warning, 'detail': warning or '', 'total': len(rows)}

    def _mixes_social(self, cursor):
        if cursor:
            with self.catalog_lock:
                entry = self.catalog_cursors.get(str(cursor))
            return bool(entry and entry[1]['source'] == 'all+social')
        return bool(self.social and self.social.sessions())

    def _with_social(self, load, query, cursor, limit):
        """「全部」：两边都按时间排好了，谁新先放谁。"""
        state = self._read_catalog_cursor(cursor, 'all+social', query) if cursor else {
            'source': 'all+social', 'query': query, 'inner': None, 'more': True, 'buffer': [], 'shown': []}
        rows, shown, output, page = self._social_rows(query), set(state['shown']), [], {}
        ours = {row['id'] for row in rows}
        rows = [row for row in rows if row['id'] not in shown]

        def at(item):
            value = item.get('updated') or 0
            value = float(value) if isinstance(value, (int, float)) else 0
            return value / 1000 if value > 1e11 else value
        while len(output) < limit:
            if not state['buffer'] and state['more']:
                page = load(state['inner'])
                state['buffer'] = [item for item in page.get('items') or [] if item['id'] not in ours]
                state['inner'], state['more'] = page.get('next_cursor'), bool(page.get('has_more'))
                if not state['buffer'] and state['more']:
                    continue
            if not state['buffer'] and not rows:
                break
            pick = rows if rows and (not state['buffer'] or at(rows[0]) >= at(state['buffer'][0])) else state['buffer']
            item = pick.pop(0)
            output.append(item)
            if pick is rows:
                state['shown'].append(item['id'])
        more = bool(rows or state['buffer'] or state['more'])
        result = {'items': output, 'next_cursor': self._catalog_cursor(state) if more else None, 'has_more': more, 'source': 'mixed',
                  'scope': 'all_available', 'available': True, 'warning': None, 'detail': '', 'total_loaded': len(output)}
        self._remember_catalog(output)
        return result

    # ---- 出去 -------------------------------------------------------------------
    def _social_fill(self, sid, text):
        if not self.social:
            raise ValueError('内置浏览器没有启动。')
        self.social_open = sid
        return self.social.ask(sid, 'fill', text=text)

    def _social_media(self, sid, mid, sticker=None):
        """工作线程里调：取这条消息里的图。"""
        from .images import fetch, unpack
        site = site_of(sid)
        kind = next((m.get('kind') for m in self.sessions.get(sid, {}).get('messages', []) if m.get('id') == mid), None)
        if kind not in ('image', 'emoji'):
            return {'status': 'unavailable', 'reason': f'这段语音要在{SITES[site].label}里听'}
        try:
            got = self.social.ask(sid, 'image', message=mid[len(message_id(site, '')):]).result(timeout=50)
            data, mime = unpack(got['data']) if got.get('data') else fetch(site, got['src'])
        except Exception as exc:
            return {'status': 'unavailable', 'reason': self.safe_error(exc)}
        return {'status': 'ok', 'kind': 'image', 'mime_type': mime, 'data': data,
                **({'source': 'wechat_sticker', 'sticker': sticker} if sticker else {'source': 'user_selected'})}

    # ---- 界面要的几件事 --------------------------------------------------------------
    def _social_request(self, method, params):
        if not self.social:
            raise ValueError('内置浏览器没有启动。')
        name = str(params.get('id') or '')
        if method == 'social_hide':
            self.social.hide()
            return {'success': True}
        if method == 'social_set':
            self.store.set_social(read=params.get('read') is True)
            self.social.read_all = self.store.config['social_read']
            self.emit()
            return {'success': True}
        if name not in SITES:
            raise ValueError('没有这个平台。')
        if method == 'social_connect':
            self.store.set_social(sites=[*self._social_sites(), name])
            self.paused_by_user = False
            self.social.configure(self._social_sites(), self.store.config['social_read'])
            self.social.start()
        elif method == 'social_retry':
            self.paused_by_user = False
            self.social.start()
            self.social.retry(name)
        elif method == 'social_forget':
            self._forget_site(name)
        elif method == 'social_show':
            rect = params.get('rect')
            if not isinstance(rect, list) or len(rect) != 4 or not all(isinstance(v, (int, float)) and -100 <= v <= 10000 for v in rect):
                raise ValueError('位置无效。')
            return {'success': self.social.show(name, rect)}
        else:
            raise ValueError('此操作暂不支持。')
        self.emit()
        return {'success': True}

    def _forget_site(self, name):
        """退出登录：浏览器里的登录、这个站的会话和自动回复名单一起清掉。"""
        if any(item.get('source') == name for item in self.auto_allowlist):
            self._cancel_auto_work()
            self.auto_allowlist = [item for item in self.auto_allowlist if item.get('source') != name]
            self.auto_policy['session_ids'] = [item['session_id'] for item in self.auto_allowlist]
            if not self.auto_allowlist:
                self.auto_policy['enabled'] = False
            self._save_auto_state()
        self.store.set_social(sites=[site for site in self._social_sites() if site != name])
        self.social.sign_out(name)
        self.social.configure(self._social_sites(), self.store.config['social_read'])
        for sid in [sid for sid, session in self.sessions.items() if session.get('source') == name]:
            for box in (self.sessions, self.results, self.result_fingerprints, self.analysis_due):
                box.pop(sid, None)
        with self.catalog_lock:
            for sid in [sid for sid, item in self.catalog_items.items() if item.get('source') == name]:
                self.catalog_items.pop(sid, None)
        if site_of(self.current_id) == name:
            self.current_id = self.live_id if self.live_id in self.sessions else next(iter(self.sessions), None)
        self.store.save_history([s for s in self.sessions.values() if s.get('source') != 'import'])
        self._sync_hub()
