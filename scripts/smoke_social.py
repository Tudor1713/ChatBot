"""小红书 / 抖音 / X 的收发检查：在真的 QtWebEngine 里开三个本机仿真页，走一遍读、写、发。

仿真页全是合成数据，不连外网，不碰任何真实账号。
用法：python scripts/smoke_social.py [xhs|douyin|x ...]
"""
from __future__ import annotations

import http.server
import json
import os
import sys
import tempfile
import threading
import time
from dataclasses import replace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'src'))
os.environ.setdefault('QTWEBENGINE_CHROMIUM_FLAGS', '--disable-logging --no-proxy-server')
PAGES = ROOT / 'tests' / 'social_pages'

from PySide6.QtCore import QEventLoop, QTimer                      # noqa: E402
from PySide6.QtWidgets import QApplication, QMainWindow            # noqa: E402

from desk.social import browser, hub as hub_module, sites          # noqa: E402
from desk.social.hub import SocialHub                              # noqa: E402


def serve(page, head=lambda: b''):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            name = 'mock.js' if self.path == '/mock.js' else page
            body = (b'' if name.endswith('js') else head()) + (PAGES / name).read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/javascript' if name.endswith('js') else 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_port


class Check:
    def __init__(self, app, hub, name):
        self.app, self.hub, self.name, self.failed, self.count = app, hub, name, 0, 0
        self.events = []
        hub.event.connect(lambda kind, data: self.events.append((kind, data)))

    def say(self, ok, what, detail=''):
        self.count += 1
        self.failed += not ok
        print(('ok  ' if ok else 'FAIL'), self.name, what, '' if ok else detail, flush=True)
        return ok

    def until(self, test, seconds=12):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            value = test()
            if value:
                return value
            loop = QEventLoop()
            QTimer.singleShot(40, loop.quit)
            loop.exec()
        return test()

    def wait(self, future, seconds=40):
        """返回 (结果, 出错说明)"""
        self.until(future.done, seconds)
        try:
            return future.result(timeout=0), None
        except Exception as exc:
            return None, str(exc) or type(exc).__name__

    def js(self, code):
        box = []
        self.hub.stations[self.name].view.page().runJavaScript(f'JSON.stringify((() => {{ {code} }})() ?? null)', 0, box.append)
        self.until(lambda: box, 8)
        return json.loads(box[0]) if box and box[0] else None

    def messages(self, sid, since=0):
        return [d for k, d in self.events[since:] if k == 'messages' and d['session_id'] == sid]


FIRST = {'xhs': ('c-lin', 'c-zhou'), 'douyin': ('0:1:77:88', '0:1:77:99'), 'x': ('300:500', '400:500')}


def scenario(check):
    hub, name = check.hub, check.name
    station = hub.stations[name]
    a, b = (sites.session_id(name, t) for t in FIRST[name])
    ta, tb = FIRST[name]
    check.say(check.until(lambda: station.state == 'live'), '连上了', station.state + station.detail)
    rows = check.until(lambda: hub.sessions(name))
    check.say({r['id'] for r in rows} >= {a, b} and any(r['type'] == 'group' for r in rows), '会话目录', rows)
    check.say(not check.events or all(k == 'catalog' for k, _ in check.events), '打开时的旧消息不当成新消息', check.events)

    mark = len(check.events)
    check.js(f"return mock.receive({json.dumps(tb)}, '在忙吗，想约你拍一条')")
    got = check.until(lambda: check.messages(b, mark))
    check.say(bool(got) and got[0].get('preview') and got[0]['messages'][0]['text'] == '在忙吗，想约你拍一条' and not got[0]['historical'], '没点开就看到新消息', got)
    check.say(check.js('return mock.open') is None and check.js(f'return mock.talks.get({json.dumps(tb)}).unread') == 1, '没有替用户标成已读')

    mark = len(check.events)
    page, error = check.wait(hub.ask(b, 'open'))
    texts = [m['text'] for m in (page or {}).get('items', [])]
    stamps = [m['timestamp'] for m in (page or {}).get('items', [])]
    check.say(not error and texts[-1:] == ['在忙吗，想约你拍一条'] and stamps == sorted(set(stamps)), '点开读全文', error or texts)
    check.say({m['side'] for m in (page or {}).get('items', [])} == ({'other'} if name == 'douyin' else {'me', 'other'}), '分得清谁说的', page)
    got = check.until(lambda: [d for d in check.messages(b, mark) if not d['historical']])
    check.say(bool(got) and [m['text'] for m in got[-1]['messages']] == ['在忙吗，想约你拍一条'], '点开后仍认得哪句是新的', got)
    trigger = got[-1]['messages'][-1]['id'] if got else ''

    mark = len(check.events)
    check.js(f"return mock.receive({json.dumps(tb)}, '晚上八点行不行')")
    got = check.until(lambda: check.messages(b, mark))
    check.say(bool(got) and got[0]['messages'][0]['text'] == '晚上八点行不行' and len(got[0]['messages']) == 1 and not got[0].get('preview'), '开着的对话里来新消息', got)
    check.say(bool(got) and abs(got[0]['observed_at'] - time.time()) < 20, '新消息的时间', got)
    latest = got[0]['messages'][-1]['id'] if got else ''

    # 发送：旧的那条不回，最新的才回
    result, error = check.wait(hub.ask(b, 'send', text='可以，八点见', expect=trigger))
    check.say(result is None and '往下走' in str(error) and not check.js('return window.__submits || 0'), '不是最新一条就不发', (result, error))
    result, error = check.wait(hub.ask(b, 'send', text='可以，八点见', expect=latest))
    check.say(result == {'status': 'sent'} and check.js('return window.__submits') == 1, '发出去并在对话里看到', (result, error))
    check.say(check.until(lambda: any(m['side'] == 'me' and m['text'] == '可以，八点见' for d in check.messages(b, mark) for m in d['messages'])), '自己发的也收进来')
    result, error = check.wait(hub.ask(b, 'send', text='再发一次', expect=latest))
    check.say(result is None and check.js('return window.__submits') == 1, '回过了就不再回', (result, error))

    # 发送出岔子
    last = check.js(f"return mock.receive({json.dumps(tb)}, '那地点呢')")
    check.js('mock.behave({ silent: true })')
    result, error = check.wait(hub.ask(b, 'send', text='老地方', expect=f'{name}-{last}'))
    check.say(result == {'status': 'sent_unconfirmed'} and check.js('return window.__submits') == 2, '看不到结果只记待确认，不重发', (result, error))
    check.js('window.__stuck = true')
    result, error = check.wait(hub.ask(b, 'send', text='还是老地方', expect=f'{name}-{last}'))
    check.say(result is None and '没有发出去' in str(error) and check.js('return window.__submits') == 3, '没反应就收回来', (result, error))
    check.js('window.__stuck = false; mock.behave({ refuse: true })')
    result, error = check.wait(hub.ask(b, 'send', text='你定吧', expect=f'{name}-{last}'))
    check.say(result is None and '没有送出' in str(error), '对方限制私信时说清楚', (result, error))
    check.js('mock.behave({})')

    # 填入：只写不发；别人的草稿不动
    submits = check.js('return window.__submits')
    result, error = check.wait(hub.ask(a, 'fill', text='周末可以，\n几点出发？'))
    box = check.js("const b = document.querySelector('[contenteditable=true],textarea'); return b.value ?? b.innerText")
    check.say(result == {'status': 'filled'} and box.replace('\u200b', '').split() == (['周末可以，', '几点出发？']) and check.js('return window.__submits') == submits, '填进去但不发', (result, error, box))
    result, error = check.wait(hub.ask(a, 'fill', text='换一句'))
    box = check.js("const b = document.querySelector('[contenteditable=true],textarea'); return b.value ?? b.innerText")
    check.say(not error and box.strip('\u200b\n') == '换一句', '自己填的可以换掉', (error, box))
    check.js("const b = document.querySelector('[contenteditable=true],textarea'); if ('value' in b) b.value = '用户自己写了一半'; else b.textContent = '用户自己写了一半'; return 1")
    result, error = check.wait(hub.ask(a, 'fill', text='不该覆盖'))
    check.say(result is None and '没发出去的话' in str(error), '用户写了一半的不覆盖', (result, error))
    check.js("const b = document.querySelector('[contenteditable=true],textarea'); if ('value' in b) b.value = ''; else b.textContent = ''; return 1")

    # 取消：点发送之前都来得及
    last = check.js(f"return mock.receive({json.dumps(ta)}, '在吗')")
    submits = check.js('return window.__submits')
    future = hub.ask(a, 'send', text='在', expect=f'{name}-{last}')
    hub.cancel()
    result, error = check.wait(future)
    check.say(result is None and '取消' in str(error) and check.js('return window.__submits') == submits, '停下来就不会发', (result, error))

    # 图片
    red = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
    mark = len(check.events)
    key = {'xhs': 'image', 'x': 'image', 'douyin': 'sticker'}[name]
    last = check.js(f"return mock.receive({json.dumps(ta)}, '[图片]', {{ {key}: {json.dumps(red)} }})")
    got = check.until(lambda: check.messages(a, mark))
    check.say(bool(got) and got[0]['messages'][0].get('kind') == ('emoji' if name == 'douyin' else 'image'), '认得出图片和表情', got)
    result, error = check.wait(hub.ask(a, 'image', message=last))
    check.say(bool(result) and result.get('data', '').startswith('data:image/png;base64,'), '取得到图', (result, error))

    # 名单里的会话直接读全文
    mark = len(check.events)
    hub.watch = lambda: {b}
    check.js(f"return mock.receive({json.dumps(tb)}, '名单里的新消息')")
    got = check.until(lambda: [d for d in check.messages(b, mark) if not d['historical']])
    check.say(bool(got) and not got[0].get('preview') and got[0]['messages'][-1]['text'] == '名单里的新消息', '名单里的会话读全文', got)
    hub.watch = lambda: set()

    if name == 'xhs':
        mark, sid = len(check.events), 'xhs:s-1'
        check.js("return mock.receive('s-1', '链接能发我一下吗')")
        got = check.until(lambda: check.messages(sid, mark))
        check.say(bool(got) and got[0].get('preview') and got[0]['messages'][0]['text'] == '链接能发我一下吗', '陌生人消息也看得到', got)
        page, error = check.wait(hub.ask(sid, 'open'))
        check.say(not error and page['items'][-1]['text'] == '链接能发我一下吗', '陌生人会话点得开', (page, error))

    # 没人看了就退回收件箱
    station.used_at = 0
    check.say(check.until(lambda: station.view.url().path() == station.site.inbox.split('/', 3)[-1].join(['/', '']) and check.js('return mock.open') is None, 15), '没人看就退回收件箱', station.view.url().toString())

    # 亮出来再收回去
    check.say(hub.show(name, (40, 60, 600, 500)) and station.docked and station.view.parent() is hub.window and station.view.zoomFactor() < .6, '搬进窗口')
    width = check.js('return innerWidth')
    check.say(width and width > 1100, '窄的时候整体缩小，不换手机版', width)
    hub.hide()
    mark = len(check.events)
    check.until(lambda: station.state == 'live' and check.js('return mock.talks.size') and not station.loading, 8)
    check.js(f"return mock.receive({json.dumps(ta)}, '收回去以后还收得到吗')")
    check.say(bool(check.until(lambda: check.messages(a, mark))) and check.js('return document.visibilityState') == 'visible', '收回屏幕外照样收消息')

    # 登录失效 / 锁住
    if name == 'x':
        check.js("localStorage.locked = '1'; location.reload()")
        check.say(check.until(lambda: station.state == 'passcode'), '认得出要输聊天密码', station.state)
    else:
        check.js("location.href = location.pathname.split('/').slice(0, 2).join('/') + '?guest'")
        check.say(check.until(lambda: station.state == 'login'), '认得出要重新登录', station.state)
    result, error = check.wait(hub.ask(a, 'fill', text='登录没了'))
    check.say(result is None and ('登录' in str(error) or '密码' in str(error)), '没登录时说清楚', error)


def main():
    names = sys.argv[1:] or list(sites.SITES)
    app = QApplication(sys.argv[:1])
    window = QMainWindow()
    window.setAttribute(__import__('PySide6.QtCore', fromlist=['Qt']).Qt.WidgetAttribute.WA_DontShowOnScreen, True)
    window.resize(1000, 700)
    window.show()
    real = sites.host_in
    local = lambda url, domains: str(url).startswith('http://127.0.0.1:') or real(url, domains)     # 只在这个脚本里放行本机仿真页
    browser.host_in = hub_module.host_in = local
    failed = total = 0
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        for name in names:
            port, site = serve(f'{name}.html'), sites.SITES[name]
            path = site.inbox.split('/', 3)[-1]
            sites.SITES[name] = replace(site, inbox=f'http://127.0.0.1:{port}/{path}', login=f'http://127.0.0.1:{port}/{path}',
                                        thread=site.thread and f'http://127.0.0.1:{port}/{path}/{{id}}')
        hub = SocialHub(Path(folder), window)
        hub.configure(names)
        hub.start()
        for name in names:
            check = Check(app, hub, name)
            scenario(check)
            failed, total = failed + check.failed, total + check.count
        hub.close()
        loop = QEventLoop()
        QTimer.singleShot(600, loop.quit)
        loop.exec()
    print(f'{total - failed}/{total} 通过', flush=True)
    os._exit(1 if failed else 0)


if __name__ == '__main__':
    main()
