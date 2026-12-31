"""一个站一个独立的浏览器环境。平时在屏幕外照常渲染，要登录或自己看的时候搬进主窗口。

登录都在官方页面里由用户自己完成；这里不读密码框，也不改网页认人的那些信息，
只把 UA 里 Qt 自己的那一截去掉，不然有的站会说浏览器不支持。
"""
from __future__ import annotations

import re
from pathlib import Path

from PySide6.QtCore import QRect, Qt, QTimer, QUrl, Signal
from PySide6.QtGui import QColor, QDesktopServices
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView

from .sites import host_in

OFFSCREEN = (1200, 860)


def make_profile(site, directory: Path, parent=None):
    profile = QWebEngineProfile(f'chatbot-{site.id}', parent)
    profile.setPersistentStoragePath(str(directory / 'web'))
    profile.setCachePath(str(directory / 'cache'))
    profile.setHttpCacheMaximumSize(80 * 1024 * 1024)
    profile.setPersistentCookiesPolicy(QWebEngineProfile.PersistentCookiesPolicy.ForcePersistentCookies)
    profile.setHttpUserAgent(re.sub(r'QtWebEngine/\S+\s*', '', profile.httpUserAgent()))
    profile.setHttpAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8')
    profile.setPushServiceEnabled(False)
    profile.downloadRequested.connect(lambda item: item.cancel())
    return profile


def _tune(page):
    settings, attribute = page.settings(), QWebEngineSettings.WebAttribute
    for name, value in ((attribute.JavascriptCanOpenWindows, True), (attribute.LocalContentCanAccessRemoteUrls, False),
                        (attribute.LocalContentCanAccessFileUrls, False), (attribute.PluginsEnabled, False),
                        (attribute.FullScreenSupportEnabled, False), (attribute.ScreenCaptureEnabled, False),
                        (attribute.WebRTCPublicInterfacesOnly, True), (attribute.PlaybackRequiresUserGesture, True),
                        (attribute.AutoLoadIconsForPage, False)):
        settings.setAttribute(name, value)
    settings.setUnknownUrlSchemePolicy(QWebEngineSettings.UnknownUrlSchemePolicy.DisallowUnknownUrlSchemes)
    page.setAudioMuted(True)
    page.permissionRequested.connect(lambda permission: permission.deny())


class _QuietPage(QWebEnginePage):
    """网页自己的弹窗和日志一律不出声；日志里可能带着聊天内容。"""

    def javaScriptConsoleMessage(self, level, message, line, source):
        pass

    def javaScriptAlert(self, url, message):
        pass

    def javaScriptConfirm(self, url, message):
        return False

    def javaScriptPrompt(self, url, message, default):
        return False, ''


class _Popup(_QuietPage):
    """网页要开的新窗口：第三方登录留在这里开，其余的链接交给系统浏览器。"""

    def __init__(self, profile, site, parent):
        super().__init__(profile, parent)
        self.site, self.view = site, None
        _tune(self)
        self.windowCloseRequested.connect(self.finish)
        QTimer.singleShot(20000, lambda: self.view is None and self.finish())

    def acceptNavigationRequest(self, url, kind, main):
        if not main or url.scheme() in ('about', 'blob'):
            return True
        if host_in(url.toString(), self.site.popups) and self.site.popups:
            self.reveal()
            return True
        if url.scheme() == 'https' and self.view is None:
            QDesktopServices.openUrl(url)
            QTimer.singleShot(0, self.finish)
        return False

    def reveal(self):
        if self.view is not None:
            return
        self.view = view = QWebEngineView()
        view.setAttribute(Qt.WidgetAttribute.WA_QuitOnClose, False)
        view.setWindowTitle(self.site.name)
        view.setPage(self)
        view.resize(520, 680)
        view.show()

    def finish(self):
        view, self.view = self.view, None
        if view is not None:
            view.close()
            view.deleteLater()
        self.deleteLater()


class SitePage(_QuietPage):
    def __init__(self, profile, site, parent=None):
        super().__init__(profile, parent)
        self.site = site
        _tune(self)

    def acceptNavigationRequest(self, url, kind, main):
        if not main:
            return url.scheme() in ('https', 'http', 'about', 'blob', 'data')
        if url.scheme() == 'about' or host_in(url.toString(), self.site.hosts):
            return True
        if kind == QWebEnginePage.NavigationType.NavigationTypeLinkClicked and url.scheme() == 'https':
            QDesktopServices.openUrl(url)
        return False

    def createWindow(self, kind):
        return _Popup(self.profile(), self.site, self)


class SiteView(QWebEngineView):
    crashed = Signal()

    def __init__(self, site, directory: Path):
        super().__init__()
        self.site, self.profile_ = site, make_profile(site, directory)
        self.setAttribute(Qt.WidgetAttribute.WA_QuitOnClose, False)    # 屏幕外这一扇不算「最后一个窗口」
        self.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivating, True)
        page = SitePage(self.profile_, site, self)
        page.setBackgroundColor(QColor('#ffffff'))
        page.renderProcessTerminated.connect(lambda *_: self.crashed.emit())
        self.setPage(page)
        self.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self.home = None
        self.tuck()

    def tuck(self):
        """搬回屏幕外。窗口算是开着的，网页就会照常收消息。"""
        self.hide()
        self.setParent(None)
        self.setAttribute(Qt.WidgetAttribute.WA_DontShowOnScreen, True)
        self.home = None
        self.setZoomFactor(1.0)
        self.resize(*OFFSCREEN)
        self.show()

    def dock(self, window, rect: QRect):
        """搬进主窗口的这一块；地方窄就把网页整体缩小，免得它换成手机版。"""
        if self.home is not window:
            self.hide()
            self.setAttribute(Qt.WidgetAttribute.WA_DontShowOnScreen, False)
            self.setParent(window)
            self.home = window
        self.setGeometry(rect)
        self.setZoomFactor(max(.45, min(1.0, rect.width() / self.site.width)))
        self.show()
        self.raise_()

    def go(self, url):
        self.load(QUrl(url))

    def destroy_all(self):
        """先放掉网页再放掉环境，顺序反了 Qt 会报警。"""
        page, profile = self.page(), self.profile_
        self.hide()
        page.setParent(None)
        page.deleteLater()
        self.deleteLater()
        QTimer.singleShot(200, profile.deleteLater)
