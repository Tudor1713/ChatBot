# Third-party notices

ChatBot 是独立开发的桌面应用，不代表任何第三方产品或服务，也不代表微信官方。

本文件只记录本项目运行时使用的外部依赖及其许可证；依赖的许可文本随程序存放在应用目录的 `licenses/` 下。

## Runtime components

Python (PSF), PySide6 / Qt (LGPLv3 or commercial), RapidOCR (Apache-2.0), ONNX Runtime (MIT), NumPy (BSD), Windows Capture (MIT), Pillow (HPND), and their transitive dependencies retain their respective licenses. Qt libraries are dynamically linked and are distributed as replaceable files in this application directory or macOS bundle. Corresponding upstream source is available from https://code.qt.io/cgit/pyside/pyside-setup.git/ and https://code.qt.io/cgit/qt/ . Installed package metadata and license files are preserved where provided by packaging hooks.

Work Agent 的 PDF 文字提取使用 `pypdf`（BSD-3-Clause，https://github.com/py-pdf/pypdf）。打包时保留其许可文件；扫描版 PDF 不会被误写为已有可读取文字。

WeFlow integration uses its local documented HTTP interface. No database-key extraction binaries or proprietary third-party components are redistributed by this application.

The optional local WeChat database reader uses `sqlcipher3` (Python binding: zlib/libpng-style license in its distributed LICENSE; PyPI metadata: MIT) and SQLCipher (BSD-3-Clause). Source: https://github.com/coleifer/sqlcipher3 and https://github.com/sqlcipher/sqlcipher . 适配器只读取本机当前已配置账号的本机配置数据库，不打包任何第三方专有组件；其数据库密钥仅保存在内存中，不写入 ChatBot 设置，也不生成明文数据库副本。

Some WeChat text payloads are Zstandard-compressed; `zstandard` (BSD-3-Clause, https://github.com/indygreg/python-zstandard) decodes those payloads locally with a bounded output size. Undecodable content is not treated as a replyable text message.

## Noto Sans SC

The UI bundles unmodified Noto Sans SC from Google Fonts under SIL Open Font License 1.1. The copyright and complete license are preserved in `ui/fonts/OFL.txt`. Source, pinned checksum, and build-time download details are in `ui/fonts/README.md`. Headings use a weight-600 GB2312 subset of Noto Serif SC (same license) and figures use IBM Plex Mono (SIL OFL 1.1, `ui/fonts/OFL-IBMPlexMono.txt`). No proprietary Windows font is redistributed.

## macOS credentials and speech

macOS credential storage uses `keyring` (MIT) with its system Keychain backend. Its packaged dependencies retain their licenses, including importlib_metadata/zipp (Apache-2.0), jaraco.classes/context/functools (MIT), and more-itertools (MIT). Sources and license metadata accompany the runtime. System speech uses the dynamically linked Qt TextToSpeech module and the installed operating-system voice; no voice-cloning model or third-party voice dataset is included.

## Native libraries

OpenCV (Apache-2.0) and its platform-specific native dependencies are bundled by its official wheels. Their `LICENSE` and `LICENSE-3RD-PARTY` files are included with the runtime licenses. On macOS, the replaceable GnuTLS library (LGPL-2.1-or-later) includes public cryptographic self-test vectors. The distribution audit recognizes only complete vectors with reviewed SHA-256 values in that specific native library; other private-key payloads remain rejected. The vectors were compared with [GnuTLS upstream self-tests](https://github.com/gnutls/gnutls/blob/99189278b2938188607e7d0d20bc80cc29b16a9d/lib/crypto-selftests-pk.c). No user credential is accepted through this rule.

## 参考人物卡片（人格蒸馏 Skill）

「人物」页内置的 9 张卡片是从下列公开开源项目（均为 MIT 许可）的公开提示词与调研笔记里**重新整理**的短卡，不是原文照搬，也不包含任何真人聊天记录、肖像或隐私数据。卡片只描述可迁移的思路、句式与分寸；卡片内的例句是按该语气另写的示范，不是本人原话。程序不扮演这些人物，提示词明确要求不自称是本人、不提名字、不堆口头禅。

- 童锦程视角 Skill — https://github.com/hotcoffeeshake/tong-jincheng-skill （MIT，Copyright (c) 2026 hotcoffeeshake）
- 蔡康永沟通处世 Skill — https://github.com/Raymondhou0917/kangyongcai-skill （MIT，Copyright (c) 2026 Raymond Hou）
- 高情商沟通技能集（何炅、黄渤、汪涵、贾玲相关章节）— https://github.com/Asaceoo/gaoqiangshang-skills （MIT，Copyright (c) 2026 Asaceoo）
- 名人视角 Skills（郭德纲）— https://github.com/konglong87/hall-of-fame （MIT，Copyright (c) 2026 恐龙创新部）
- 人情世故 Skill — https://github.com/IvyYang1999/renqing-shigu-skill （MIT，Copyright (c) 2026 Ivy Yang）
- 情圣 · 社交表达与恋爱教练 Skill — https://github.com/tomwong001/qingsheng-skill （MIT，Copyright (c) 2026 tomwong001 and qingsheng-skill contributors）

这些项目与其涉及的人物无隶属、授权或背书关系；ChatBot 也不代表任何被参考的人物。用户自行决定是否参考、如何修改和是否发送。
