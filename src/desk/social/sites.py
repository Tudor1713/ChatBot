"""三个站的固定资料。会话编号是「站:站内会话 id」，一个站同时只登录一个账号。"""
from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import quote, urlsplit


@dataclass(frozen=True)
class Site:
    id: str
    name: str
    inbox: str                  # 私信页
    login: str                  # 没登录时去哪儿
    hosts: tuple                # 主页面只能停在这些域名
    media: tuple                # 图片只从这些域名取
    popups: tuple = ()          # 用第三方账号登录时弹出来的窗口
    thread: str = ''            # 能直接打开某个会话的网址
    limit: int = 500            # 一条最多写多少字
    width: int = 1200           # 网页在这个宽度以下会换成手机版

    @property
    def label(self):
        """后面接中文时用：字母和汉字之间空一格。"""
        return self.name + (' ' if self.name.isascii() else '')


SITES = {site.id: site for site in (
    Site('xhs', '小红书', 'https://www.xiaohongshu.com/chat', 'https://www.xiaohongshu.com/explore',
         hosts=('xiaohongshu.com',), media=('xhscdn.com', 'xiaohongshu.com'),
         thread='https://www.xiaohongshu.com/chat/{id}', limit=500),
    Site('douyin', '抖音', 'https://www.douyin.com/chat', 'https://www.douyin.com/chat',
         hosts=('douyin.com',), media=('douyinpic.com', 'byteimg.com', 'douyin.com', 'douyinstatic.com'), limit=500),
    Site('x', 'X', 'https://x.com/i/chat', 'https://x.com/i/chat',
         hosts=('x.com', 'twitter.com'), media=('twimg.com', 'x.com'),
         popups=('accounts.google.com', 'appleid.apple.com', 'x.com', 'twitter.com'), thread='https://x.com/i/chat/{id}', limit=2000),
)}


def host_in(url: str, domains) -> bool:
    """https 且正好是这些域名或其子域名。"""
    try:
        parts = urlsplit(str(url))
        host = (parts.hostname or '').lower()
    except ValueError:
        return False
    return parts.scheme == 'https' and any(host == name or host.endswith('.' + name) for name in domains)


def is_social(source) -> bool:
    return source in SITES


def thread_url(site: Site, thread: str) -> str:
    ident = thread.replace(':', '-') if site.id == 'x' else thread
    return site.thread.format(id=quote(ident, safe='')) if site.thread else ''


def session_id(site: str, thread: str) -> str:
    return f'{site}:{thread}'


def site_of(ident) -> str | None:
    head, mark, tail = str(ident or '').partition(':')
    return head if mark and tail and head in SITES else None


def thread_of(ident) -> str:
    return str(ident).partition(':')[2]
