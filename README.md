# ChatBot · 桌面对话助手

[下载 Windows 与 macOS 版](https://github.com/Tudor1713/ChatBot/releases/latest) · [2.9.0 更新记录](docs/releases/2.9.0.md) · [数据如何使用](docs/PRIVACY.md) · [开发指南](docs/DEVELOPMENT.md)

对方说「开头有点抽象，今晚能过一遍吗？」一条消息里有两件事。ChatBot 把原话放在左页，右页把需要回应的事拆开。你可以直接答应，先追问场景，或改约一个时间。五条草稿各有不同的接法，挑中一句就能就地改字。

![ChatBot 演示模式，左页是项目讨论，右页是对话解读和五种回复方案](docs/images/workspace.png)

*演示模式中的虚构会话。图中所有消息和建议都来自内置样例。*

## 从一条消息开始

| 你想做的事 | 在工作台里 |
| --- | --- |
| 找到这次谈话的重点 | 对照原文和右页的解读，展开「依据」回看上下文 |
| 换个说法 | 在选中的卡片上修改，或输入「先别答应」「更短一点」换一批 |
| 接起以前的话题 | 打开「话题」看之前提过的事，在「目的与记忆」里维护这段关系的背景 |
| 留给自己最后决定 | 复制文字，或把改好的草稿填入聊天输入框，确认之后再发 |

起草、判断和话题整理可以同时进行。哪一部分先完成，哪一部分就先显示。新消息到达时，正在编辑的文字会保留。自动回复需要单独开启，可按会话设置名单、间隔和条数上限。

## 2.9.0 的消息来源

- **微信**　Windows 支持窗口识别、已有的本机数据库连接和导入归档。macOS 可使用导入记录，原生微信窗口读取与发送限 Windows。
- **小红书、抖音、X**　「设置 → 平台」里分别打开官方网页登录。默认先读列表预览，打开会话或加入自动回复名单后再读取正文。各站点的登录状态分开保存。
- **网页接入的验证范围**　三个站点均使用本地仿真页检查过会话读取、填入和发送流程。真实账号登录后的页面与真实联系人收发尚未验证。网页改版可能影响识别，详见[本版记录](docs/releases/2.9.0.md)。

## 安装与升级

1. 在[正式发行页](https://github.com/Tudor1713/ChatBot/releases/latest)选择 Windows ZIP 或 macOS 对应架构的 ZIP，完整解压。Windows 运行 `ChatBot.exe`，macOS 打开 `ChatBot.app`。
2. 首次在「设置 → 模型」填写服务地址、模型名和 API Key。选择会话来源，先用一条对话试写草稿。
3. Windows 升级时先退出程序，保留原目录里的 `data/`，再替换程序文件。更新入口只检查正式版本，下载和安装由你确认。[升级与校验方法](docs/RELEASING.md)

配置、会话记忆和历史保存在本机。启用分析时，所需的对话上下文会发给你选择的模型服务。GitHub 版本检查只读取公开发行信息。各项数据的保存位置与使用范围见[数据说明](docs/PRIVACY.md)。

## 开发与演示

项目使用 Python、PySide6 和 QtWebEngine。按[开发指南](docs/DEVELOPMENT.md)准备好环境后，可以用内置示例查看界面，也可以离线检查消息处理逻辑。

```powershell
.\.venv\Scripts\python.exe src/main.py --demo
.\.venv\Scripts\python.exe -m unittest discover -s tests
.\.venv\Scripts\python.exe scripts/smoke_social.py
```

[程序结构](docs/ARCHITECTURE.md) · [测试记录](docs/testing/ChatBot.tdd.md) · [版本历史](CHANGELOG.md) · [工程记录](docs/PROJECT_MEMORY.md) · [许可](LICENSE) · [第三方依赖](THIRD_PARTY_NOTICES.md)
