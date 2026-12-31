"""界面 + 控制器 + 内置浏览器一起跑一遍：登录、选会话、来新消息、填入、退出登录。

平台是本机仿真页，全是合成数据；不连外网，不调用模型，不碰任何真实账号。
用法：python scripts/smoke_social_ui.py [--output 截图目录]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import smoke_social as base                                        # noqa: E402  先设好浏览器参数和 src 路径

from PySide6.QtCore import QEventLoop, Qt, QTimer, QUrl            # noqa: E402
from PySide6.QtWebChannel import QWebChannel                       # noqa: E402
from PySide6.QtWebEngineCore import QWebEnginePage                 # noqa: E402
from PySide6.QtWebEngineWidgets import QWebEngineView              # noqa: E402
from PySide6.QtWidgets import QApplication, QMainWindow            # noqa: E402

from desk.bridge import Bridge                                     # noqa: E402
from desk.controller import Controller                             # noqa: E402
from desk.social import browser, hub as hub_module, sites          # noqa: E402
from desk.social.hub import SocialHub                              # noqa: E402

errors = []


class Page(QWebEnginePage):
    def javaScriptConsoleMessage(self, level, message, line, source):
        if level == self.JavaScriptConsoleMessageLevel.ErrorMessageLevel:
            errors.append(f'{line}: {message[:200]}')


def pump(ms=40):
    loop = QEventLoop()
    QTimer.singleShot(ms, loop.quit)
    loop.exec()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    app = QApplication(sys.argv[:1])
    window = QMainWindow()
    window.setAttribute(Qt.WidgetAttribute.WA_DontShowOnScreen, True)
    window.resize(1280, 850)
    real = sites.host_in
    browser.host_in = hub_module.host_in = lambda url, domains: str(url).startswith('http://127.0.0.1:') or real(url, domains)
    signed = {'in': False}
    port = base.serve('xhs.html', lambda: b'' if signed['in'] else b"<script>localStorage.guest='1'</script>")
    sites.SITES['xhs'] = replace(sites.SITES['xhs'], inbox=f'http://127.0.0.1:{port}/chat', login=f'http://127.0.0.1:{port}/explore',
                                 thread=f'http://127.0.0.1:{port}/chat/{{id}}')
    folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
    ctrl = Controller(Path(folder.name))
    ctrl.store.secrets['api_key'] = 'synthetic-smoke-only'
    ctrl.store.config.update(source='archive', auto_analyze=False, stickers_auto=False, intro_enabled=False)
    hub = SocialHub(Path(folder.name), window)
    hub.attended = lambda: True                                    # 屏幕外的窗口不会是当前窗口
    ctrl.attach_social(hub)
    view = QWebEngineView(window)
    page = Page(view)
    view.setPage(page)
    channel = QWebChannel(page)
    bridge = Bridge(ctrl)
    channel.registerObject('bridge', bridge)
    page.setWebChannel(channel)
    window.setCentralWidget(view)
    url = QUrl.fromLocalFile(str(base.ROOT / 'ui' / 'index.html'))
    url.setQuery('intro=0&motion=0')
    view.load(url)
    window.show()

    def js(code):
        box = []
        page.runJavaScript(f'JSON.stringify((() => {{ const CB = window.CB, app = CB?.app, $ = CB?.$; {code} }})() ?? null)', 0, box.append)
        until(lambda: box, 8)
        return json.loads(box[0]) if box and box[0] else None

    def inside(code):
        box = []
        hub.stations['xhs'].view.page().runJavaScript(f'JSON.stringify((() => {{ {code} }})() ?? null)', 0, box.append)
        until(lambda: box, 8)
        return json.loads(box[0]) if box and box[0] else None

    def until(test, seconds=12):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            value = test()
            if value:
                return value
            pump()
        return test()
    tally = {'all': 0, 'bad': 0}

    def say(ok, what, detail=''):
        tally['all'] += 1
        tally['bad'] += not ok
        print('ok  ' if ok else 'FAIL', what, '' if ok else detail, flush=True)

    def shot(name):
        if args.output:
            args.output.mkdir(parents=True, exist_ok=True)
            pump(500)
            window.grab().save(str(args.output / f'{name}.png'))
    row = "[...document.querySelectorAll('.site-row')].find(n => n.textContent.includes('小红书'))"

    say(until(lambda: js("return Boolean(app && $('#settings-toggle, #settings, [title^=\"设置\"]'))")), '界面开起来了', errors)
    pump(500)
    js("app.settings.open('sites')")
    say(until(lambda: js(f"return {row}?.querySelector('.btn')?.textContent") == '登录'), '没连的平台给「登录」')
    js(f"{row}.querySelector('.btn').click()")
    station = until(lambda: hub.stations.get('xhs'))
    say(until(lambda: station and station.docked and station.state == 'login'), '打开登录页', station and station.state)
    slot = js("const b = $('.site-slot').getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round)")
    where = station.view.geometry()
    say(slot == [where.x(), where.y(), where.width(), where.height()] and slot[2] > 1000 and slot[3] > 600, '网页正好盖在框里', (slot, where))
    say(js("return !app.settings.tab && !$('#site-page').hidden && $('.site-head .said').textContent") == '要登录', '抽屉收起，写着要登录')
    say(js("return $('#status-toggle').textContent.trim()") == '小红书要登录', '标题栏说哪家要登录', js("return $('#status-toggle').textContent"))
    shot('login')
    window.resize(1000, 700)
    say(until(lambda: station.view.width() == js("return Math.round($('.site-slot').getBoundingClientRect().width)") and station.view.width() < 1010), '改窗口大小，网页跟着走', station.view.geometry())
    window.resize(1280, 850)
    pump(300)

    signed['in'] = True
    inside("localStorage.guest = ''; setTimeout(() => location.href = '/chat', 30); return 1")
    say(until(lambda: js("return $('#site-page').hidden") and not station.docked, 25), '登录好了自己收起来', station.state)
    say(until(lambda: js("return $('#status-toggle').textContent.trim()") == '在读小红书'), '标题栏写着在读', js("return $('#status-toggle').textContent"))

    js("app.catalog.open(null, { filter: 'xhs' })")
    say(until(lambda: js("return [...document.querySelectorAll('.catalog-row')].some(n => n.textContent.includes('周南') && n.querySelector('.from')?.textContent === '红')")), '会话列表里有平台的人，带徽标')
    shot('catalog')
    js("[...document.querySelectorAll('.catalog-row')].find(n => n.textContent.includes('周南')).click()")
    say(until(lambda: ctrl.current_id == 'xhs:c-zhou' and js("return $('#main').textContent.includes('谢谢') && $('#main').textContent.includes('收到')"), 25), '点开就读到全文', ctrl.current_id)
    say(until(lambda: js("return !app.getState().current_session.loading && app.getState().current_session.active === true")), '读完了，能填入', js('return app.getState().current_session'))
    inside("return mock.receive('c-zhou', '周末有空一起拍照吗')")
    say(until(lambda: js("return $('#main').textContent.includes('周末有空一起拍照吗')")), '开着的会话来新消息')
    inside("return mock.receive('c-lin', '路上了吗')")
    say(until(lambda: any(m['text'] == '路上了吗' and m.get('preview') for m in ctrl.sessions.get('xhs:c-lin', {}).get('messages', []))), '别的会话来信只看列表那一句')
    say(inside("return mock.talks.get('c-lin').unread") == 1, '没点开就不标已读')

    ctrl.results['xhs:c-zhou'] = {'session_id': 'xhs:c-zhou', 'candidates': [{'text': f'合成建议 {i}', 'reason': '合成'} for i in range(5)], 'best_index': 0,
                                  'answers': {}, 'context_window': {'mode': 'latest', 'message_count': 3}}
    ctrl.emit()
    fill = "[...document.querySelectorAll('button')].find(n => n.textContent.trim() === '填入小红书' && !n.disabled)"
    say(until(lambda: js(f"return Boolean({fill})")), '建议上的按钮是「填入小红书」')
    shot('talk')
    js(f"{fill}.click()")
    say(until(lambda: inside("return document.querySelector('.xhs-im-input-bar-editor')?.innerText.trim()") == '合成建议 0', 20), '写进了输入框')
    say(until(lambda: station.docked and js("return !$('#site-page').hidden")), '网页亮出来等人按发送')
    pump(600)
    say(inside('return window.__submits || 0') == 0 and station.docked, '没有替人按发送，也不自己收起来')
    shot('filled')
    js("$('.site-head .icon-btn').click()")
    say(until(lambda: not station.docked and js("return $('#site-page').hidden")), '返回')

    js("app.settings.open('sites')")
    until(lambda: js(f"return Boolean({row}?.querySelector('[title=\"退出登录\"]'))"))
    js(f"{row}.querySelector('[title=\"退出登录\"]').click()")
    until(lambda: js("return [...document.querySelectorAll('dialog[open] button')].some(n => n.textContent.trim() === '退出登录')"))
    js("[...document.querySelectorAll('dialog[open] button')].find(n => n.textContent.trim() === '退出登录').click()")
    say(until(lambda: 'xhs' not in hub.stations and not any(k.startswith('xhs:') for k in ctrl.sessions)), '退出登录，读到的一起清掉', list(ctrl.sessions))
    say(until(lambda: not (Path(folder.name) / 'social' / 'xhs').exists(), 15), '登录信息从磁盘上清掉', [str(p) for p in (Path(folder.name) / 'social').glob('*')])
    say(not errors, '界面没有报错', errors)
    ctrl.close()
    pump(600)
    print(f"{tally['all'] - tally['bad']}/{tally['all']} 通过", flush=True)
    os._exit(1 if tally['bad'] else 0)


if __name__ == '__main__':
    main()
