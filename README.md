# ChatBot 2.8.0

本地微信对话助手。以聊天记录为上下文，生成可检查的判断、候选回复、话题建议与会话记忆。Windows 使用 Python/PySide6 后端和本地 HTML/JavaScript 界面。

[下载 Windows 版](https://github.com/Tudor1713/ChatBot/releases/latest) · [版本发布与升级](docs/RELEASING.md)

## 启动

安装目录运行 `ChatBot.exe`，或双击桌面 `ChatBot` 快捷方式。源码目录也提供 `启动ChatBot.cmd`。同一份数据只运行一个实例；重复启动会唤回原窗口。

工作台保留一个主界面，设置抽屉提供模型、自动回复、记忆、人物和外观五页。首次使用请填写自己的 Base URL、模型名与 API Key；旧用户保留原来的加密凭证。前端按需显示聊天记录，不改变后台分析使用的上下文。

## 2.8.0 更新

- 界面重做成一本摊开的书：左页是聊天，右页先用一两句话说清对方的意思，再给五条回复。
- 回复可以直接在卡片里改，改完的那句填进微信。
- 回复写好就先显示，不等判断和话题；每次都先弄清对方在等什么，再决定怎么回。
- 新的开场影片：月夜海面下的两头鲸，一声传给另一声，最后落成标志。

## 数据与更新

用户配置、加密凭证、记忆和历史在安装目录 `data/`，更新程序时保留该目录。自动回复只有明确开启后才使用；验证版本用合成数据和本机模型模拟服务，避免收费调用。

自动检查仅获取公开 GitHub 版本信息，不上传任何聊天或密钥。新用户的发行包不含个人配置和数据。数据库模式需要有效的本机连接配置；也可选择微信窗口 OCR 或导入归档。

## 开发资料

- [前后端结构](docs/ARCHITECTURE.md)
- [构建与检查](docs/DEVELOPMENT.md)
- [数据说明](docs/PRIVACY.md)
- [发行说明](docs/releases/2.8.0.md)
- [工程检查点](docs/PROJECT_MEMORY.md)
- [验证记录](docs/testing/ChatBot.tdd.md)

项目内容、代码与文档均归属本项目 ChatBot，版权声明见 `LICENSE`；运行时依赖的来源与许可证见 `THIRD_PARTY_NOTICES.md`。
