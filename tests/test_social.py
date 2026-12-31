"""小红书、抖音、X：时间文字、两次快照的比较，以及控制器这一侧怎么收、怎么发。全是合成数据。"""
import sys
import tempfile
import time
import unittest
from concurrent.futures import Future
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from PySide6.QtCore import QObject, Signal
from PySide6.QtWidgets import QApplication
from desk.controller import Controller
from desk.social import images, scripts
from desk.social.clock import parse, stamp
from desk.social.errors import Moved, SocialError
from desk.social.feed import Feed
from desk.social.sites import SITES, host_in, session_id, site_of, thread_of, thread_url

APP = QApplication.instance() or QApplication([])
NOW = datetime(2026, 12, 24, 15, 30).timestamp()


def row(ident, title, preview, unread=0, when='15:20', **extra):
    return {'id': ident, 'title': title, 'preview': preview, 'unread': unread, 'time': when, **extra}


def said(ident, side, text, ago=0, **extra):
    return {'id': ident, 'side': side, 'text': text, 'stamp': (NOW - ago) * 1000, **extra}


class SiteTests(unittest.TestCase):
    def test_ids_round_trip_even_when_the_thread_has_colons(self):
        sid = session_id('x', '12:34')
        self.assertEqual((site_of(sid), thread_of(sid)), ('x', '12:34'))
        self.assertIsNone(site_of('ocr:abc'))
        self.assertIsNone(site_of('xhs:'))
        self.assertIn('12-34', thread_url(SITES['x'], '12:34'))

    def test_pictures_only_come_from_the_sites_own_hosts(self):
        self.assertTrue(host_in('https://sns-img.xhscdn.com/a.jpg', SITES['xhs'].media))
        for bad in ('http://sns-img.xhscdn.com/a.jpg', 'https://xhscdn.com.example.invalid/a.jpg', 'https://127.0.0.1/a', 'file:///a'):
            self.assertFalse(host_in(bad, SITES['xhs'].media), bad)
        with self.assertRaises(RuntimeError):
            images.fetch('xhs', 'https://example.invalid/a.jpg')
        with self.assertRaises(RuntimeError):
            images.unpack('data:image/png;base64,bm90IGFuIGltYWdl')

    def test_page_scripts_are_complete_and_quote_text_safely(self):
        for name in SITES:
            code = scripts.build(name, {'do': 'write', 'id': 't', 'text': '"</script>\u2028`${1}`'})
            self.assertNotIn('\u2028', code)
        self.assertEqual(scripts.unpack(None)['phase'], 'loading')


class ClockTests(unittest.TestCase):
    def test_reads_the_ways_sites_write_time(self):
        day = datetime(2026, 12, 24)
        for text, want in (('14:05', day.replace(hour=14, minute=5)), ('昨天 09:10', datetime(2026, 12, 23, 9, 10)),
                           ('12-20', datetime(2026, 12, 20)), ('2025-03-04', datetime(2025, 3, 4))):
            got = datetime.fromtimestamp(parse(text, NOW))
            self.assertEqual((got.year, got.month, got.day), (want.year, want.month, want.day), text)
        self.assertAlmostEqual(parse('5分钟前', NOW), NOW - 300, delta=60)
        self.assertIsNone(parse('随便写的', NOW))

    def test_times_always_move_forward(self):
        items = [{'id': str(i), 'time': '14:05'} for i in range(4)] + [{'id': '5'}]
        stamp(items, NOW)
        times = [item['timestamp'] for item in items]
        self.assertEqual(times, sorted(set(times)))


class FeedTests(unittest.TestCase):
    def test_unread_from_before_the_app_opened_is_not_news(self):
        feed = Feed('xhs')
        _, news, _ = feed.list({'threads': [row('a', '甲', '在吗', 3)]}, NOW)
        self.assertEqual(news, [])
        _, news, _ = feed.list({'threads': [row('a', '甲', '还在吗', 4)]}, NOW + 5)
        self.assertEqual([item['id'] for item in news], ['a'])
        preview = feed.preview(news[0], NOW + 5)
        self.assertTrue(preview['id'].startswith('preview:') and preview['preview'])

    def test_my_own_reply_elsewhere_is_reported_as_touched(self):
        feed = Feed('douyin')
        feed.list({'threads': [row('a', '甲', '在吗', 0)]}, NOW)
        feed.list({'threads': [row('a', '甲', '吃饭了吗', 1)]}, NOW + 5)
        _, news, touched = feed.list({'threads': [row('a', '甲', '吃过了', 0)]}, NOW + 10)
        self.assertEqual((news, [item['id'] for item in touched]), ([], ['a']))

    def test_only_unread_tail_counts_as_live(self):
        feed = Feed('x')
        feed.list({'threads': [row('a', '甲', '旧话', 0)]}, NOW)
        feed.list({'threads': [row('a', '甲', '第二句', 2)]}, NOW + 5)
        talk = feed.talk({'open': {'id': 'a', 'title': '甲'}, 'messages': [
            said('1', 'other', '旧话', 900), said('2', 'me', '嗯', 800), said('3', 'other', '第一句', 6), said('4', 'other', '第二句', 5),
            said('5', 'me', '没送出', 1, failed=True)]}, NOW + 6)
        self.assertEqual([m['id'] for m in talk['live']], ['x-3', 'x-4'])
        self.assertEqual([m['id'] for m in talk['history']], ['x-1', 'x-2'])

    def test_previous_persons_messages_are_not_taken_for_this_one(self):
        feed = Feed('xhs')
        feed.list({'threads': [row('a', '甲', '一'), row('b', '乙', '二')]}, NOW)
        first = [said('1', 'other', '一')]
        feed.talk({'open': {'id': 'a'}, 'messages': first}, NOW)
        self.assertIsNone(feed.talk({'open': {'id': 'b'}, 'messages': first}, NOW))
        self.assertFalse(feed.switched({'open': {'id': 'b'}, 'messages': first}, 'b'))


class FakeHub(QObject):
    event = Signal(str, object)
    stateChanged = Signal()

    def __init__(self):
        super().__init__()
        self.states = {name: 'live' for name in SITES}
        self.asked, self.rows, self.calls = [], [], []
        self.viewing, self.read_all, self.watch = None, False, lambda: set()

    def configure(self, sites, read_all=False):
        self.calls.append(('configure', tuple(sites)))

    def status(self):
        return [{'id': name, 'name': SITES[name].name, 'state': state, 'detail': '', 'unread': 0} for name, state in self.states.items()]

    def live(self, sid):
        return self.states.get(site_of(sid)) == 'live'

    def sessions(self, source='all'):
        return [dict(item) for item in self.rows if source in ('all', item['source'])]

    def ask(self, sid, what, **details):
        future = Future()
        self.asked.append((sid, what, details, future))
        return future

    def __getattr__(self, name):
        if name in ('start', 'pause', 'cancel', 'close', 'forget', 'hide', 'sign_out', 'retry'):
            return lambda *args: self.calls.append((name, *args))
        raise AttributeError(name)


class ControllerSocialTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        capture = patch('desk.capture_service.CaptureService')
        capture.start()
        self.addCleanup(capture.stop)
        self.ctrl = Controller(Path(self.temp.name))
        self.ctrl.store.secrets['api_key'] = 'synthetic-test-key'
        self.ctrl.store.config['source'] = 'wechat_db'
        self.hub = FakeHub()
        self.ctrl.attach_social(self.hub)
        self.toasts = []
        self.ctrl.toast.connect(lambda text, level: self.toasts.append(text))
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(self.ctrl.close)

    def message(self, ident, text, side='other', ago=0, **extra):
        return {'id': f'xhs-{ident}', 'side': side, 'text': text, 'sender': '合成客人' if side == 'other' else '我',
                'timestamp': time.time() - ago, 'source': 'xhs', 'media': [], **extra}

    def arrive(self, messages, historical=False, sid='xhs:t1', **extra):
        self.hub.event.emit('messages', {'session_id': sid, 'title': '合成客人', 'source': site_of(sid), 'type': 'private',
                                         'messages': messages, 'historical': historical, 'observed_at': messages[-1]['timestamp'], **extra})

    def settle(self, done, seconds=5):
        until = time.monotonic() + seconds
        while not done() and time.monotonic() < until:
            APP.processEvents()
            time.sleep(.005)
        self.assertTrue(done())

    def arm(self, entries=None, **policy):
        entries = entries or [{'session_id': 'xhs:t1', 'type': 'private'}]
        self.ctrl._remember_catalog([{'id': 'xhs:t1', 'title': '合成客人', 'type': 'private', 'source': 'xhs'}])
        self.ctrl._configure_auto({'allowlist': entries, 'group_mode': 'mention_only', **policy})
        with patch('core.client.resolve_decision', return_value=object()), patch('core.client.resolve_reply', return_value=object()):
            return self.ctrl._start_auto({'acknowledge_send': True})

    def test_preview_then_full_text(self):
        self.arrive([self.message('p', '在吗', preview=True) | {'id': 'preview:1'}], preview=True)
        session = self.ctrl.sessions['xhs:t1']
        self.assertEqual([m['id'] for m in session['messages']], ['preview:1'])
        self.assertEqual(self.ctrl.current_id, 'xhs:t1')
        self.assertIn('xhs:t1', self.ctrl.analysis_due)
        self.assertEqual(self.hub.asked, [])                     # 没点开，对方看不到已读
        self.arrive([self.message(1, '你好', ago=60)], historical=True)
        self.arrive([self.message(2, '在吗')])
        self.assertEqual([m['id'] for m in session['messages']], ['xhs-1', 'xhs-2'])

    def test_my_reply_elsewhere_cancels_what_was_waiting(self):
        self.arrive([self.message(1, '在吗')])
        self.assertIn('xhs:t1', self.ctrl.analysis_due)
        self.hub.event.emit('touched', {'session_id': 'xhs:t1'})
        self.assertNotIn('xhs:t1', self.ctrl.analysis_due)

    def test_opening_reads_a_page_and_leaving_stops_reading(self):
        self.ctrl._remember_catalog([{'id': 'xhs:t1', 'title': '合成客人', 'type': 'private', 'source': 'xhs'}])
        state = self.ctrl.handle('select_session', {'session_id': 'xhs:t1'})
        self.assertTrue(state['current_session']['loading'])
        self.settle(lambda: self.hub.asked)
        sid, what, details, future = self.hub.asked[0]
        self.assertEqual((sid, what, details['before']), ('xhs:t1', 'open', None))
        self.ctrl._publish_state()
        self.assertEqual(self.hub.viewing, 'xhs:t1')
        future.set_result({'items': [self.message(1, '你好', ago=60), self.message(2, '在吗')], 'more': True})
        self.settle(lambda: self.ctrl.sessions['xhs:t1']['messages'])
        session = self.ctrl.sessions['xhs:t1']
        self.assertEqual((session['next_cursor'], session['has_more']), ('xhs-1', True))
        self.assertNotIn('loading', self.ctrl.snapshot()['current_session'])
        self.ctrl.handle('manual_context', {'title': '别的', 'text': '对方：你好'})
        self.ctrl._publish_state()
        self.assertIsNone(self.hub.viewing)

    def test_older_page_goes_in_front(self):
        self.arrive([self.message(5, '最新')])
        future = self.ctrl.handle('load_session_messages', {'session_id': 'xhs:t1', 'cursor': 'xhs-5', 'limit': 30})
        self.settle(lambda: self.hub.asked)
        self.assertEqual(self.hub.asked[0][2]['before'], 'xhs-5')
        # 站上没写时间的旧消息，可能被估得比已有的还晚。
        self.hub.asked[0][3].set_result({'items': [self.message(3, '更早'), self.message(4, '早')], 'more': False})
        future.result(5)
        self.settle(lambda: len(self.ctrl.sessions['xhs:t1']['messages']) == 3)
        self.assertEqual([m['id'] for m in self.ctrl.sessions['xhs:t1']['messages']], ['xhs-3', 'xhs-4', 'xhs-5'])

    def test_analyze_reads_the_whole_conversation_first(self):
        self.arrive([self.message('p', '在吗', preview=True) | {'id': 'preview:1'}], preview=True)
        with patch.object(self.ctrl, '_run_pending') as run:
            self.ctrl.handle('analyze', {'session_id': 'xhs:t1'})
            run.assert_not_called()
            self.settle(lambda: self.hub.asked)
            self.hub.asked[0][3].set_result({'items': [self.message(1, '在吗')], 'more': False})
            self.settle(lambda: run.called)
        self.assertEqual(self.ctrl.pending, 'xhs:t1')

    def test_fill_goes_to_the_site_and_never_to_wechat(self):
        self.arrive([self.message(1, '在吗')])
        self.ctrl.results['xhs:t1'] = {'candidates': [{'text': '在的'}]}
        future = self.ctrl.handle('fill_reply', {'session_id': 'xhs:t1', 'index': 0, 'text': '在的'})
        self.assertIs(future, self.hub.asked[-1][3])
        self.assertEqual(self.hub.asked[-1][1:3], ('fill', {'text': '在的'}))
        self.ctrl.capture.fill.assert_not_called()
        self.ctrl.capture.fill_db.assert_not_called()

    def test_auto_reply_answers_exactly_the_message_it_judged(self):
        self.ctrl.capture.supports_send = False                 # 没有微信发送能力的系统也能回平台私信
        self.arm()
        self.ctrl.capture.start.assert_not_called()
        self.assertEqual(self.ctrl._auto_public()['status'], 'running')
        self.assertEqual(self.hub.watch(), {'xhs:t1'})
        self.arrive([self.message('p', '在吗', preview=True) | {'id': 'preview:1'}], preview=True)
        self.assertIsNone(self.ctrl.auto_trigger)               # 预览那一句没有真编号，不能拿来回
        self.arrive([self.message(2, '在吗')])
        trigger = self.ctrl.auto_trigger
        self.assertEqual(trigger['message']['id'], 'xhs-2')
        trigger['ready_at'] = trigger['event']['timestamp']
        with patch.object(self.ctrl.auto_guard, 'claim', return_value=type('D', (), {'allow': True, 'reason': ''})()):
            self.ctrl._auto_dispatch(trigger, {'risk': 1, 'candidates': [{'text': '在的，你说'}], 'best_index': 0},
                                     {'should_reply': True, 'target_message_id': 'xhs-2'})
        sid, what, details, future = self.hub.asked[-1]
        self.assertEqual((sid, what, details), ('xhs:t1', 'send', {'text': '在的，你说', 'expect': 'xhs-2'}))
        future.set_result({'status': 'sent'})
        self.settle(lambda: not self.ctrl.auto_send_busy)
        self.assertEqual(self.ctrl.auto_recent[-1]['status'], 'sent')
        self.assertIn('小红书', self.ctrl.auto_recent[-1]['reason'])

    def test_nothing_sent_is_not_a_failure_but_a_refusal_is(self):
        self.arm()
        for exc, status, count in ((Moved('对话已经往下走了'), 'skipped', 0), (SocialError('小红书没有送出这条'), 'failed', 1)):
            future = Future()
            future.set_exception(exc)
            self.ctrl._emit_auto_send_done('xhs:t1', self.ctrl.auto_epoch, future)
            self.assertEqual((self.ctrl.auto_recent[-1]['status'], self.ctrl.auto_recent[-1]['reason'], self.ctrl.auto_failures),
                             (status, str(exc), count))

    def test_wechat_trouble_leaves_platform_replies_running(self):
        self.arm()
        self.ctrl._on_capture('status', {'capture': 'error', 'detail': '微信没开'})
        self.ctrl._on_capture('error', {'message': '微信没开'})
        self.assertFalse(self.ctrl.auto_paused)
        self.assertEqual(self.ctrl._auto_public()['status'], 'running')
        self.hub.states['xhs'] = 'login'
        shown = self.ctrl._auto_public()
        self.assertEqual((shown['status'], shown['detail']), ('blocked', '小红书要重新登录'))

    def test_one_wechat_source_may_be_mixed_with_platforms(self):
        self.ctrl._remember_catalog([
            {'id': 'friend', 'title': '合成好友', 'type': 'private', 'source': 'wechat_db', 'talker': 'friend'},
            {'id': 'weflow:a', 'title': '合成好友二', 'type': 'private', 'source': 'weflow', 'talker': 'a'},
            {'id': 'x:9', 'title': '合成网友', 'type': 'private', 'source': 'x'}])
        saved = self.ctrl._configure_auto({'allowlist': [{'session_id': 'friend'}, {'session_id': 'x:9'}]})
        self.assertEqual([item['source'] for item in saved['allowlist']], ['wechat_db', 'x'])
        with self.ctrl.catalog_lock:
            self.ctrl.catalog_items.clear()                     # 刚启动，目录还没读到
        with patch.object(self.ctrl, '_verify_saved_db_auto_target', return_value={'id': 'friend', 'title': '合成好友', 'type': 'private', 'source': 'wechat_db'}):
            again = self.ctrl._configure_auto({'allowlist': saved['allowlist']})
        self.assertEqual(len(again['allowlist']), 2)
        with self.assertRaises(ValueError):
            self.ctrl._remember_catalog([{'id': 'weflow:a', 'title': '合成好友二', 'type': 'private', 'source': 'weflow', 'talker': 'a'}])
            self.ctrl._configure_auto({'allowlist': [{'session_id': 'friend'}, {'session_id': 'weflow:a'}]})

    def test_logged_out_platform_cannot_be_armed_alone(self):
        self.hub.states['xhs'] = 'login'
        with self.assertRaisesRegex(ValueError, '小红书要重新登录'):
            self.arm()

    def test_all_sessions_are_merged_by_time_without_gaps(self):
        now = time.time()
        wechat = [{'id': f'w{i}', 'title': f'微信{i}', 'type': 'private', 'source': 'wechat_db', 'updated': now - i * 100} for i in range(12)]
        self.hub.rows = [{'id': f'xhs:{i}', 'title': f'红{i}', 'preview': '', 'timestamp': now - i * 150 - 50, 'type': 'private', 'source': 'xhs', 'unread': 0}
                         for i in range(9)]

        def own(config, query, cursor, limit, source, collected=None):
            start = int(cursor or 0)
            chosen = wechat[start:start + limit]
            return {'items': [dict(item) for item in chosen], 'next_cursor': str(start + limit), 'has_more': start + limit < len(wechat)}
        got, cursor = [], None
        with patch.object(self.ctrl, '_own_sessions_task', side_effect=own):
            for _ in range(9):
                page = self.ctrl._list_sessions_task({}, '', cursor, 5, 'all')
                got += page['items']
                cursor = page['next_cursor']
                if not page['has_more']:
                    break
        self.assertEqual(len(got), 21)
        self.assertEqual(len({item['id'] for item in got}), 21)
        times = [item['updated'] for item in got]
        self.assertEqual(times, sorted(times, reverse=True))
        self.assertTrue(all(item['auto_reply_eligible'] for item in got if item['source'] == 'xhs'))

    def test_signing_out_clears_that_site_only(self):
        self.arm()
        self.arrive([self.message(1, '在吗')])
        self.ctrl.sessions['friend'] = {'id': 'friend', 'title': '合成好友', 'source': 'wechat_db', 'messages': []}
        self.ctrl.handle('social_forget', {'id': 'xhs'})
        self.assertIn(('sign_out', 'xhs'), self.hub.calls)
        self.assertEqual((list(self.ctrl.sessions), self.ctrl.auto_allowlist, self.ctrl.auto_policy['enabled']), (['friend'], [], False))
        self.assertNotIn('xhs:t1', self.ctrl.catalog_items)

    def test_connecting_is_remembered_and_pause_covers_everything(self):
        self.ctrl.handle('social_connect', {'id': 'douyin'})
        self.assertEqual(self.ctrl.store.config['social_sites'], 'douyin')
        self.ctrl.handle('pause_capture', {})
        self.assertIn(('pause',), self.hub.calls)
        self.arrive([self.message(1, '在吗')])
        self.assertEqual(self.ctrl.sessions, {})
        with self.assertRaises(ValueError):
            self.ctrl.handle('social_show', {'id': 'douyin', 'rect': [0, 0, 'x', 1]})
        with self.assertRaises(ValueError):
            self.ctrl.handle('social_connect', {'id': 'nowhere'})

    def test_platforms_start_even_where_wechat_cannot(self):
        self.ctrl.store.config['source'] = 'archive'
        self.ctrl.capture.start.side_effect = RuntimeError('归档模式无需开始窗口观察。')
        with self.assertRaises(RuntimeError):
            self.ctrl.handle('start_capture', {})
        self.ctrl.handle('social_connect', {'id': 'xhs'})
        self.ctrl.handle('pause_capture', {})
        self.hub.calls.clear()
        self.ctrl.handle('start_capture', {})
        self.assertIn(('start',), self.hub.calls)
        self.assertEqual((self.ctrl.status['capture'], self.ctrl.paused_by_user), ('idle', False))

    def test_voice_is_explained_and_pictures_come_back(self):
        self.arrive([self.message(1, '[语音]', kind='voice'), self.message(2, '[图片]', kind='image')])
        self.assertIn('小红书', self.ctrl._media_bytes({}, 'xhs:t1', 'xhs-1')['reason'])
        png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        with patch.object(self.hub, 'ask', side_effect=lambda *a, **k: _done({'data': png})) as ask:
            got = self.ctrl._media_bytes({}, 'xhs:t1', 'xhs-2')
        self.assertEqual((got['status'], got['mime_type'], ask.call_args.kwargs), ('ok', 'image/png', {'message': '2'}))


def _done(value):
    future = Future()
    future.set_result(value)
    return future


if __name__ == '__main__':
    unittest.main()
