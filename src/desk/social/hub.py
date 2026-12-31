"""三个站的调度。每站一个 Station：定时读一眼页面，把打开、填写、发送这些事一件一件排着做。

对外发的事件和 CaptureService 是同一种样子，控制器不用知道消息是从网页来的。
所有页面操作都在界面线程；工作线程用 ask() 拿一个 Future 等着。
"""
from __future__ import annotations

import re
import shutil
import threading
import time
from collections import deque
from concurrent.futures import Future
from pathlib import Path

from PySide6.QtCore import QObject, QRect, QTimer, Signal

from .errors import Moved, SocialError
from .feed import Feed, message_id
from .scripts import build, unpack
from .sites import SITES, host_in, session_id, site_of, thread_of, thread_url

POLL = 1500             # 多久看一眼页面
LINGER = 25             # 会话没人看了，过多少秒退回收件箱（不然新消息一来就成了「已读」）
REFRESH = 4 * 3600      # 页面开太久就重开一次，免得越占越多
CONFIRM = 10            # 点了发送后，最多等多少秒看它出现在对话里


def squeeze(text):
    return re.sub(r'[\s\u200b-\u200d\u2060\ufeff]+', '', str(text or ''))


class _Job:
    def __init__(self, name, steps, future, limit):
        self.name, self.steps, self.future, self.limit = name, steps, future, limit
        self.token, self.deadline = 0, 0.0


class Station(QObject):
    def __init__(self, hub, site, directory: Path):
        super().__init__(hub)
        self.hub, self.site, self.directory = hub, site, directory
        self.feed = Feed(site.id)
        self.view = None
        self.state, self.detail = 'connecting', ''
        self.jobs, self.job, self.wanted = deque(), None, set()
        self.loading, self.loaded_at, self.stuck_since, self.retries, self.retry_at = False, 0.0, None, 0, 0.0
        self.docked, self.asked, self.used_at, self.filled, self.prompted = False, None, 0.0, {}, False
        self.timer = QTimer(self)
        self.timer.setInterval(POLL)
        self.timer.timeout.connect(self._tick)

    # ---- 开关 -------------------------------------------------------------------
    def start(self):
        if self.view is None:
            self.view = self.hub.make_view(self.site, self.directory)
            self.view.loadStarted.connect(self._load_started)
            self.view.loadFinished.connect(self._load_finished)
            self.view.crashed.connect(lambda: self._broken('页面停住了，正在重开'))
            self._set('connecting')
            self._inbox()
        elif self.state == 'paused':
            self._set('connecting')
        self.timer.start()

    def pause(self):
        self.timer.stop()
        self._drop('已经暂停')
        self._set('paused')

    def close(self):
        self.timer.stop()
        self._drop('已经关闭')
        view, self.view = self.view, None
        if view is not None:
            view.destroy_all()

    def _set(self, state, detail=''):
        if (state, detail) != (self.state, self.detail):
            self.state, self.detail = state, detail
            self.hub.changed(self.site.id)

    # ---- 页面 -------------------------------------------------------------------
    def _inbox(self):
        self.asked = None
        self._go(self.site.inbox)

    def _go(self, url):
        self.loading, self.loaded_at = True, time.time()
        self.view.go(url)

    def _load_started(self):
        self.loading = True

    def _load_finished(self, ok):
        self.loading = False
        if not ok and self.state in ('connecting', 'live', 'error'):
            self._broken('打不开，看看网络')
        elif self.job and getattr(self.job, 'awaiting', False):
            self.job.awaiting = False
            self._resume(self.job, self.job.token, None)

    def _broken(self, why):
        self.retries += 1
        self.retry_at = time.time() + min(120, 8 * 2 ** min(self.retries, 4))
        self.loading = False
        self._drop(f'{self.site.label}{why}')
        self._set('error', why)

    # ---- 一件一件地做 --------------------------------------------------------------
    def submit(self, name, steps, future=None, limit=45):
        future = future or Future()
        self.jobs.append(_Job(name, steps, future, limit))
        QTimer.singleShot(0, self, self._next)
        return future

    def _drop(self, why):
        waiting = ([self.job] if self.job else []) + list(self.jobs)
        self.job = None
        self.jobs.clear()
        self.wanted.clear()
        self.feed.holding = None
        for job in waiting:
            try:
                job.steps.close()
            except ValueError:          # 就是它自己走到一半发现页面坏了，让它走完这一步
                pass
            if not job.future.done():
                job.future.set_exception(SocialError(why))

    def _next(self):
        if self.job is None and self.jobs and self.view is not None:
            self.job = self.jobs.popleft()
            self.job.deadline = time.monotonic() + self.job.limit
            self._step(self.job)

    def _step(self, job, value=None):
        job.token += 1
        try:
            if time.monotonic() > job.deadline:
                order = job.steps.throw(SocialError(f'{self.site.label}反应太慢，这次没做成'))
            else:
                order = job.steps.send(value)
        except StopIteration as done:
            return self._finish(job, done.value)
        except Exception as exc:
            return self._finish(job, error=exc)
        if job is not self.job or self.view is None:
            job.steps.close()
            return
        kind, detail, token = order[0], order[1], job.token
        if kind == 'wait':
            QTimer.singleShot(detail, self, lambda: self._resume(job, token, None))
        elif kind == 'js':
            self.view.page().runJavaScript(build(self.site.id, detail), 0, lambda raw: self._resume(job, token, unpack(raw)))
            QTimer.singleShot(8000, self, lambda: self._resume(job, token, {'phase': 'loading', 'error': 'timeout'}))
        elif kind == 'load':
            job.awaiting = True
            self._go(detail)
            QTimer.singleShot(25000, self, lambda: self._resume(job, token, None))

    def _resume(self, job, token, value):
        if job is self.job and token == job.token:
            self._step(job, value)

    def _finish(self, job, value=None, error=None):
        if job is self.job:
            self.job = None
        if not job.future.done():
            job.future.set_exception(error) if error else job.future.set_result(value)
        QTimer.singleShot(0, self, self._next)

    # ---- 读 ---------------------------------------------------------------------
    def _tick(self):
        now = time.time()
        if self.view is None or self.job or self.jobs:
            return
        if self.state == 'error':
            if now >= self.retry_at:
                self._set('connecting')
                self._inbox()
            return
        if self.loading and now - self.loaded_at < 25:
            return
        self.submit('poll', self._poll())

    def _poll(self):
        snap = yield from self._look()
        if snap.get('phase') != 'ready':
            return
        now, opened = time.time(), (snap.get('open') or {}).get('id')
        if self.feed.peek and not self.docked:
            yield from self._strangers()
        if opened and self.hub.keep(session_id(self.site.id, opened)):
            self.used_at = now
        reading = self.hub.viewing
        if site_of(reading) == self.site.id and thread_of(reading) in self.feed.fresh and self.hub.keep(reading) and not self.docked:
            self._want(thread_of(reading))      # 走开的时候来了新的，人回来了，接着读
        idle = now - self.used_at > LINGER and not self.docked and not self.jobs and not (snap.get('composer') or {}).get('text')
        if idle and ((self.asked and opened == self.asked) or now - self.loaded_at > REFRESH):
            self._inbox()

    def _look(self, absorb=True):
        snap = yield 'js', {'do': 'read'}
        if self.site.id == 'xhs' and snap.get('phase') == 'ready' and self.feed.unseen(snap):
            exact = yield 'js', {'do': 'read', 'deep': True}      # 有没见过的消息时才去翻页面内部拿准确时间
            snap = exact if exact.get('phase') == 'ready' else snap
        if absorb:
            self._absorb(snap)
        return snap

    def _absorb(self, snap):
        now, phase = time.time(), snap.get('phase')
        if phase in ('login', 'verify', 'passcode'):
            self.stuck_since = None
            self._set(phase)
            return self._prompt()
        if phase == 'away':
            if not self.docked or self.state != 'live':     # 刚登录好，或者停在别的页面：回收件箱
                if not self.loading:
                    self._inbox()
            return
        if phase != 'ready':
            self.stuck_since = self.stuck_since or now
            if now - self.stuck_since > 30:
                self.stuck_since = None
                self._broken('一直没打开好')
            return
        self.stuck_since, self.retries = None, 0
        changed, news, touched = self.feed.list(snap, now)
        self._set('live')
        for row in touched:
            self.hub.event.emit('touched', {'session_id': session_id(self.site.id, row['id'])})
        for row in news:
            if self.hub.keep(session_id(self.site.id, row['id'])) and not self.docked:
                self._want(row['id'])
            else:
                self._preview(row, now)
        talk = self.feed.talk(snap, now)
        if talk:
            self._emit(talk, talk['history'], True)
            self._emit(talk, talk['live'], False)
        if changed or news:
            self.hub.refresh(self.site.id)

    def _emit(self, talk, messages, historical, **extra):
        if messages:
            self.hub.event.emit('messages', {
                'session_id': session_id(self.site.id, talk['id']), 'title': talk['title'], 'source': self.site.id,
                'type': 'group' if talk['group'] else 'private', 'messages': messages, 'historical': historical,
                'observed_at': messages[-1]['timestamp'], **extra})

    def _preview(self, row, now):
        message = self.feed.preview(row, now)
        if message:
            self._emit({'id': row['id'], 'title': row['title'], 'group': bool(row.get('group'))}, [message], False, preview=True)

    def _want(self, thread):
        if thread not in self.wanted:
            self.wanted.add(thread)
            self.submit('read', self._read(thread))

    def _read(self, thread):
        try:
            yield from self._goto(thread)
        except SocialError:
            row = self.feed.rows.get(thread)
            if row:
                self._preview(row, time.time())
        finally:
            self.wanted.discard(thread)

    def _strangers(self):
        """小红书把没互关的人收在「陌生人消息」里，点进去只是换一张列表，不会标已读。"""
        self.feed.peek = False
        if (yield 'js', {'do': 'folder', 'into': True}).get('ok'):
            yield 'wait', 900
            yield from self._look()
            yield 'js', {'do': 'folder', 'into': False}
            yield 'wait', 300

    # ---- 找到那个会话 ---------------------------------------------------------------
    def _blocked(self, phase):
        return SocialError({'login': f'{self.site.label}要重新登录', 'verify': f'{self.site.label}要你做个验证',
                            'passcode': f'{self.site.label}要输入聊天密码'}.get(phase) or f'{self.site.label}还没打开好')

    def _goto(self, thread):
        snap = yield from self._look()
        for _ in range(40):
            if snap.get('phase') == 'ready':
                break
            if snap.get('phase') in ('login', 'verify', 'passcode'):
                raise self._blocked(snap['phase'])
            yield 'wait', 500
            snap = yield from self._look()
        else:
            raise self._blocked('')
        self.used_at = time.time()
        if (snap.get('open') or {}).get('id') == thread:
            return snap
        self.feed.holding = thread
        try:
            if not (yield from self._click(thread, bool(snap.get('folder')))):
                url = thread_url(self.site, thread) if not thread.startswith('name:') else ''
                if not url:
                    raise SocialError(f'{self.site.label}的会话列表里没有找到这个人')
                yield 'load', url
            before = None
            for turn in range(36):
                yield 'wait', 350
                snap = yield from self._look(absorb=False)
                if snap.get('phase') in ('login', 'verify', 'passcode'):
                    raise self._blocked(snap['phase'])
                if not self.feed.switched(snap, thread):
                    continue
                shape = [m.get('id') for m in snap.get('messages') or []]
                if shape == before and (shape or turn > 12):     # 连着两眼一样，才算这一页装完了
                    self.asked, self.used_at = thread, time.time()
                    self._absorb(snap)
                    return snap
                before = shape
            raise SocialError(f'{self.site.label}没有切到这个会话')
        finally:
            self.feed.holding = None

    def _click(self, thread, inside):
        row, flipped = self.feed.rows.get(thread) or {}, False
        for turn in range(14):
            got = yield 'js', {'do': 'open', 'id': thread}
            if got.get('ok'):
                return True
            if got.get('reason') != 'missing':
                return False
            if not flipped and bool(row.get('stranger')) != inside:
                flipped = True
                yield 'js', {'do': 'folder', 'into': bool(row.get('stranger'))}
                yield 'wait', 900
                continue
            moved = yield 'js', {'do': 'more', 'top': turn == 0}
            yield 'wait', 400
            if turn and not moved.get('ok'):
                return False
        return False

    # ---- 给控制器用的几件事 -----------------------------------------------------------
    def _open(self, thread, before=None, limit=40):
        """最近一页，或者 before 之前的一页（往上翻到读得到为止）。"""
        snap = yield from self._goto(thread)
        items, more = self.feed.page(snap, time.time(), before, limit)
        for _ in range(8):
            if len(items) >= limit or (not before and items):
                break
            size = len(snap.get('messages') or [])
            if not (yield 'js', {'do': 'older'}).get('ok'):
                break
            for _ in range(8):
                yield 'wait', 350
                snap = yield from self._look()
                if len(snap.get('messages') or []) > size:
                    break
            else:
                break
            items, more = self.feed.page(snap, time.time(), before, limit)
        self.used_at = time.time()
        return {'items': items, 'more': more or len(items) >= limit}

    def _write(self, thread, text):
        """确认开着的是这个人、输入框是空的，再写进去，写完读一遍。"""
        snap = yield from self._goto(thread)
        box = snap.get('composer') or {}
        if not box.get('present'):
            raise SocialError(f'{self.site.label}现在不能给对方发消息')
        if squeeze(box.get('text')):
            if squeeze(box['text']) not in (squeeze(self.filled.get(thread)), squeeze(text)):
                raise SocialError(f'{self.site.label}的输入框里还有没发出去的话')
            yield 'js', {'do': 'wipe', 'id': thread}
            yield 'wait', 150
        got = yield 'js', {'do': 'write', 'id': thread, 'text': text}
        yield 'wait', 200
        snap = yield 'js', {'do': 'read'}
        now = (snap.get('composer') or {}).get('text')
        if not got.get('ok') or (snap.get('open') or {}).get('id') != thread or squeeze(now) != squeeze(text):
            yield 'js', {'do': 'wipe', 'id': thread}
            raise SocialError(f'{self.site.label}的输入框没有收下这段话')
        return snap

    def _plain(self, text):
        text = str(text or '').strip()
        if self.site.id != 'x':
            text = re.sub(r'\s*\n+\s*', ' ', text)      # 这两家回车就是发送，换行会断成两条
        if not text:
            raise SocialError('没有要发的内容')
        if len(text) > self.site.limit:
            raise SocialError(f'超过 {self.site.limit} 字，{self.site.label}发不了')
        return text

    def _fill(self, thread, text):
        text = self._plain(text)
        yield from self._write(thread, text)
        self.filled[thread] = text
        return {'status': 'filled'}

    def _send(self, thread, text, expect, epoch):
        """只回 expect 那一条。发之前的每一步不对都不发；点了之后看不到结果也绝不再点。"""
        text = self._plain(text)

        def check(snap):
            if epoch != self.hub.epoch:
                raise Moved('已经取消')
            if (snap.get('open') or {}).get('id') != thread:
                raise Moved('会话被切走了')
            said = [m for m in snap.get('messages') or [] if m.get('side') in ('me', 'other') and not m.get('failed')]
            if not said or said[-1].get('side') != 'other' or message_id(self.site.id, said[-1]['id']) != expect:
                raise Moved('对话已经往下走了')

        check((yield from self._goto(thread)))
        snap = yield from self._write(thread, text)
        try:
            check(snap)
        except Moved:
            yield 'js', {'do': 'wipe', 'id': thread}
            raise
        before = {m['id'] for m in snap.get('messages') or []}
        got = yield 'js', {'do': 'submit', 'id': thread, 'text': text}
        if not got.get('ok'):
            yield 'js', {'do': 'wipe', 'id': thread}
            raise SocialError(f'{self.site.label}的发送按钮点不了')
        until = time.monotonic() + CONFIRM
        while time.monotonic() < until:
            yield 'wait', 500
            snap = yield from self._look()
            mine = [m for m in snap.get('messages') or [] if m['id'] not in before and m.get('side') == 'me']
            if any(m.get('failed') for m in mine):
                raise SocialError(f'{self.site.label}没有送出这条，对方可能限制了私信')
            left = squeeze((snap.get('composer') or {}).get('text'))
            if any(squeeze(m.get('text')) == squeeze(text) for m in mine) or (mine and not left):
                return {'status': 'sent'}
        if left == squeeze(text):
            yield 'js', {'do': 'wipe', 'id': thread}
            raise SocialError(f'{self.site.label}没有反应，这条没有发出去')
        return {'status': 'sent_unconfirmed'}

    def _image(self, thread, message):
        yield from self._goto(thread)
        got = {}
        for _ in range(5):
            got = yield 'js', {'do': 'image', 'id': message}
            if got.get('reason') != 'loading':
                break
            yield 'wait', 500
        if got.get('data'):
            return {'data': got['data']}
        if host_in(got.get('src') or '', self.site.media):
            return {'src': got['src']}
        raise SocialError('这张图要翻到那条消息才看得到')

    def _prompt(self):
        if self.docked and self.state == 'login' and not self.prompted:
            self.prompted = True
            self.submit('signin', self._signin())

    def _signin(self):
        """打开登录的地方；小红书的登录框有时不自己弹。"""
        if self.site.login != self.site.inbox and self.state == 'login':
            yield 'load', self.site.login
            yield 'wait', 1500
            yield 'js', {'do': 'login'}


class SocialHub(QObject):
    """控制器手里的那一个。没登录过的站不建环境，不占内存。"""

    event = Signal(str, object)
    stateChanged = Signal()
    _asked = Signal(str, str, object, object)

    def __init__(self, directory: Path, window=None, make_view=None):
        super().__init__()
        self.directory, self.window = Path(directory) / 'social', window
        self.stations, self.epoch, self.running = {}, 0, False
        self.lock, self.catalog = threading.RLock(), {}
        self.viewing = None                     # 用户正看着的会话
        self.watch = lambda: set()              # 自动回复名单里的会话
        self.read_all = False                   # 新私信都直接打开读
        self.make_view = make_view or self._make_view
        self._asked.connect(self._on_asked)
        for left in self.directory.glob('*.old'):
            shutil.rmtree(left, ignore_errors=True)

    @staticmethod
    def _make_view(site, directory):
        from .browser import SiteView
        return SiteView(site, directory)

    # ---- 开关 -------------------------------------------------------------------
    def configure(self, sites, read_all=False):
        """连着哪几个站。去掉的站关掉页面，登录还留着。"""
        self.read_all = bool(read_all)
        wanted = [name for name in sites if name in SITES]
        for name in [n for n in self.stations if n not in wanted]:
            self._remove(name)
        for name in wanted:
            if name not in self.stations:
                station = self.stations[name] = Station(self, SITES[name], self.directory / name)
                if self.running:
                    station.start()
                else:
                    station.state = 'paused'
        self.stateChanged.emit()

    def start(self):
        self.running = True
        for station in self.stations.values():
            station.start()

    def pause(self):
        self.running = False
        self.epoch += 1
        for station in self.stations.values():
            station.pause()

    def cancel(self):
        """作废还没点发送的那些。"""
        self.epoch += 1

    def close(self):
        self.running = False
        self.epoch += 1
        for station in self.stations.values():
            station.close()
        self.stations.clear()

    def _remove(self, name):
        station = self.stations.pop(name)
        station.close()
        station.deleteLater()
        with self.lock:
            self.catalog.pop(name, None)

    def retry(self, name):
        station = self.stations.get(name)
        if station is not None and station.view is not None:
            station.retries = 0
            station._set('connecting')
            station._inbox()

    def forget(self):
        """聊天记录清空了，下次读到的重新从头收。"""
        for station in self.stations.values():
            feed = station.feed
            feed.seen, feed.last, feed.entered, feed.opened = {}, {}, {}, None

    def sign_out(self, name):
        """连登录带缓存一起清掉。文件要等浏览器放手才删得动，先改名，下次打开再补删。"""
        station = self.stations.get(name)
        if station is not None:
            if station.view is not None:
                profile = station.view.profile_
                profile.cookieStore().deleteAllCookies()
                profile.clearHttpCache()
            self._remove(name)
        folder = self.directory / name

        def clear(tries=0):
            if not folder.exists() or name in self.stations:
                return
            target = folder.with_name(f'{name}.{int(time.time() * 1000)}.old')
            try:
                folder.rename(target)
                shutil.rmtree(target, ignore_errors=True)
            except OSError:
                if tries < 20:
                    QTimer.singleShot(500, self, lambda: clear(tries + 1))
        QTimer.singleShot(400, self, clear)
        self.stateChanged.emit()

    # ---- 给控制器看的 ---------------------------------------------------------------
    def must_open(self, sid):
        return self.read_all or sid in self.watch()

    def keep(self, sid):
        return sid == self.viewing and self.attended() or self.must_open(sid)

    def attended(self):
        """人是不是正看着这个窗口。窗口在后面时读了新消息，对方会以为你看过了。"""
        window = self.window
        return window is None or window.isVisible() and not window.isMinimized() and window.isActiveWindow()

    def changed(self, name):
        self.stateChanged.emit()

    def refresh(self, name):
        station = self.stations.get(name)
        if station is None:
            return
        rows, last = [], time.time()
        for row in station.feed.rows.values():
            last = row.get('at') or last - 1        # 看不懂时间的，跟着它上面那一行
            if not row.get('folder'):
                rows.append({'id': session_id(name, row['id']), 'title': row['title'], 'preview': row['preview'], 'timestamp': last,
                             'type': 'group' if row.get('group') else 'private', 'source': name, 'unread': row['unread']})
        rows.sort(key=lambda row: row['timestamp'], reverse=True)
        with self.lock:
            self.catalog[name] = rows
        self.event.emit('catalog', {'source': name})

    def sessions(self, source='all'):
        """会话目录；工作线程也会来拿，给的是副本。"""
        with self.lock:
            return [dict(row) for name, rows in self.catalog.items() if source in ('all', name) for row in rows]

    def status(self):
        return [{'id': site.id, 'name': site.name, 'state': station.state if station else 'off', 'detail': station.detail if station else '',
                 'unread': sum(row['unread'] for row in station.feed.rows.values() if not row.get('folder')) if station else 0}
                for site in SITES.values() for station in [self.stations.get(site.id)]]

    def live(self, sid):
        station = self.stations.get(site_of(sid))
        return bool(station and self.running and station.state == 'live')

    # ---- 做事 -------------------------------------------------------------------
    def ask(self, sid, what, **details):
        """任何线程都能调，返回 Future。what：open / fill / send / image。"""
        future = Future()
        self._asked.emit(str(sid), what, details, future)
        return future

    def _on_asked(self, sid, what, details, future):
        station = self.stations.get(site_of(sid))
        name = SITES[site_of(sid)].label if site_of(sid) else ''
        if station is None or station.view is None:
            return future.set_exception(SocialError(f'{name}没有连上'))
        if not self.running:
            return future.set_exception(SocialError('已经暂停，先点开始'))
        if station.state not in ('live', 'connecting'):
            return future.set_exception(station._blocked(station.state) if station.state != 'error' else SocialError(f'{name}{station.detail}'))
        if what == 'send':
            details = {**details, 'epoch': details.get('epoch', self.epoch)}
        station.submit(what, getattr(station, f'_{what}')(thread_of(sid), **details), future)

    # ---- 把网页亮出来 -------------------------------------------------------------
    def show(self, name, rect, thread=None):
        """搬进主窗口的一块地方。返回搬没搬成。"""
        for other in self.stations.values():
            if other.docked and other.site.id != name:
                self._undock(other)
        station = self.stations.get(name)
        if station is None or station.view is None or self.window is None:
            return False
        first = not station.docked
        station.docked = True
        station.view.dock(self.window, QRect(*(int(v) for v in rect)))
        if first:
            station.prompted = False
            station._prompt()
        return True

    def _undock(self, station):
        station.docked = False
        if station.view is not None:
            station.view.tuck()
        station.asked, station.used_at = station.feed.opened, time.time()

    def hide(self):
        for station in self.stations.values():
            if station.docked:
                self._undock(station)
