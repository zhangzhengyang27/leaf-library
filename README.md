# Leaf 素材库（leaf-library）

> **一叶一世界，万叶成一集。** —— 把散落万处的叶，收成自己的一册。

本地优先的多类型素材管理桌面应用：**图片 / 视频 / 音频 / 字体 / 任意文件 / 书签** 一站式管理。
从本地项目 electron-tools（Leaf 本地工具箱）的素材库模块独立而来。

**一句话定位：Leaf 是本地创作与工程素材记忆层。**
不止“把图收起来”，而是把设计、开发、写作过程中遇到的图片、视频、字体、文档、代码片段与书签，
连同上层的标签、智能夹、语义检索一起，沉淀成可被下一次创作直接调用的本地记忆。
与 Eagle 的关系见 [`docs/定位与竞品差异.md`](docs/定位与竞品差异.md)——我们是独立实现，不是 Eagle 的替代品或复刻版。

![Leaf 素材库主界面](docs/images/screenshot-main.png)

四步速览：主界面 → 网格 → 检查器 → 搜索结果（由真实界面截图合成，非示意稿）。

![Leaf 四步演示](docs/images/demo.gif)

## 5 分钟上手

1. **安装**：到 [Releases](https://github.com/zhangzhengyang27/leaf-library/releases/latest) 下载当前平台安装包（macOS `.dmg` / Windows `.exe` / Linux `.AppImage`）。未签名包首次打开需在系统设置里放行，见 [`docs/RELEASE_SIGNING.md`](docs/RELEASE_SIGNING.md)。
2. **建库**：首次启动按引导选一个空文件夹作为资源库；素材会复制进库内 `images/`，原文件不动。
3. **导入**：把图片/视频/字体/PDF 拖进窗口，或 `⌘O` 选文件夹；导入进度与失败原因在右下角通知里。
4. **整理**：左侧建文件夹，右侧给素材打标签、评分；常用筛选可「保存为智能夹」。
5. **找回**：顶部搜索支持 `tag:`、`kind:`、`ext:`、`name:` 等字段语法；AI 语义搜索在模型就绪后自动启用。

三个最常用的场景：

- **设计参考**：按颜色/格式/分辨率快筛，看到好图直接拖进文件夹，右键「复制为 PNG」进设计稿。
- **工程素材**：代码截图、图标、字体统一入库，用 `ext:svg`、`ext:ttf` 和标签快速定位。
- **网页剪藏**：装浏览器剪藏插件，网页正文与截图存进库；外部 AI 可通过本地 MCP 只读检索。

想直接试：导入 [`examples/sample-library`](examples/sample-library/README.md) 的 6 个原创素材，
按里面的 3 个场景走一遍（设计参考 / 工程素材 / 网页剪藏），5 分钟能跑完“收集→描述→找回”。

数据默认在 `<userData>/leaf.db` 与 `images/`，可用「设置 → 数据与备份」导出；迁移旧库见 [`docs/数据迁移-从工具箱.md`](docs/数据迁移-从工具箱.md)。

## 为什么叫 Leaf Library

- **叶是你** —— 以收藏者命名的私人藏馆：我的图书馆。leaf 是罕见的能同时担起「人名 / 书页 / 自然」三重词义的词。
- **leaf 本义是「页」** —— a leaf of a book = 一页纸（活页 loose-leaf 即由此来）。每份素材是一页活页，库是一部越写越厚的书；随取、随插、随重排，正如文件夹、标签与智能夹对素材的重组。
- **《万叶集》** —— Man'yōshū 直译即 *Collection of Ten Thousand Leaves*。Leaf Library 就是一部自己的《万叶集》：把散落万处的叶子收拢、编目、成册。
- **叶落归根 = local-first** —— 数据不假手云端，最终落回本地自己的根上。
- **一叶知秋** —— 快速预览、语义搜图，从一片叶读到整个秋天；反过来，五万片叶里也能一眼认出那一叶（pHash 查重 / 以图搜图）。
- **树与叶** —— 文件夹树是枝干，素材是叶；库是一棵会生长的树，不是一只死收纳柜。
- **两个彩蛋** —— B+ 树里只有叶节点存着真实数据，Leaf Library 存的就是「真实数据的那一层」（better-sqlite3 上字面成立）；叶子把光变成养分，库把收集来的光存成创作养分。

## 功能

- **多类型入库**：位图/SVG/HEIC、视频（ffmpeg 抽帧 + 时长）、音频（时长探测）、字体（fontkit 真实名 + 样张）、任意文件兜底卡片、**书签**（og:title 抓取 + offscreen 截图存档）、**PDF/AI**（pdfjs 首页渲染）
- **组织**：日期分组、收藏、评分、全局标签（颜色 + 分组树）、智能收藏夹（含类型条件）、文件夹分组、回收站 + 撤销；`docs/DECISIONS.md` D-008
- **检索**：关键词、AI 语义搜索（Chinese-CLIP 中文文搜图 + 以图搜图，模型就绪前优雅降级，D-021）、pHash 以图搜图、相似查重（MIH 多索引哈希，5 万+ 库秒级）、9 色相桶、格式/分辨率/时间快筛、类型 chips
- **体验**：Eagle 式布局（D-011：单行工具栏 + 树形侧栏 + 卡片常驻元信息），瀑布流/方格/列表三布局 + 排序，右键菜单、键盘导航（方向键/⌘A/⌘F）、拖拽入文件夹/标签、⌘/Shift 连选、空格快速预览、视频悬停即播 + 逐帧步进/倍速、EXIF 地图（城市反解）、密码锁（safeStorage）
- **收集**：浏览器剪藏插件（MV3，`extension/`）+ 本地 MCP 接入（`/mcp`，JSON-RPC：只读 `leaf_photos_search` / `leaf_photo_detail` / `leaf_library_stats` / `leaf_get_image`（返回图片内容，外部 AI 客户端可看图打标）+ 可写 `leaf_add_tags` / `leaf_import_paths` / `leaf_add_bookmark`；支持最小权限 Token、过期与撤销，统一在「设置 › MCP 工具」管理）
- **效率模块（Frond 合并）**：`Alt+Space` 胶囊启动器（应用/文件/剪贴板/片段/日程/窗口/进程/回收站/系统命令/MCP 工具搜索）、代码片段（CodeMirror 编辑器）、番茄钟（统计热力图 + 声景 + 迷你悬浮窗 + 专注护盾）、笔记/提醒/日历、自动化与脚本命令、文本扩展与 Hyper Key、启动器插件运行时与插件中心、主窗口 `/ai` 多轮对话与 Agent 逐次审批；也支持在「设置 › 效率模块」导入旧 Frond 数据（`docs/PLUGIN_DEVELOPMENT.md`）

## 开发

```bash
pnpm install
pnpm dev          # 开发
pnpm build        # typecheck + 构建
pnpm test         # vitest 全量单测（用例数以本次输出为准）
pnpm test:e2e:smoke   # Electron 启动冒烟
pnpm exec playwright test e2e/frond-merge.spec.mjs   # 设置统一 / AI 页回归
pnpm exec playwright test e2e/extension-real.spec.mjs   # 剪藏插件真机验证
pnpm plugin init my-plugin   # 插件开发 CLI（init / pack / publish）
node scripts/check-ai-env.mjs   # AI（onnxruntime）环境自查
```

> CI：`.github/workflows/ci.yml`（master/main 双认）。
> License：MIT（见根目录 `LICENSE`）。

## 发布与签名

- 发布：打 `v*` tag 触发 `.github/workflows/release.yml`，三平台构建并上传 GitHub Releases。
- 签名/公证：macOS 看 `MAC_CSC_LINK` + Apple 公证凭据，Windows 看 `WIN_CSC_LINK`；未配置时产出明确标注的**未签名包**，不会伪装成已签名。
- 每个 Release 附带 `SHA256SUMS-<target>.txt`；核对方法、SmartScreen/Gatekeeper 说明与本地验签命令见 `docs/RELEASE_SIGNING.md`。
- `leaf://` 深链由安装器的 `protocols` 段注册（`electron-builder.yml`）；开发态只验证 argv 路径。
- **便携版**：Windows 额外产出 `leaf-library-*-portable.exe`；数据写在 exe 同目录 `LeafData/`，可放 U 盘随插随用，不写系统用户目录。

## 数据

- 数据库：`<userData>/leaf.db`（SQLite/WAL），schema 见 `docs/DB_SCHEMA.md`
- 缩略图缓存：`<userData>/thumbs/`；书签截图：`<userData>/bookmarks/`；剪藏：`<userData>/clips/`
- **卸载不会删除数据**：NSIS 安装包默认保留 `<userData>`（含库、缩略图、插件与设置），重装后可直接继续用；需要彻底清理时手动删除该目录，或改用便携版把数据留在 exe 同目录 `LeafData/`
- **导出诊断包**：设置 → 开发者选项 → 诊断包；包含版本/系统/最近日志/库体量与 `quick_check`，日志中的家目录、用户名与 API Key 已脱敏，可直接贴到 issue
- **从工具箱迁移旧库**：见 `docs/数据迁移-从工具箱.md`

## 架构速览

- Electron + Vue3 + better-sqlite3，electron-vite 构建
- 主进程：`services/`（处理管线/缩略图/剪藏服务器/GeoCoder/MCP/密码锁）+ `db/repos/`（仓储层）
- 渲染层：`views/photos/`（视图组装层 + `composables/` 逻辑层 + 组件），`thumb:// rawfile:// video:// image://` 自定义协议供图
- 壳层（D-011 Eagle 布局）：`TitleBar`（hiddenInset 单行工具栏：导入/布局/面包屑/缩略图滑块）+ `LibraryPanel`（树形资源侧栏），视图状态在 `stores/libraryTabs.ts`（单状态 + 视图历史栈）
- 共享：`src/shared/assetTypes.ts`（六类资源类型真理源）

## 文档

- 新用户：[用户手册](docs/用户手册.md) · [常见问题](docs/FAQ.md)
- 接入：[MCP 接入](docs/MCP接入.md) · [插件开发](docs/PLUGIN_DEVELOPMENT.md) · [第三方依赖许可证](THIRD_PARTY_NOTICES.md)
- 规划：[公开路线图](docs/ROADMAP.md) · [Backlog](docs/BACKLOG.md)
- 快捷键：[docs/SHORTCUTS.md](docs/SHORTCUTS.md)；数据库结构：[docs/DB_SCHEMA.md](docs/DB_SCHEMA.md)

## 参与与合规

- 参与开发：[CONTRIBUTING.md](CONTRIBUTING.md)；行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 提问/讨论：[GitHub Discussions](https://github.com/zhangzhengyang27/leaf-library/discussions)；反馈渠道与响应节奏见 [docs/社区与支持.md](docs/社区与支持.md)
- 贡献者名单：[CONTRIBUTORS.md](CONTRIBUTORS.md)；赞助：[GitHub Sponsors](https://github.com/sponsors/zhangzhengyang27)
- 隐私说明：[PRIVACY.md](PRIVACY.md)；使用条款：[TERMS.md](TERMS.md)
- 安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告，不要开公开 Issue
- 变更记录：[CHANGELOG.md](CHANGELOG.md)；待办与路线：[docs/BACKLOG.md](docs/BACKLOG.md)
- 国际化：[docs/国际化.md](docs/国际化.md)

## 致谢

- 交互与视觉设计参考了 [Eagle](https://eagle.cool/)——一款优秀的素材管理工具；本项目为独立实现，仓库内不含 Eagle 的代码或素材文件。
