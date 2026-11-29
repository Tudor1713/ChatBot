# ChatBot 工程检查点

2026-11-29，2.7.1。本文件只记录工程事实，不保存私人路径、会话内容或凭证。

- Windows 桌面应用：Python/PySide6 + 本地 QtWebEngine/QtWebChannel；当前界面为单工作台和模型/自动回复/记忆/外观四个设置页。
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
- 界面两处入口：工作台判断条下的「参考」chip 行（`personaStrip`）与设置抽屉第五页「人物」（`personaTab`）；两处共用 `personaCard/personaToggle`，选择后需「重新分析／换一批」才生效。出处链接只允许打开卡片自带的 GitHub 地址。
- 2.7.1 验证：511 项单元测试（2 项平台跳过，含 13 项 `tests/test_draft_forward.py`）、打包后离线自检 14 项通过；用合成对话经本机低价网关对比新旧提示词各两次（旧版重提早先话题、照抄刚说的话；新版五条留在当前话题）。本机安装版已换成 2.7.1，数据文件哈希未变；GitHub v2.7.1 已正式发布（Windows、macOS、release 三项任务通过，Windows ZIP 与 SHA256SUMS 一致；实连更新检查 2.7.0→available、2.7.1→current）。2.7.0 人物卡片此前未推送，随本次一并公开（单独提交）。未用真实聊天验证，未对真实联系人发送。
- 2.7.0 验证：498 项单元测试（2 项平台跳过，含 12 项 `tests/test_personas.py`）通过；--demo 合成截图检查工作台 chip、人物页与选择弹窗。未用付费模型验证生成质量，未对真实联系人发送。
- 2.6.1 验证：Windows 最终本机构建 486 项测试（2 项平台跳过）、14 项合成 UI 检查与 14 项打包自检通过；Windows/macOS 云端构建、UI、自检和发行扫描均通过，GitHub v2.6.1 已正式发布。真实收费模型、微信实际填入/发送未验证。

构建前运行源码隐私扫描与单元测试，使用 `scripts/build.ps1`。真实私聊窗口不截图；不得用收费推理验证改动。
