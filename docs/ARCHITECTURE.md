# ChatBot 前后端结构

ChatBot 是本地桌面应用：PySide6 提供窗口与事件循环，QtWebEngine 运行本地 HTML/CSS/JavaScript，QtWebChannel 在界面和 Python 控制器之间传递 JSON 请求及状态。

## 前端

- `ui/index.html`：离线资源入口和 CSP；聊天文本使用 textContent，固定本地图标才使用 innerHTML。
- `ui/app.js`：RPC、状态合并、窗口栏、小窗切换和快捷键；`ui/kit.js` 是各处共用的按钮、开关、对话框与轻提示。
- `ui/talk.js` 左页（会话切换、消息、媒体），`ui/read.js` 右页（对这段话的解读、五条回复、话题、之前写过的）。
- `ui/settings.js`、`auto.js`、`people.js`、`catalog.js`、`model-picker.js`：设置抽屉各页、自动回复、参考人物、会话目录、模型选择。
- `ui/opening.js`、`opening.css`、`opening.webm`、`opening.ogg`：开场影片和它的声音（影片本身没有音轨，声音跟着影片的时间走）。盖在界面上放，标志落进标题栏后移除，余音放完为止；网址带 `intro=0` 时不建。影片工程在本机 `work/opening-film`，不进源码仓库。
- `ui/sites.js`：平台名与徽标、「平台」设置页、占住正文的平台网页。网页是桌面端的一层原生控件，界面只画边框，用 `social_show` 报告位置。
- `ui/timeline.js`：200 条初始窗口、按需展开、按 ID 复用消息 DOM；Qt 字段排序不影响内容比较。
- `ui/theme.css`：字号、间距、颜色和动效变量（三种纸色）；`ui/app.css`：唯一的版面样式。

## 后端

- `src/main.py`：参数、Qt 窗口、托盘、离线浏览器与启动流程。
- `src/desk/instance.py`：每个数据目录独立锁和本机激活通道。
- `src/desk/bridge.py`：请求结构校验、Future 结果、脱敏错误返回。
- `src/desk/controller.py`：会话状态、任务协调、16 毫秒合并状态更新；bootstrap 直接返回当前快照。
- `src/desk/tasks.py`：可终止的模型子进程与限额后台任务。
- `src/desk/store.py`、`local_account.py`：配置、加密凭证及本机只读连接。
- `src/desk/wechat_sqlcipher.py`、`wechat_db_source.py`：只读 SQLCipher 数据来源。
- `src/desk/social/`：小红书、抖音、X。`browser.py` 每站一个独立的持久浏览器环境；`page/*.js` 读页面、写输入框；`feed.py` 比较前后两次快照，得出新消息；`hub.py` 排队做事并管登录状态；`link.py` 是控制器这一侧（会话、目录、填入、自动回复）；`images.py` 只从各站自己的图片域名取图。
- `src/core/focus.py`、`recall.py`：从整段聊天里分出正在聊的这一段，并按话题找回更早的相关记录。
- `src/core/`：模型协议、上下文整理、回复候选、记忆、说话方式和内置参考人物卡片（`personas.py`）。

## 设计边界

界面显示条数与模型分析窗口分开：前端按需显示不删消息，也不缩小后端已加载的上下文。模型请求与耗时读取在后台执行；发送仍经过已有会话核验、名单及限额控制。

平台只走官方网页：登录、验证码和聊天密码都由用户在网页里自己完成，ChatBot 不经手也不绕过。发送前核对会话和对方最新一条消息，点下发送后看不到结果只记待确认，不重发。

现有控制器较大，历史模块仍保留以兼容已有数据与测试。本轮集中修复启动、渲染、桥接和资源管理，没有宣称完成整个项目的模块化重写。
