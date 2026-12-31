"""小红书、抖音、X 的私信。

三家都没有面向个人账号的私信接口，这里用它们自己的网页：每家一个独立的浏览器环境，
在屏幕外开着官方私信页，读页面上已经显示出来的会话和消息，回复也写进同一个页面的输入框。

    sites.py   三个站的固定资料和会话编号
    clock.py   页面上的时间文字 → 时间戳
    feed.py    两次快照之间发生了什么（纯逻辑）
    page/      读写页面的脚本，每站一份
    browser.py 浏览器环境和页面（只有这里碰 QtWebEngine）
    hub.py     把上面几件拼起来，对外说采集服务同样的话
"""
from .sites import SITES, Site, is_social, session_id, site_of, thread_of

__all__ = ['SITES', 'Site', 'is_social', 'session_id', 'site_of', 'thread_of']
