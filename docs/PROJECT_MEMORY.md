# ChatBot 工程检查点

2026-12-31，2.9.0。README 的工作台配图来自 --demo，已人工核对并登记哈希。本文件只记录工程事实，不保存私人路径、会话内容或凭证。

- Windows 桌面应用：Python/PySide6 + 本地 QtWebEngine/QtWebChannel；当前界面为单工作台（左页聊天、右页解读与回复）和模型/平台/自动回复/记忆/人物/外观六个设置页。
- 产品名称与构建统一为 ChatBot，规格为 `ChatBot.spec`，源码入口 `启动ChatBot.cmd`，程序 `ChatBot.exe`；版权与归属为本项目 ChatBot。
- 用户数据在安装目录 `data/`；更新二进制不得覆盖数据。旧文档与生成物已归档到任务工作区。
- `desk/instance.py` 使用按数据目录隔离的文件锁和本机 socket，重复启动激活已有窗口。
- `controller.emit()` 在 16 毫秒窗口合并更新；关闭停止状态定时器，bootstrap 仍返回即时快照。
- `ui/timeline.js` 以 200 条为初始窗口，按需展开和自动揭示定位消息；复用未变化消息节点；签名需排序对象字段以适配 Qt QVariant 字段顺序。
- `--safe-start` 只在内存抑制启动自动任务；截图只能使用 `--demo`。
- 2.6.1：CaptureService.configure 同步来源但不启动观察；构造与保存设置时调用，修复读取会话后手动填入误报未连接。当前建议与历史建议均有合成回归。
- updates.py 只读取固定 GitHub 仓库的正式发布信息；启动延迟和 6 小时定时检查，设置底部手动检查。下载和覆盖由用户执行，保留 data；发版见 docs/RELEASING.md。
- 2.7.1 起草「往前接」：`draft._material` 把消息拆成 `earlier` 和末尾的 `now`（`recent_start`：从末尾往前遇 30 分钟空档停，8–24 条；空档后不足 8 条只补到 8 条），`now` 放 JSON 最后并带 `my_lines`；提示词要求先写 `said` 再写 candidates、五条留在当前话题、换话题只进 topics。语气样本 `my_tone_examples` 取 now 之前的话（原 `my_short_message_examples` 取最近 12 句，正是复读来源）。`drop_echoes` 去掉与 now 中某句二字片段重合 ≥70% 的候选（至少留 2 条）；排序题加了惩罚复述。判断请求的 state 不变。
- 2.7.0 参考人物：内置卡片在 `core/personas.py`（7 位人物 + 2 套方法），只描述思路、句式和分寸，出处与 MIT 许可记在 `THIRD_PARTY_NOTICES.md`；例句是为该语气另写的示范，不引用本人原话。
- 选择存 `data/config.json` 的 `personas`（逗号分隔 id，最多 3 张，`store.set_personas` 只改这一项，不动凭证）。卡片块由 `personas.prompt_block` 生成，在 controller 里拼到 `cfg['style']`，只进入起草请求（判断请求的 state 不含），`draft._draft_response` 的 writing_style 上限放宽到 6000。无人值守的自动回复不加卡片，避免在真人对话里换人设。
- 界面入口两处：回复标签右侧的「我自己的语气 / 人物名」与设置抽屉「人物」页，都在 `ui/people.js`；选择后要重新分析或换一批才生效。出处链接只允许打开卡片自带的 GitHub 地址。
- 2.8.0 前端重写：`theme.css` + `app.css` 两份样式，`kit.js`（控件）→ `talk/read/catalog/auto/people/settings/model-picker.js`（各区）→ `app.js`（RPC、状态合并、窗口）。普通脚本，挂在 `window.CB`，因为 file:// 下不能用 ES 模块。`read.js` 按区块签名更新，正在改字时不换内容。类名 `.judgment-strip`、`.regen-row`、`.timeline-more`、`.message-hit` 被 `scripts/smoke_chatbot.py` 使用，改名要一起改。
- 2.8.0 起草：`engine.analyze` 让起草、判断、排序、翻话题并行，`on_partial` 哪步先好先交；`tasks.ModelTasks.listen` 转给 `controller._on_partial`。`focus.py` 裁出正在聊的一段，`recall.py` 单独翻一周找话题和记忆（第一次、攒够 12 条或隔 6 小时才翻）。换一批带 `redo={ask,last}`，对话没变时沿用上次判断。
- `fill_reply` 可带 `edited`（用户在卡片里改过的字，最多 2000 字）；原建议仍须与当前一致，否则拒绝。
- 2.8.0 开场：`ui/opening.webm`（AV1 10 bit；QtWebEngine 没有 H.264，VP9 是软解）。`main.py` 按设置在网址带 `intro=0` / `motion=0`，影片不等桥接就能放；`opening.js` 的 `LEAVE_AT` 是标志画完的时刻。影片工程和重做步骤在本机 `work/opening-film/README.md`；换片后跑它的 `apply.py`，会同时登记 `REVIEWED_ASSETS`。
- 2.8.1 开场声音：`ui/opening.ogg`（Opus，10.4 秒，−24 LUFS），`opening.js` 里影片是主时钟，差过 90 毫秒才拉回；影片载入时先以 0.0005 的音量播放，等声卡走起来再开始；写成 0 时 Chromium 不打开声卡，第一次出声会停约 0.3 秒，静音测试和声卡还热着时都看不出来。`main.py` 必须显式把 `PlaybackRequiresUserGesture` 设为 False：默认读出来就是 False，但不写这一句 Chromium 仍会拒绝首次点击前的声音，而且只表现为没声。换声音后要更新 `REVIEWED_ASSETS` 的 SHA-256。
- 2.9.0 平台：小红书、抖音、X 走「内嵌官方网页 + 读 DOM + 在页面里写」，代码在 `src/desk/social/`，会话编号是 `站:站内 id`。不逆向接口：签名常变，且 X 的私信端到端加密，只有网页自己解得开。没连过的站不建浏览器环境。
- 2.9.0 读取：默认只看会话列表那一句，合成 `preview:` 开头的临时消息（`preview: True`，不触发自动回复，因为没有真编号）；读到全文后整批换掉。只有用户正看着（窗口在前）、在自动回复名单里或开了 `social_read` 才点开会话，否则 25 秒后退回收件箱，免得替用户标已读。
- 2.9.0 发送：`hub.ask(sid,'send',text,expect)` 要求对方最新一条仍是 `expect`，否则抛 `Moved`，记为跳过不算失败；点下后看不到结果只记待确认，不重发；输入框里有用户自己写的字时不覆盖。登录、验证码、X 聊天密码一律停下交给用户。
- 2.9.0 界面坑：平台网页是盖在界面上的原生控件，任何网页弹层都会被它挡住，所以打开设置、会话目录前先 `sites.close()`；窗口窄时整体缩小页面，否则站点会换成手机版。改页面读取规则后先跑 `scripts/smoke_social.py`，改界面跑 `scripts/smoke_social_ui.py`。
- 2.9.0 状态：仿真站收发与界面全程 verified；三站真实页面的未登录识别 verified；登录后的真实页面 partial（没有用真账号走过，站点改版时先看 `page/<站>.js` 的选择器）；真实联系人填入与发送、macOS 真机未验证。2026-12-31 发布检查：单测 563 项（跳过 2 项），仿真 92 项、平台界面 23 项、工作台 14 项通过。
- 2.8.0 验证：534 项单元测试、14 项合成界面检查通过；本机假接口跑通分析、改字填入、换一批和出错重试；开场在 Qt 里实播 452 帧掉 2 帧，11 种情形通过。未对真实联系人填入或发送。发行包扫描按文件名拒绝含 token/secret/credential 的文件（样式变量因此叫 `theme.css`），推送前先在本机跑一次 `scripts/package_portable.py`。GitHub v2.8.0 已于 2026-12-24 正式发布（Windows、macOS、release 三项任务通过，两个 ZIP 与各自校验文件一致；实连更新检查 2.7.1→available、2.8.0→current）；2.7.2 用量账本随本次公开（单独提交）。`post_json` 的重试时限改为不超过上限，修掉浮点舍入造成的偶发测试失败。
- 2.7.1 验证：511 项单元测试（2 项平台跳过，含 13 项 `tests/test_draft_forward.py`）、打包后离线自检 14 项通过；用合成对话经本机低价网关对比新旧提示词各两次（旧版重提早先话题、照抄刚说的话；新版五条留在当前话题）。本机安装版已换成 2.7.1，数据文件哈希未变；GitHub v2.7.1 已正式发布（Windows、macOS、release 三项任务通过，Windows ZIP 与 SHA256SUMS 一致；实连更新检查 2.7.0→available、2.7.1→current）。2.7.0 人物卡片此前未推送，随本次一并公开（单独提交）。未用真实聊天验证，未对真实联系人发送。
- 2.7.0 验证：498 项单元测试（2 项平台跳过，含 12 项 `tests/test_personas.py`）通过；--demo 合成截图检查工作台 chip、人物页与选择弹窗。未用付费模型验证生成质量，未对真实联系人发送。
- 2.6.1 验证：Windows 最终本机构建 486 项测试（2 项平台跳过）、14 项合成 UI 检查与 14 项打包自检通过；Windows/macOS 云端构建、UI、自检和发行扫描均通过，GitHub v2.6.1 已正式发布。真实收费模型、微信实际填入/发送未验证。

构建前运行源码隐私扫描与单元测试，使用 `scripts/build.ps1`。真实私聊窗口不截图；不得用收费推理验证改动。
