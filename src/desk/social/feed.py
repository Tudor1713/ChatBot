"""两次快照之间发生了什么。不碰浏览器，只认脚本交回来的那份快照。

会话列表里那一句预览能看到新消息，而且不会让对方看到「已读」；点开会话才会。
所以默认只凭预览说话（记成 preview: 开头的临时消息），真正读到全文后再换掉。
"""
from __future__ import annotations

import hashlib
import re
from collections import OrderedDict

from .clock import parse, stamp
from .sites import session_id

PREVIEW = 'preview:'
SEEN = 800                  # 每个会话记住多少条已经收下的
QUIET = ('text', 'video')   # 这几类直接用文字说明就够


def message_id(site, raw):
    return f'{site}-{raw}'


def picture_key(src):
    """同一张表情每次给的地址只有签名不同，路径不变。"""
    return hashlib.md5(re.split(r'[?#]', str(src))[0].encode()).hexdigest()


def outward(site, thread, title, rows, me='', group=False):
    """站内消息 → ChatBot 的消息。系统提示和没发出去的不收。"""
    result = []
    for row in rows:
        if row.get('failed') or row.get('side') not in ('me', 'other') or not row.get('id') or not row.get('text'):
            continue
        mine, kind = row['side'] == 'me', row.get('kind') or 'text'
        message = {'id': message_id(site, row['id']), 'side': row['side'], 'text': str(row['text'])[:16000],
                   'sender': '我' if mine else row.get('sender') or ('' if group else title),
                   'timestamp': row['timestamp'], 'source': site, 'media': []}
        if kind not in QUIET:
            message['kind'] = kind
        if kind == 'emoji' and re.match(r'https://', str(row.get('src') or '')):
            message['emoji'] = {'md5': picture_key(row['src']), 'urls': [row['src']], 'site': site,
                                'session_id': session_id(site, thread), 'message_id': message['id']}
        if group and me and not mine and f'@{me}' in message['text']:
            message['directed_to_me'] = True
        result.append(message)
    return result


class Feed:
    def __init__(self, site):
        self.site = site
        self.me = ''
        self.since = None           # 第一次看到会话列表的时间；在这之前的未读不算新消息
        self.rows = OrderedDict()   # 会话 id → 最近一次看到的那一行
        self.seen = {}              # 会话 id → 收下过的消息 id
        self.last = {}              # 会话 id → 收下的最后一条的时间
        self.fresh = {}             # 会话 id → 列表上看到、还没读全文的新消息条数
        self.peek = False           # 陌生人消息那一栏动了，要点进去看
        self.holding = None         # 正在点开的会话：角标先没了，消息还没读到，条数先留着
        self.opened = None          # 上一次读的是哪个会话
        self.entered = {}           # 会话 id → 第一次读到它的时间

    # ---- 会话列表 -----------------------------------------------------------------
    def _row_time(self, row, now):
        return parse(row.get('time'), now)

    def _newer(self, old, row, now):
        """预览文字没变时，靠时间判断是不是又发了一遍同样的话。"""
        text, value = str(row.get('time') or ''), self._row_time(row, now)
        if value is None or old.get('at') is None or re.search(r'小时|天|周|\d\s*[hdw]\b', text) or not re.search(r'\d[:：]\d|刚|now|分|m$', text):
            return False
        return value > old['at'] + 90

    def list(self, snap, now):
        """收下会话列表，返回 (列表变没变, 有新来信的会话, 我在别处动过的会话)。"""
        if self.since is None:
            baseline, self.since = True, now
        else:
            baseline = False
        me = snap.get('me') or {}
        self.me = me.get('name') or self.me
        news, touched, changed = [], [], False
        inside = bool(snap.get('folder'))
        opened = (snap.get('open') or {}).get('id')
        for raw in snap.get('threads') or []:
            ident = str(raw.get('id') or '')
            if not ident:
                continue
            row = {**raw, 'id': ident, 'title': str(raw.get('title') or '').strip() or '未命名会话',
                   'preview': str(raw.get('preview') or '')[:2000], 'unread': int(raw.get('unread') or 0),
                   'stranger': inside, 'at': self._row_time(raw, now)}
            old = self.rows.get(ident)
            if row.get('folder'):
                if not baseline and row['unread'] and (not old or row['preview'] != old['preview'] or row['unread'] > old['unread']):
                    self.peek = True
                self.rows[ident] = row
                continue
            if row.get('draft') and old:                    # 列表上显示的是我没发出去的草稿
                row = {**old, 'unread': row['unread'], 'active': row.get('active'), 'draft': True}
            if old is None:
                changed = True
                fresh = not baseline and row['unread'] and (row['at'] is None or row['at'] >= self.since - 180)
                extra = row['unread'] if fresh else 0
            else:
                moved = row['preview'] != old['preview'] or self._newer(old, row, now)
                if not moved and row['unread'] <= old['unread']:
                    row['at'] = old['at'] if old['at'] is not None else row['at']
                changed = changed or moved or row['unread'] != old['unread'] or row['title'] != old['title']
                extra = 0
                if row.get('mine') or ident == opened:
                    pass                                    # 我发的；或者正开着，消息直接从对话里读
                elif row['unread'] and (moved or row['unread'] > old['unread']):
                    extra = max(1, row['unread'] - old['unread'])
                if moved and not extra and ident != opened and not row['unread']:
                    touched.append(row)
            self.rows[ident] = row
            self.rows.move_to_end(ident)
            if extra and not row.get('mine'):
                self.fresh[ident] = min(50, self.fresh.get(ident, 0) + extra)
                news.append(row)
            elif not row['unread'] and ident not in (opened, self.holding):
                self.fresh.pop(ident, None)
        return changed, news, touched

    def preview(self, row, now):
        """列表上那句话先当成一条临时消息。同一句再看到一次还是同一个编号。"""
        text, sender = row['preview'], '' if row.get('group') else row['title']
        if row.get('group'):
            head, mark, tail = text.partition('：') if '：' in text[:24] else text.partition(':')
            if mark and 0 < len(head) <= 24 and tail.strip():
                sender, text = head.strip(), tail.strip()
        if not text:
            return None
        at = max(min(row['at'] or now, now), self.last.get(row['id'], 0) + .001)
        digest = hashlib.sha256(f"{row['id']}|{text}|{row['unread']}|{int((row['at'] or now) // 60)}".encode()).hexdigest()[:24]
        self.last[row['id']] = at
        message = {'id': PREVIEW + digest, 'side': 'other', 'sender': sender, 'text': text, 'timestamp': round(at, 3),
                   'source': self.site, 'media': [], 'preview': True}
        if row.get('group') and self.me and f'@{self.me}' in text:
            message['directed_to_me'] = True
        return message

    # ---- 开着的那个会话 ------------------------------------------------------------
    def talk(self, snap, now, title=None):
        """收下当前开着的对话，返回 {id, title, group, history, live}；没有新东西时两个列表都是空的。"""
        opened = snap.get('open')
        if not opened or not opened.get('id'):
            return None
        ident = str(opened['id'])
        row = self.rows.get(ident) or {}
        name = str(opened.get('title') or '').strip() or row.get('title') or title or '未命名会话'
        group = bool(opened['group'] if opened.get('group') is not None else row.get('group'))
        messages = [dict(m) for m in snap.get('messages') or [] if m.get('id')]
        if self.opened not in (None, ident) and any(m['id'] in self.seen.get(self.opened, ()) for m in messages):
            return None             # 名字换了，右边还是上一个人的消息
        self.opened = ident
        known = self.seen.get(ident)
        first = known is None
        known = known if known is not None else OrderedDict()
        fresh = [m for m in messages if m['id'] not in known]
        result = {'id': ident, 'title': name, 'group': group, 'first': first, 'history': [], 'live': []}
        if not fresh:
            if messages and first:
                self.seen[ident] = known
            return result
        meets = [i for i, m in enumerate(messages) if m['id'] in known]
        if meets:
            older, newer = messages[:meets[0]], messages[meets[-1] + 1:]
            stamp(newer, now, floor=self.last.get(ident, 0))
            limit = messages[meets[0]].get('stamp') or None
            stamp(older, now, tail=(limit / 1000 if limit else self.last.get(ident, now)) - 1)
            history, live = older, newer
            if now - self.entered.get(ident, 0) < 15:       # 刚点开时消息是一批批补上来的，旧的那些不算新来信
                while live and live[0].get('time_exact') and live[0]['timestamp'] < now - 180:
                    history = history + [live.pop(0)]
        else:
            self.entered[ident] = now
            stamp(messages, now, tail=row.get('at') or now)
            waiting = self.fresh.get(ident, 0)
            cut = len(messages)
            while waiting and cut and (messages[cut - 1].get('side') != 'me' or messages[cut - 1].get('failed')):   # 我没发出去的那条不算回过
                cut -= 1
                waiting -= messages[cut].get('side') == 'other'
            history, live = messages[:cut], messages[cut:]
        for message in messages:
            known[message['id']] = True
        while len(known) > SEEN:
            known.popitem(last=False)
        self.seen[ident] = known
        if messages[-1].get('timestamp'):
            self.last[ident] = max(self.last.get(ident, 0), messages[-1]['timestamp'])
        self.fresh.pop(ident, None)
        result['history'] = outward(self.site, ident, name, history, self.me, group)
        result['live'] = outward(self.site, ident, name, live, self.me, group)
        return result

    def unseen(self, snap):
        known = self.seen.get(str((snap.get('open') or {}).get('id') or ''), ())
        return any(m.get('id') not in known for m in snap.get('messages') or [])

    def switched(self, snap, thread):
        """右边已经是 thread 的对话了吗：名字对上，而且消息不是上一个人的。"""
        if str((snap.get('open') or {}).get('id') or '') != thread:
            return False
        before = self.seen.get(self.opened, ()) if self.opened != thread else ()
        return not any(m.get('id') in before for m in snap.get('messages') or [])

    def page(self, snap, now, before=None, limit=40):
        """用户翻看用：当前对话里 before 之前（没给就是最后）的一页，按时间正序。"""
        opened = snap.get('open') or {}
        ident = str(opened.get('id') or '')
        row = self.rows.get(ident) or {}
        group = bool(opened['group'] if opened.get('group') is not None else row.get('group'))
        messages = [dict(m) for m in snap.get('messages') or [] if m.get('id')]
        stamp(messages, now, tail=row.get('at') or now)
        items = outward(self.site, ident, str(opened.get('title') or '') or row.get('title') or '', messages, self.me, group)
        if before:
            index = next((i for i, m in enumerate(items) if m['id'] == before), len(items))
            items = items[:index]
        return items[-limit:], len(items) > limit

    def forget(self):
        self.__init__(self.site)
