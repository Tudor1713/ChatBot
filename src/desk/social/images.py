"""从平台自己的图片域名取图。只认名单里的域名，跳到别处就不要了。"""
from __future__ import annotations

import base64
import urllib.error
import urllib.request

from ..stickers import sniff_image
from .sites import SITES, host_in

LIMIT = 12 * 1024 * 1024


def fetch(site: str, url: str, timeout: float = 12.0):
    home = SITES[site]

    class SameHosts(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, request, stream, code, message, headers, target):
            return super().redirect_request(request, stream, code, message, headers, target) if host_in(target, home.media) else None

    if not host_in(url, home.media):
        raise RuntimeError('图片地址不是这个平台的')
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'image/*', 'Referer': home.inbox})
    try:
        with urllib.request.build_opener(SameHosts()).open(request, timeout=timeout) as response:
            data = response.read(LIMIT + 1)
    except (urllib.error.URLError, OSError, ValueError):
        raise RuntimeError(f'{home.label}的图片没有取到') from None
    return checked(data)


def checked(data: bytes):
    mime = sniff_image(data) if data and len(data) <= LIMIT else None
    if not mime:
        raise RuntimeError('这张图打不开')
    return data, mime


def unpack(data_url: str):
    try:
        return checked(base64.b64decode(str(data_url).split(';base64,', 1)[1], validate=True))
    except (IndexError, ValueError):
        raise RuntimeError('这张图打不开') from None
