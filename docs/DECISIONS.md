# Leaf · 关键决策记录（ADR-lite）

记录日期：2026-07-26

## Decision-001 · Slogan 选择

**决策**：C — _Tools that breathe with your day._

**理由**：贴合"叶"的概念，传递常驻、不打断、可感不可见的调性，避免直接喊"工具集"的工程味道。

---

## Decision-002 · 1.0 范围

**决策**：9 个模块精细化到商用级；**本地音乐**和**代码片段**1.0 期间不动。

**理由**：

- 这两个模块当前相对完整，强行改会引入更多 bug
- 把精力集中到能带来用户感知升级的模块（截图/录制/壁纸/搜索）
- 1.0 后第一迭代立即补齐这两个

**实施**：见 `MODULE_TIERS.md` 的 "1.0 实际改的 9 个模块" 清单。

---

## Decision-003 · 账号系统

**决策**：1.0 不做，2.0 再说。

**理由**：符合"本地优先"差异化叙事；1.0 用户量小，账号收益不抵开发成本。

**后续动作**：2.0 启动时重新评估。

---

## Decision-004 · 云同步

**决策**：暂时不做，写入后续计划（roadmap）。

**替代方案**：1.0 提供"导入 / 导出 JSON"作为数据迁移的最小可行方案，让用户在多设备之间至少能"手动同步"。

**后续动作**：在 `docs/ROADMAP.md`（待创建）列入 2.0+ 待评估项。

---

## Decision-005 · 商业模式

**决策**：D — 开源（GitHub 公开发布）。

**影响**：

- 移除一切与"账号 / 订阅 / 付费功能"相关的暗示（避免误导用户）
- README、官网、About 页都需要开源项目的话术
- 1.0 发布前需选 License（建议 MIT 或 Apache 2.0）
- 移除作者邮箱占位等（package.json 当前的 `"author": "example.com"` 必须替换）

**注意**：开源对"商业化"叙事有冲突，但用户明确选了开源。后续所有文档避免"商用术语"。

---

## Decision-006 · 1.0 不做的项

| 不做项     | 备注                                            |
| ---------- | ----------------------------------------------- |
| 插件系统   | 推迟到 2.0                                      |
| AI 能力    | 推迟（与不做云同步一致，避免 1.0 引入外部依赖） |
| 自定义主题 | 1.0 仅提供浅色 / 深色 / 跟随系统                |
| 多语言     | 1.0 仅中文，但 vue-i18n 框架要接好              |

---

## Decision-007 · 技术栈调整

**决策**：C — 引入 SQLite（better-sqlite3），用于图片库 / 录制历史的存储。

**理由**：

- 当前 electron-store 是 JSON 文件，图片库和录制历史这类条数大、查询多的场景不合适
- better-sqlite3 是同步 API，简单且快
- 仅在主进程使用，对渲染进程暴露 IPC

**实施要点**：

1. 主进程封装 `Database` 服务（`src/main/services/DatabaseService.ts`）
2. 图片库表 `photos(id, file_path, file_name, file_size, width, height, created_at, imported_at, modified_at, is_favorite)`
3. 录制历史表 `recording_history(id, file_path, duration, created_at, thumbnail_path)`
4. 录制标记表 `recording_markers(id, recording_id, time_ms, label, color)`
5. 旧的 JSON 数据一次性迁移脚本（`scripts/migrate-to-sqlite.ts`）

**保留 electron-store 的场景**：

- `preferencesStore`（设置项）
- `musicStore`（播放列表）
- `wallpaperStore`（收藏的壁纸）
- 其他轻量配置

**待验证项**：

- better-sqlite3 在 macOS arm64 的原生编译（pnpm 已配 `onlyBuiltDependencies`，应能自动 rebuild）
- 在 Windows 上 electron-builder 是否正确打包 native 模块

---

## 后续计划（待评估）

- 云同步（roadmap 候选）
- 多源音乐
- 多显示器壁纸
- 团队协作 / 共享
- 第三方接入

---

## Decision-008 · 素材库壳层 Edge 化（布局/交互重构）

**日期**：2026-09-01

**决策**：素材库独立版壳层参照 Microsoft Edge（Fluent 风格）重构——hiddenInset 自绘标题栏＋多标签页＋树形资源侧栏，同时补齐右键菜单/键盘导航/拖拽/连选。

**理由**：

- 原壳层（TopBar+图标侧栏）源自 9 模块工具箱母版，独立版仅剩素材库一个模块，图标侧栏信息密度过低
- photos/index.vue 已成 1529 行巨石视图，筛选条/锁屏/确认框内联，无法持续迭代
- Eagle 差距 #11 剩余项（列表视图/自适应布局）可顺势落地

**实施要点**：

1. darwin `titleBarStyle: hiddenInset`，TitleBar 组件承担拖拽区与红绿灯留白；win/linux 保留系统标题栏
2. 多标签：`useLibraryTabs`（pinia）每 tab 独立 view/filters/layout/search 状态，localStorage 持久化；设置/关于仍是路由页不占 tab
3. 布局三态 grid/waterfall/list；排序控件全局生效
4. 交互新增：UContextMenu（卡片/侧栏）、↑↓←→+Enter/Esc 键盘导航、⌘/Shift 连选、拖拽入相册/文件夹/标签
5. index.vue 拆为 8 个 composables + 组件（见 COMPONENTS.md §9）

**保留约束**：

- `.app-scroll` 滚动标记类、`--shell-topbar-h` 消费方契约不变
- 既有快捷键 ⌘K/⌘1-8/⌘,/⌘? 不占用；空格预览让路规则保留
- 单一品牌色相与 tokens v4 不变（Fluent 化是形状/层次/材质，不引入第二色相）
- 不追：标签页固定/静音/分屏、浏览器内核相关特性

---

## Decision-009 · §2.E AI 能力延后（差距补齐计划）

**日期**：2026-09-01

**决策**：差距补齐计划（§2 功能差距 A–D + §3 布局差距 L1–L5）**全部落地** AI 相关项（§2.E）**整体延后**，本次不实现。

**延后项**：

- AI 搜索（自然语言找图）：当前 x64 构建 `onnxruntime-node` 不可用，本地推理缺二进制
- AI 动作（智能命名 / 写描述 / 全库自动打标）
- AI 模型中心
- MCP 可写（建相册 / 打标签 / 导入）

**理由**：

- 本机为 x64，`scripts/check-ai-env` 尚未通过（缺 onnxruntime 二进制），AI 推理链路无法在本机验证
- 全库自动打标 / AI 动作属重资源后台任务，需先在 Apple Silicon 机器上验证可用性与性能后再排期
- MCP 可写虽不依赖本地模型，但与 AI 能力强耦合，一并延后以保持决策一致

**前置验证（恢复排期前必须）**：

1. 在 Apple Silicon 机器上重跑 `scripts/check-ai-env` 全绿
2. 用 `EmbeddingService` 对 1000 张样本跑通向量化 + 相似检索，确认耗时在可接受区间
3. 验证 `McpHandler` 当前只读接口稳定，再扩展可写能力

**恢复后落点**：独立排期，不阻塞本次 A–D / L1–L5 发布。

---

## Decision-010 · §2.A 扩展能力：浏览器扩展导入接口约定（仅记录，不实现外部扩展）

**日期**：2026-09-01

**约定**：本地素材管理应用为桌面端，浏览器扩展不直接落地。外部扩展的素材进入应用的统一入口已就位：

- **拖拽入库**：`index.vue` 在 `window` 级监听 `dragenter/over/leave/drop`，命中 `DataTransfer.types` 含 `Files` 时从 `DataTransfer.files[].path` 取路径 → `photos:importPaths`（复用后台缩略图/EXIF 管线）。扩展只需把文件作为文件对象拖入应用窗口即可。
- **⌘V 粘贴入库**：`usePhotoImport.pasteFromClipboard` → 主进程 `photos:getClipboardFiles`（macOS 优先 `NSFilenamesPboardType`，回退文本路径 / `public.file-url`）→ `importPaths`。
- 扩展若需主动推送，可在未来通过一个 `photos:importPaths` 的安全 IPC 包装（带来源校验）完成；本次不实现扩展侧代码。

**不实现项**：浏览器扩展（Chrome/Firefox 插件）的采集/右键菜单/后台同步——属独立工程，不纳入本次范围。

---

## Decision-011 · 布局照抄 Eagle 官网（第三轮壳层重构）

**日期**：2026-09-01

**决策**：以 eagle.cool 官网截图（OG 主图 / GIF 视图 / 悬停预览）为唯一布局蓝本，做第三轮壳层重构：**移除多标签页**，TitleBar 改为 Eagle 式单行工具栏，侧栏重排为「库名行 + 固定项 + 小节树」，卡片下方常驻两行信息。

**与 D-008 的关系**：D-008 的 Edge 化骨架（hiddenInset、token 体系、树形侧栏、交互增强）全部保留；本次仅推翻其中「多标签页」与「双层工具栏」两个决策——Eagle 实际布局更简单：单行全宽工具栏 + 单树侧栏。

**实施要点**：

1. `libraryTabs` store 单状态化（tabs[] → 单 tab，保留全部筛选字段），新增视图历史栈支撑工具栏 ‹ ›；持久化换 `library.tab.v2`（旧 tabs 数据一次性丢弃，仅筛选状态）
2. TitleBar：左段 导入▾ / 布局切换 / 侧栏开关；中段 ‹ › + 面包屑（路径 + 总数）；右段 进度 pill / 缩略图滑块（4 档）/ 筛选开关 / ⋯ 更多 / 主题 / 设置 / 关于
3. `LibraryTabStrip`、`PhotoToolbar` 组件删除；搜索框移入 FilterBar 行首；新建类操作归侧栏小节组头；工具类操作归 ⋯ 菜单
4. PhotoGrid / waterfall 卡片下方常驻两行（文件名 + 尺寸），对齐 Eagle 卡片元信息展示
5. LibraryPanel：库名行置顶；固定项（全部/未分类/最近添加/最近查看/收藏/地图/回收站）带右对齐计数；删除底部设置/关于

**保留约束**：`.app-scroll`、`--shell-topbar-h`、hiddenInset、全部既有快捷键（仅删 ⌘T/⌘W/Ctrl+Tab）、空格预览让路、AI 降级、锁屏。

---

## Decision-012 · 一比一复刻 Eagle：工具栏跟随 Eagle（第四轮壳层对齐）

**日期**：2026-09-02

**决策**：项目目标升级为「一比一复刻 Eagle」。基于 2026-09-02 对 Eagle 实测（工具栏布局弹层 / 排列方式 / 筛选维度 / 智能文件夹编辑器 / 标签管理页 / 偏好设置 / 资源库菜单），制定分阶段对齐计划（见《素材库与Eagle差距分析.md》2026-09-02 版，原文已归档本地 `references/eagle/docs/`）。

**与 D-011 的关系**：推翻 D-011 第 3 条「搜索框移入 FilterBar 行首」与排序控件位置——Eagle 实测排序与搜索都在顶部工具栏，布局+排列+显示开关合为一个弹层。其余 D-011 决策（单行工具栏、树形侧栏、卡片常驻元信息）保留。

**实施要点**：

1. LayoutPopover 弹层：布局方式（瀑布流/自适应/网格/列表）+ 排列方式（添加/修改/创建日期/标题/扩展名/文件大小/尺寸/评分/时长/随机）+ 8 个显示开关
2. 搜索框移回 TitleBar（保留 `id=library-search` 供 ⌘F）；FilterBar 只留筛选职责
3. 缩略图控件改「− 滑块 + 数值」三件套
4. 显示开关：名称/简介(尺寸)/扩展名/扩展名标签/标注/子文件夹内容/横栏/检查器，随视图持久化
5. 筛选维度池 + 图钉固定机制（Eagle 实测 14 维）
6. 框选橡皮筋（useMarquee：几何缓存 + 贴边自动滚动 + ⌘ 叠加；grid/waterfall 均生效，几何缓存兼容 multi-columns）

**保留约束**：`.app-scroll`、`--shell-topbar-h`、hiddenInset、空格预览让路、锁屏、AI 降级、content-visibility 大库性能红线。

---

## Decision-013 · 多资源库（完整版）

**日期**：2026-09-02

**决策**：支持多资源库——创建/打开/切换/重命名/删除/最近列表/合并其它资源库/库间移动/库级密码，对齐 Eagle「资源库」菜单能力。

**架构**：

1. `userData/libraries.json` 登记库（id/name/path/createdAt/lastOpenedAt）；库目录 = `<path>/library.db + thumbs/ + bookmarks/ + clips/ + converted/`
2. `LeafDatabase` 支持 open(path)/reopen；启动打开 lastOpened 库；旧 `userData/leaf.db + thumbs` 首启登记为「默认库」原位引用
3. 参数化 12 处单库硬编码：database.ts 路径与备份、ThumbnailService、PhotoDataStore converted、BookmarkService、ClipServer（clip-server.json 全局一份保留）、LogService（全局保留）、EmbeddingService models（全局保留）、dbBackup、system:info、thumb:// 协议
4. 切库语义 = 主进程 reopen + 渲染层 reload；若 ClipServer/Embedding 与 reopen 冲突，回退为「切库=应用重载」（与 Eagle 体验一致）
5. 合并库先做文件级（copy+insert+冲突报告），标签/相册 id 映射二次迭代；库级密码 = PhotosLockService 键加 libraryId 前缀

---

## Decision-014 · 插件系统 MVP

**日期**：2026-09-02

**决策**：启动插件系统最小实现，对齐 Eagle 插件分类（窗口/格式/检查器/开发）。

**范围**：

1. manifest.json（id/名称/版本/分类/入口/权限声明）；本地目录加载（`userData/plugins/` + 设置开发者选项自定义目录）
2. 运行沙箱 = 渲染层 sandbox iframe + postMessage 受限桥（暴露：当前选中集、缩略图 URL、检查器挂载点）；不开 nodeIntegration
3. 扩展点 MVP 两个：检查器区块、格式预览渲染器（按 mime 注册）；「窗口」类工具面板后续迭代
4. 插件管理 UI：设置页插件分区 + TitleBar ⚡ 入口（已安装列表/插件中心指向文档）
5. 附一个示例插件做全链路验证

**不追**：插件市场在线分发、自动更新、付费签名校验。

---

## Decision-015 · AI 能力恢复排期（D-009 的解除条件已满足）

**日期**：2026-09-02

**决策**：D-009 延后 AI 的前置验证第一步已通过——`scripts/check-ai-env.mjs` 在本机（darwin/arm64, Node v24）报告 onnxruntime-node 原生二进制可用，「真实 CLIP 可用」。AI 相关项恢复排期（阶段 5）：全库自动打标批量任务、AI 建议扩展（描述/命名）、模型状态最小版、MCP 可写工具。

**前置**：排期实现前需完成千张样本向量化+相似检索基准（D-009 第 2 步），确认耗时可接受；x64 机器仍走 `aiAvailable=false` 降级路径不变。

## Decision-016 · 「设为壁纸」改为按屏适配，不再直设原文件

**日期**：2026-09-19

**决策**：壁纸链路拆成「判定 + 适配」两段。主进程按目标屏**物理像素**（`display.size × scaleFactor`，长边封顶 4096）判定并出派生 JPEG，落 `activeSubdir('wallpaper')/<photoId>/{W}x{H}-{策略}.jpg`（新库在库目录下，legacy 库在 `<userData>/wallpaper/`；源文件 mtime 变化即失效，LRU 24 张），原素材不动。三种策略，`auto` 只是「由主进程选档」的入口：

- `original` 原图直设 —— 比例吻合（偏差 ≤2%）且不含透明像素时的默认，也是用户唯一的「别给我动手脚」出口；
- `cover` 居中裁切 —— 丢弃面积 ≤15% 时的默认；有透明小洞但比例吻合的也走这档（丢弃面积为 0，等于只 flatten 补主色）；
- `blurred` 自身放大高斯模糊作底 + 主体留白居中 —— 丢弃面积更大、或透明范围大到裁切补不回来时的默认。

**理由**：素材库里两类图占了壁纸失败的绝大多数——手机竖屏截图放 16:9 会被系统居中裁掉 ~68% 画面，透明 PNG（logo/抠图）直设就是一块死黑底。选档只看两条确定性信号（cover 丢弃面积、透明像素占比）；**放大倍率只进 `reasons` 供文案使用，不参与选档**——低分辨率图重采样也救不回来，交给系统放大即可。不做「像不像壁纸」的内容分类。

**透明判定必须分两问**（一轮只用一个口径，同时造成漏检和误报，实测数据）：
`meta.hasAlpha` 对全不透明 PNG 也为 true，要真数像素；但「有没有洞」和「洞大到什么程度」是两个问题——
按 `alpha<250` 的占比卡 0.5% 时，1920×1080 上 40² 的洞（真面积 0.077%）被判成不透明 → 直设 → 黑底；
而 4000×3000 上仅一行为透明（真面积 0.033%）在 128×96 采样格里占 1.04% → 被判成大洞 → 白留一圈边。
现在：`alpha<250` 的采样点≥2 即「有洞」（否决 original），`alpha<=128` 的占比过 0.5% 才算「洞大」（选模糊底）。

**取舍**：刻意**不拦截**不适配的图——用户点设壁纸时通常已经知道要什么，被拒只会觉得工具笨；改成把代价说清楚（预览面板与检查器的策略菜单首行写「3840×2160｜硬裁要丢掉 68%，改用模糊留白」），默认帮他适配。卡片右键的子菜单是静态四项，不做预检（多一次解码换一行说明不划算）。代价是每次适配一次 sharp 编码（4K 数百毫秒、50MP 源约 0.8s）和一个需要 GC 的缓存目录。

**顺带**：修 B19（检查器壁纸按钮挂在多选 footer 里、`v-if` 只在单选为真 → 该入口此前永远渲染不出来）。

**验证**：`e2e/wallpaper-fit.spec.mjs`（独立 userData）——无副作用段断言 assess 与 Electron 实报屏幕一致、非素材路径被拒、三处入口的策略菜单都开得出来；`WP_REAL_SET=1` 段真改写 macOS 桌面，断言系统报告的壁纸就是派生 JPEG、二次设置命中缓存不重编码、cover 裁掉的内容模糊底保留、toast 描述区不被 truncate 截断，最后还原原壁纸。

**审查轮（同日）**：独立 reviewer 查出并修掉 ——
① **P0**：渲染层传来的 `mode` 未过白名单就拼进缓存文件名，`'../../../tmp/pwn'` 实测可写库外任意 `.jpg`（本模块第三次栽在同一类 IPC 信任边界上）；现在 `sanitizeMode` 收敛 + `wallpaperCachePath` 目录内断言双闸门。
② 主进程没有 `kind` 闸门（视频会经 1024 封面回落被判成 `original`，把 `.mp4` 交给系统）；
③ 主屏取 `getAllDisplays()[0]`（Electron 不保证顺序）；④ 回落预览时新鲜度只看预览 mtime（预览 mtime 永不前进 → 永久陈旧）；⑤ 刚导入的 HEIC 因预览未生成而直接失败。
另按变异测试补了渲染侧断言：此前 10 个故意改坏里 6 个全绿（含「留白 alpha 写成不透明黑 → 64% 画布变黑」），现在模糊强度、留白不发黑、透明填充色、EXIF 5~8 同向、阈值边界、路径注入都会被咬住。

## Decision-017 · 下线 CLIP 语义搜索；其余 AI 能力改接 DeepSeek

**日期**：2026-09-20

**决策**：AI 语义搜索（自然语言搜图）不再作为路线图项，`EmbeddingService` 的 `semanticSearch` 链路冻结在现状、不排期改造。素材库里其余 AI 能力（命名/描述/标签建议、自动打标）后续改接 DeepSeek。

**依据（2026-09-20 真机实测，26 张素材库）**：链路本身没问题——23 张建索引 1.0s、单张 ≈24ms、热查询 5–9ms，全部远优于 D-015 设的可行性线（<300ms/张、<50ms/次）。问题在模型：

- 现用 `Xenova/clip-vit-base-patch32` 的文本塔是**英文**模型，分词器无 CJK，「猫」被 byte-fallback 拆成 5 个 token；四个互不相关中文查询的文本向量两两余弦平均 **0.9251**（英文对照 0.8188），中文查询塌成同一个方向。
- 端到端图搜评测（23 张缩略图人工标注 11 自然/12 UI，随机基线自然照片平均排名 ≈12/23）：`叶子 植物` 8.9、`花` 9.5、`森林 树` 9.5、`软件界面 截图` **10.0**——四个意图完全不同的查询几乎分不开，连「软件界面 截图」都把植物照片排到平均线以上。
- 换多语言塔不是改配置：`jinaai/jina-clip-v1` 中文文本塔确实正常（0.9251→0.708），但视觉塔在 transformers.js 下 `AutoProcessor` 不产出 `pixel_values`、`ImageProcessor` 报维度不匹配，要手写预处理，且 768 维需全库重索引、首次下载 ~200MB；两个 chinese-clip 的 ONNX 转储仓库在镜像上 401。
- 另有与模型无关的口径缺陷：`minScore=0.2` 对任何查询都放行 18–22/23 条（中英文皆然），AI 面板等于「全库排序」，无法表达「没有好结果」。

**执行（同日决定后随即拆完，−2136/+55 行 / 27 文件）**：整条 CLIP 链路删除，不是只关掉入口——

- 主进程：`EmbeddingService.ts` 与 `photos.ts` 里 9 个 AI handler（semanticSearch / embeddingStatus / embeddingIndexAll / suggestTags / suggestDescription / suggestName / autoTagLibrary / findSimilarVisual / aiAvailable）+ preload 对应通道与 `photos:embedding` 进度事件；
- 数据：migration `019_drop_photo_embeddings` 丢弃 `photo_embeddings` 表（001 的 CREATE 不回改），并去掉删除素材时对该表的清理；
- 渲染层：AI 搜索开关（TitleBar 搜索范围面板 + 筛选维度 `aiSemantic` chip + 设置页总开关）、`usePhotoSearch` 的 aiSearchMode/语义防抖/建索引进度、`aiMatches` 结果池与「AI 语义搜索结果」分组、设置页 AI Search / 什么是 AI Search / 模型状态三段、预览页 ✨AI 命名 / ✨AI 建议 / ✨AI 建议描述；tab 状态去掉 `aiSearchMode` 字段；
- 依赖：`@huggingface/transformers` 移出 package.json（149MB 权重缓存随之离开依赖目录）；
- 保留：`找相似` 仍在，只剩 pHash 一档（原「CLIP 视觉优先、pHash 兜底」两档合并）；设置页原「AI 搜索」页签改名「内容识别」——OCR 与文档正文抽取两段配置一直挂在该页签下，删掉 AI 三段后它并不空。

本轮为测量而修的三处缺陷（`isAiAvailable()` 在 pnpm 布局下恒 false、模型缓存落进 `node_modules`、建索引静默零向量）随 `EmbeddingService` 一并删除，**已不在代码里**；它们的价值是结论性的——「本机 AI 不可用」的旧判断从未真实反映过硬件，推理其实一直可跑。日后若仍需图像向量，这三条是要重踩的坑，故记在案。

**验证**：真机 CDP 探针 9 项——preload 上 10 个 AI 通道全部 undefined、26 条素材仍可读（迁移没破坏数据）、关键词搜索 23→8、预览可打开且无 AI 按钮残留、找相似切到相似视图、设置页页签改名且 AI 三段消失、OCR/文档抽取仍在、无新增控制台错误；探针把持久化视图改写后又还原。`typecheck` 干净、`vitest` 384/384（−9 条来自随链路一起删掉的两个 embedding 测试文件与一条 AI 结果池用例）。

**待决**：DeepSeek 当前 API 无视觉输入，纯文本模型只能吃文件名/扩展名/EXIF/已有标签，看不到画面内容。刚被删掉的 `suggestTags`/`suggestName`/`suggestDescription`（看图给名/给标签）无法由它直接等价替代——接入前要先定「图片侧信号从哪来」。

## Decision-018 · 右栏宽度收成一个 token；F8 高级模式从「加宽」改为「信息全展开」

**日期**：2026-09-20

**背景**：用户对照 Eagle 发现第三栏看着不固定。实测三处漂移——`PhotoInspector` `w-[260px]`、
`FolderInspector` 与 `LibraryInfoPanel` 各 `w-60`(240)，同一个右栏槽位三个值，
选中/取消卡片时右栏跳 20px；`docs/COMPONENTS.md` 四轮条目写着「检查器宽度统一 240」，代码早已不符。

**决策**：

1. 右栏宽度单一来源 `--shell-inspector-w: 250px`，三个面板共用。取 Eagle 4.0 CSS 精确提取值
   （`.inspector{width:250px}`，`layout-metrics.spec.md` 已注明旧 AX 值 240 作废），不再用各组件自带宽度。
2. 左侧栏 `--shell-library-panel-w` 280→300（同上，`.sidebar{width:300px}`）。
3. F8「进入高级模式」保留入口（Eagle 卡片菜单原名「进入高级模式 F8」不动），但语义从「加宽检查器」
   改为「检查器信息全展开」：窄栏 250px 里不放也不该放的字段在此出现——文件路径、原始路径（copy 模式导入）、
   像素总数、感知哈希、内容哈希；三个日期与 EXIF 拍摄时间补到秒，GPS 4→6 位小数，EXIF 值与
   图片文字/文档正文取消截断、正文可视高度 128→288px。

**依据**：改前 `expanded` 这个 prop 在整个 `PhotoInspector.vue` 里只出现在根元素的宽度 class 一处，
没有任何内容跟着变——按 F8 得到的是一栏 384px 空白，这正是用户截图里的样子。
Eagle 的右栏是固定宽度，所以「加宽」本来就不是对齐目标；把 F8 变成有实际产出是补救，
而不是保留一个只会留白的开关。宽度不持久化（`inspectorExpanded` 仍是 `ref(false)`），保持既有权衡。

**验证**：真机 CDP 探针取实际渲染宽度，左栏 300、右栏三态（资源库信息 / 素材检查器 / 文件夹检查器）
全部 250；F8 前后右栏 250→250 不变，高级字段 0→4→0，添加日期 `04:18`→`04:18:50`→`04:18`；
探针导航进文件夹后已还原到原入口「未分类」。`typecheck` 干净、`vitest` 402/402、
`prettier --check` 六个改动文件全绿（`index.vue`/`SettingsView.vue` 既有告警未触碰，HEAD 副本对照过）。

## Decision-019 · 预览弹窗收成 Eagle 式图标条，功能不减但只留高频可见

**日期**：2026-09-20

**背景**：用户对照 Eagle 指出预览界面功能太多。改前的预览顶栏是 10 个带文字的 `px-4 py-2` 大按钮
（关闭/上一张/下一张/收藏/找相似/幻灯片/设为壁纸+▾/更多/红色「从库中移除」），CJK 标签在窄窗口里
折成两三行；底部另有一块 `max-h-[38%]` 的 `bg-white/10` 大卡装着两列元数据 + EXIF + 描述/标签双列。
合计约三成窗口高度不是画面。

**决策**：预览是「看图」的地方，工具栏不该长成第二个应用壳。

1. 顶栏全部收成 32px 纯图标键（`.pv-icon`），只留 关闭 / 翻页 / 评分 / 收藏 / 幻灯片 / ⋯。
   图标直接用 Eagle 提取资产（`ic-toolbar-close`、`ic-toolbar-prev/next`、`ic-favorite-add/remove`、
   `ic-toolbar-play`、`ic-status-pause`、`ic-more-actions`），经 `AppIcon` 的 mask + currentColor 染色。
2. 低频与破坏性动作收进 ⋯ 菜单：找相似、设为壁纸（按屏适配）、壁纸适配方式…、重命名、
   在文件夹中显示、用默认应用打开、复制文件路径、导出、丢到回收站。**功能一个没删**，
   只是不再常驻——红色大按钮挂在预览里等于把「删掉这张」做成默认动作，收起来更安全。
3. 快捷键提示改为建框时浮出、5s 淡出（`.pv-hint`），不再整列占位。
4. 底部两行常驻（注释 / 标签 + 一行元数据摘要），完整元数据与 EXIF 收进「详情」折叠面板。
5. 顺手修一处错位：详情里标签写「拍摄时间」但值一直取 `createdAt`，改为 `takenAt ?? createdAt`。

**取舍**：`openWallpaperMenu` 的签名从 `(event: MouseEvent)` 改为 `(x, y)`——入口从工具栏 ▾ 挪进
⋯ 菜单回调后，需要的是打开时的坐标而不是事件对象。

**验证**：真机 CDP 探针——顶栏 7 个图标键高度全为 32px、无一折行；⋯ 菜单 9 项齐全；
「详情」展开可见文件名与 EXIF 区；注释框 34px→54px 随内容自增（上限 88px）、底色已回到透明
（首版漏了 `bg-transparent`，textarea 默认白底铺成一条白带，已修）；→ 翻页与 Esc 关闭未回归；
`vitest` 402/402（含预览 AI 门禁 6 条）、`typecheck` 干净、`prettier --check` 全绿。
探针点了一次 ✨AI 摘要与标签，事后核对素材 `1de0b758`：描述仍为空、标签仍是原有 5 个，未落库。

**同日续做（看图态收口）**：淡出与边缘翻页。顶栏 / 缩放 HUD / 底部两行合并成一个 `chromeVisible`
状态，鼠标静止 2.2s 一起淡出、一动即回；指针停在外框上（`pinChrome`）或焦点在外框输入框里时不收，
否则淡出后既点不回来也打断打字。简报模式控制栏的 `briefControlsVisible` / `resetBriefControlsTimer`
并入同一套计时，删掉旧的两条并行通道。左右边缘各一条 56/80px 悬停带，浮现 40px 圆形 ‹ › 键
（`opacity-0 group-hover:opacity-100`），带内空白仍走「点背景关框」；首/末张那侧的带整个不渲染。
探针复验：三组外框静止 2.9s 后 opacity 全为 0、指针停在顶栏 2.9s 仍为 1、在注释框里打字 3s 不收、
失焦后再静止归 0、hover 边缘带 opacity 0→1 且点击确实换图（1/27 → 2/27）、点带内空白预览关闭。

## Decision-020 · 入库即拷贝进资源库，撤掉「引用原文件」那一档

**背景**：F11 做过一个库级开关 `library:storage-mode`，两档 `reference | copy`，**默认是引用**。
它从未真正生效过一次：默认库登记为 `legacy`（根就是 userData，没有 `images/`），
而 `activeRoot()` 对 legacy 返回 null，`copyIntoLibrary()` 直接返回 null——选了拷贝模式
也是静默引用。设置页那段说明文字（「会复制到资源库 images/ 目录，Eagle 行为」）因此一直是假的。
实测唯一那个库 5,178 条活跃素材里 `source_path` **0 行有值**，5,152 条 `file_path`
直指 `~/Desktop`（含从 Eagle 包里引用出来的 11 条）。

于是「改写磁盘」类动作与引用模式叠加出三处真风险：`replaceFile` 复制新字节后**无条件
`unlinkSync(旧路径)`**（引用模式下就是删用户桌面上的原件）；`renameFiles` 直接 `renameSync`
用户目录里的文件；旋转/翻转有 `materializeIntoLibrary` 保护，但在 legacy 库一律抛错不可用。
（对照：图片旋转那条从一开始就写明了「就地改写等于动用户自己的东西」——同一个道理没推全。）

**决定**：向 Eagle 的模型收敛，**导入即拷贝**，撤掉开关。

1. `activeRoot()` 不再对 legacy 返回 null（legacy 的库根就是 userData，`images/` 与
   `thumbs/` 等一样平铺在其下）；`migrateIntoLibrary` / `materializeIntoLibrary` 的
   「旧版库布局不支持」抛错分支随之删除——它们曾经是这条路真正的堵点。
2. 副本落 `<库根>/images/YYMM/<原名>`，重名走 `uniqueFilePath`（`名 2.ext`）。
   **刻意不加 uuid 前缀**：`file_name` 就是卡片/检查器显示的那一行，旧实现
   `<uuid8>_原名` 会让每个导入项都顶着乱码前缀。Eagle 也是保原名（`images/<id>.info/原名.ext`）。
3. 重复导入按 `source_path` 认旧行（迁移 025 给它加索引）：副本名不再唯一稳定，
   按 `file_path` 去重认不出「这就是刚才那个文件」，不查就会拷第二份、建第二行。
4. `storage:getMode` / `setMode` 两条通道 + preload 桥 + 设置页那颗两档按钮全删；
   设置页那段说明改为陈述事实，「迁移引用文件入库」不再被 `storageMode !== 'copy'` 禁用
   （恢复前那个按钮在任何情况下都是灰的）。
5. 监控文件夹与 F8 剪贴板监听原来注入的是 `photoRepository.addPhotos`（绕过拷贝，
   也绕过 `assertImportablePath` 与敏感文件黑名单）→ 改注入 `photoStore.addPhotos`。
6. 清空回收站从此**删库内副本**（Eagle 也是这一步才真删字节），但 `isInsideLibrary()`
   为假的行一律不碰磁盘——旧数据里那些指向桌面的原件，删掉它们是毁用户数据。
7. `replaceFile` 改成：新字节 `copyIntoLibrary` 进库 → 换绑 → 仅当旧文件在库内才 unlink。

**取舍**：库里从此自持一份字节（实测这个库的全部素材 104.8 MB，磁盘剩 48 GB，代价可忽略），
换来的是编辑/删除/重命名终于可以对用户自己的文件零副作用。引用模式不是被"禁用"而是被删除——
保留它就保留一套「按钮点了不生效 + 三个动作会改磁盘原件」的组合，那是负资产。

**验证**：`e2e/storage-copy.spec.mjs`（真 app + 真临时库）钉住：副本进 `images/`、
**原名不变**、`source_path` 有值、原件字节不动、同名不同文件落成「名 2.ext」且不互相覆盖、
重复导入不产生第二份、dryRun 数出 candidate 且不动文件、真迁移后原文件仍在原处、
清空回收站后库内副本消失而库外文件清单逐字节不变。判别性：临时把拷贝分支短路成
旧行为 → 停在第一条「副本落在库内」。`e2e/import-chain.spec.mjs` 与 533 条单测同时绿，
`typecheck:node` 干净。

## Decision-021 · Chinese-CLIP 语义搜索回归，推翻 D-017 的「整条下线」

**日期**：2026-09-23

**决策**：AI 语义搜索整条链路装回，文本塔换用 **Chinese-CLIP**（`Xenova/chinese-clip-vit-base-patch16`，
512 维），中文文搜图 + 以图搜图恢复可用。

**与 D-017 的关系**：D-017 的**诊断**继续成立——英文 CLIP 的文本塔对中文塌缩（四个不相关中文查询
两两余弦 0.9251），本决策不翻案这条实测；推翻的是它的**结论**。D-017 选「下线」的前提是
「换塔不可行」：jina-clip 要手写视觉预处理 + 768 维全库重索引，而两个 chinese-clip 的 ONNX
转储仓库当时在镜像上 401。到 09-23，`Xenova/chinese-clip-vit-base-patch16` 的 fp32 融合图
两件套已经可从 hf-mirror 拉到（镜像地址写死在服务里）——前提消失，结论随之重估。

**实施要点**：

1. 模型落 `userData/models/chinese-clip-vit-b-16`（model.onnx 753,665,706 B + tokenizer.json
   439,124 B）；`EmbeddingService` / `ClipEmbeddingService` 重建，词表闸 21,128 条——专门挡
   jina 那种 30,528 条英文词表混进来（词表配错不会报错、只会静默糊掉，这是 D-017 一轮里
   「模型在位但配错不响」教训的制度化）。
2. 中文文本侧走 WordPieceTokenizer + jieba 分词下推（`querySegment`）；语义条件可下推进智能夹 SQL。
3. 数据层：D-017 用迁移 `019` 丢掉的表，以 `021_photo_vectors` 重建（512 维向量，
   `vec` BLOB；就绪状态不落库，由磁盘 ready 标记文件承载）；
   `@huggingface/transformers` 回到 dependencies。
4. 阈值 `SEMANTIC_MIN_SCORE = 0.40` 沿用，但在**新评测集**上重量判据：原 5 张真照片随 /tmp
   丢失且无副本，改用文生图重造 6 张同题材图进仓 `e2e/fixtures/ai-probe/`——猫 0.4428 /
   面包 0.4965 / 雪山湖 0.4445，池外（钢琴）最高 0.3196，阈值两侧余量 −0.043 / +0.080，
   故沿用不动。图换了先怀疑图、不急着动阈值（第一版三猫同框 0.3993 正好掉线）。
5. 模型来源判定收敛为一条序：`LEAF_MODEL_DIR` → 应用自己下载的落点 → 探针目录——此前
   「模型明明装好了，测试还一直静默 skip」的候选目录顺序问题就此修掉。

**验证**：真模型单测先到「加载与产出层」6 passed（fp32 图可加载、词表闸、512 维单位向量且两次
前向余弦为 1、垃圾字节返回 null、中文分词不塌、不同查询不同向量）；评测图进仓后
`vectors.spec.mjs` 检索质量 8 条 e2e **首次真跑**（中文 top-1、「池子里确实没有」挡成空）。

**已知边界**：阈值是在 6 张生成图的小池上标定的，大库泛化未验；首次下载约 754MB，无增量。
另记一条流程教训：**评测判据不能寄存在系统会清的目录里**（/tmp 被清一次，阈值标定依据就丢了
一次）——fixture 进仓从此是规矩。

## Decision-022 · 智能夹规则形状升级 v2：嵌套条件组 + 组级取反（对齐 Eagle）

**日期**：2026-09-26

**决策**：`photo_smart_albums.rules_json` 升级 v2 形状，支持条件组嵌套（组间/组内各自 AND|OR）
与组级取反（NOT），对齐 Eagle 的「30 组 × 30 规则」嵌套模型。实施计划见
`docs/plans/智能夹形状-实施计划.md`。

**与现状的关系**：编辑器已铺满 43 谓词键（2026-09-26 核验，旧文档「约 16 项」过时），差距纯粹在
形状——引擎 `buildSmartAlbumWhere` 是单组 `match: 'any'|'all'` + `rules[]`，Eagle 侧（asar 代码级
证据 `app/js/plugin/handlers/smart-folder-rules.js`）是组可互套、组可取反、25 种算子。

**实施要点**：

1. **v2 形状**：`{ match, groups?: [{ match, not?: boolean, rules }], rules }`。顶层 `rules` 与
   `groups` 并存（顶层规则 = 隐式单组语义保持向后兼容）；**读侧永远兼容 v1**（无 `groups` 视为
   单组），只有写侧（编辑器保存嵌套后）产出新形状——存量智能夹零迁移、打开保存命中集不变。
2. **引擎递归编译**：`buildSmartAlbumWhere` 改递归（组间按顶层 `match`、组内按组 `match`、组级
   `not` 包一层 `NOT(...)`），SQL 全程参数化照既有 chunk/placeholders 纪律。
3. **防炸闸**：递归深度与节点数上限（超限拒绝并报错，不静默截断）——rules_json 是 JSON 自由文本，
   手改/脚本灌入的深嵌套不能变成启动期炸弹。
4. **正则算子另立 D-023**（M3 时裁决）：SQLite 无原生 regexp，注册 UDF（可下推但每个候选行回调）
   vs 查询后 JS 过滤（破坏下推与分页），涉及性能口径，到 M3 拿基准数据再定。
5. **嵌套智能夹（M4）**：原定缓做再议，用户拍板实施（2026-09-26）——已落地（`efb2105`）：
   migration 026 parent_id、子级命中 = 子级规则 AND 全部祖先链（逐夹独立编译，树深不设上限、
   写路径挡环）、侧栏树形 + 右键「移动到…」、编辑器父级下拉；删除父夹不级联、子树扶正挂根。

**保留约束**：`semanticIds` 语义下推（D-021）在递归任何一层保持可用；筛选预设/保存的筛选器
（savedFilters）与规则形状解耦不受影响；`OWNED_RULE_KEYS` 既有 43+ 键的键面不变，只加形状。

## Decision-023 · 智能夹正则算子：UDF 下推（基准裁决）+ 缺口算子补齐

**日期**：2026-09-26

**决策**：SQLite 无原生 regexp，正则算子走**注册标量函数 `regexp(pattern, value)` 下推**
（`WHERE regexp(?, file_name)`），否决「查询后 JS 过滤」。M3 同时补齐对照 Eagle 27 算子盘点出的
其余缺口谓词。基准探针：`scripts/_probes/smart-album-regex-bench.mjs`。

**依据（2026-09-26 内存库 photo_photos 合成数据，5 次取中位数；探针
`scripts/_probes/smart-album-regex-bench.mjs` 属一次性不进 git，下表数字为裁决权威，
场景口径已列全可随时复测）**：

| 场景                                                      | UDF 下推     | 全量取出+JS 过滤 | 结论                                         |
| --------------------------------------------------------- | ------------ | ---------------- | -------------------------------------------- |
| A · 只取 id 纯过滤（5 万行）                              | 8.7–12.3 ms  | 7.2–8.2 ms       | 量级相同，纯过滤 JS 略快（内存库转输出便宜） |
| B · 真实形态：宽行 14 列 + ORDER BY + LIMIT 200（5 万行） | 9.0–13.7 ms  | 29.9–30.7 ms     | JS 慢 **2.2–3.4 倍**                         |
| B 同场景（20 万行）                                       | 36.4–48.6 ms | 191.6–200.8 ms   | JS 慢 **3.9–5.4 倍**，随库规模线性恶化       |

JS 路径的成本是**固定的全量宽行转输出**（分页/排序被迫整体上移到应用层），库越大越亏；
UDF 每行回调 ~0.2µs 恒定（约为内建 LIKE 参照 1.8–3ms 的 3–5 倍，绝对值可忽略）。
非计时因素同权重：UDF 保住 LIMIT/OFFSET 分页、COUNT 计数、与既有谓词的组合下推；
JS 过滤等于为正则一个算子复制一整套分页/排序/计数逻辑，还引入全量取出的内存面。数字与架构同向，**UDF 胜**。

**实施要点**：

1. **UDF 注册在 `registerSqlFunctions`**（生产 `database.ts` 与测试 `testDb.ts` 本就同处调用，
   database.ts 无需改动）：模式编译结果按模式串缓存（上限 100 条，满则清空）；
   非法模式返回 0（不命中）——UDF 只做纵深防御，**明确报错是编译期的职责**。
2. **正则校验单源 `checkRegexPattern`**（`@shared/smartAlbumRules`）：长度 ≤256 +
   `new RegExp` try/catch。编辑器行内即时校验（非法禁保存 + 行内报错）与
   `buildSmartAlbumWhere` 编译期拒绝共用同一口径——非法正则在 SQL 执行**之前**抛明确错误。
3. **缺口算子盘点**（Eagle 27 算子 × 引擎 43 键，已有的不重做）：
   - 字符串：已有 包含/不包含/相等（keyword/excludeKeyword/sourceUrlExact/descriptionExact）；
     补 **开头 `nameBeginsWith`、结尾 `nameEndsWith`、正则 `nameRegex`、注释为空
     `descriptionEmpty` / 非空 `descriptionHasContent`**；
   - 数值：min/max 对已覆盖 大于/小于/介于；补 **between 单行形态**
     `widthBetween/heightBetween/fileSizeBetween/durationMsBetween`（[min,max] 闭区间）——
     立项理由是 any 组里拆 min+max 两行会被 OR 拆散语义，单行 between 是 OR 组唯一表达方式；
   - 日期：区间已有；补 **within 过去 N 天** `importedWithinDays/takenWithinDays/modifiedWithinDays`
     （求值时取当前时间 → 智能夹成为**滚动窗口**，与绝对区间的本质差异）；
   - 不追：颜色「几乎一样/黑白」中的黑白档、字型两算子（Leaf 无字型管理）。
4. **编辑器**：顶层补 开头/结尾/正则/注释内容/添加 N 天 五个控件（「更多条件」区）；
   组描述表 `GROUP_RULE_DEFS` 新增 13 行（between 双输入带 KB/秒换算、withinDays 单数字、
   正则行带即时校验）。顶层沿用既有 min/max 对与日期区间，between 四键与拍摄/修改 within
   只进组编辑器——顶层出现时经 passthrough 原样保留并在界面念出来。

**保留约束**：

- 正则语义：JS 部分匹配（Eagle 同口径）、大小写敏感、无 flags（无 g/y lastIndex 状态问题）；
  模式经**绑定参数**传递，用户正则里的 `( * \` 引号分号都是数据，零 SQL 注入面；
- LIKE 系键（开头/结尾）沿用 SQLite ASCII 大小写不敏感口径（与 keyword/formats 一致）；
- 防炸闸沿用：正则长度闸 256 + 嵌套深度/节点闸不变；**灾难性回溯未防**（如 `(a+)+$` 对超长
  文件名）是已知边界，靠长度闸与文件名天然有限兜着，写进案避免后人当成已解；
- between 脏形状（IPC 边界：长度≠2/非数字/hi<lo）一律当没设；withinDays 非正数忽略；
  `semanticIds` 下推与 v1/v2 形状兼容不受影响；零 schema 变更。

## Decision-024 · MCP `leaf_get_image` 安全边界（随实现落定的背书条目）

**日期**：2026-09-26（实现随 `20e9d9d` 落地，本条目补正式裁决）

**决策**：AI 看图工作流 M1 的三个安全裁决随实现定版，正式立案：

1. **token 复用 ClipServer 既有那把**：`/mcp` 路由本就过 `x-leaf-token` + Origin + Host 三关，
   不为读图口引入第二把鉴权，也无 URL 过期策略——实现上弃用了计划里「返回本地 HTTP URL +
   过期策略」的形态，改为**直接回 base64 image content**（MCP 规范原生支持，客户端零额外握手），
   「第二把 token + 过期」这组风险随之消失而不是被解决。
2. **original 位图扩展白名单 + 8MB 字节上限**：仅 `IMAGE_EXTENSIONS`/`RASTER_EXTENSIONS`
   （`kindOfExt` 判 image 的同组口径）放行，mp4/ttf 等明确报错；超限返回 isError 并提示用
   thumb。thumb 恒 image/jpeg（缩略图落盘恒为 jpg，不按素材扩展名标）。
3. **路径只来自库内登记**：客户端只传 id，**绝不接受外部传路径**（与 resolveAssetPath 白名单
   语义同源）；id 先过 uuid 形状守卫。`resolveImage` 注入位挂在 ClipServer 组装处，
   McpHandler 保持纯分发可单测。

**依据**：MCP 客户端是本机可信面（鉴权后），威胁模型是「别把 MCP 读图口变成任意文件读」——
uuid 守卫 + id-only + 扩展白名单 + 8MB 上限四闸把口子收死；失败统一 isError 文本，
无裸异常穿透 JSON-RPC。

**验证**：`e2e/mcp-image.spec.mjs`（真启 app：thumb 解出 JPEG 魔数、original 解出 PNG 魔数、
错误面、无/错 token 401）；McpHandler 单测 7→14 条。

**保留约束**：导入大图（>8MB）想看原图的场景真实出现再议分档/分片；M3 内置视觉打标（BYOK）
独立决策，不与本条绑定。

## Decision-025 · 插件中心 P1（离线核心）：启停/卸载/包导入/中心面板

**日期**：2026-09-27

**决策**：在 D-014 插件 MVP 上交付 Eagle 形态的离线插件中心（四期规划的第一期）：
三栏中心面板（分类/搜索｜列表+来源徽标+启停｜详情+权限清单+卸载）、每插件启停
**即时生效**（渲染层注册表移除即卸载扩展点与 iframe，主进程 pref 持久化键
`plugins:enabled:<id>`，缺失=启用以兼容存量）、卸载（仅删 userData/plugins 安装件，
extraDir 与内置原件不归卸载管）、`.leafplugin` 包导入（zip/yauzl；manifest 字段向
Eagle 生态命名对齐；zip slip 防护；同 id 冲突 P1 拒绝）。

**边界声明**：包布局向 Eagle 对齐但运行 API 是 Leaf 沙箱桥——Eagle 官方插件本体
不可运行，生态需自建。P2 在线市场（推翻 D-014「不追在线分发」）、P3 自动更新、
P4 插件 API 扩容（窗口类扩展点）各立专项。

**设计文档**：`docs/superpowers/specs/2026-09-27-plugin-center-p1-design.md`；
实施计划：`docs/superpowers/plans/2026-09-27-plugin-center-p1.md`。

**验证**：PluginService 单测（启停/来源/卸载边界/导入往返/zip slip/同 id/manifest 非法）、
注册表单测（enabled 过滤/乐观回滚/单例）、真 app e2e（导入→中心可见→禁用→重启持久→
卸载确认全链）。实施过程教训入账：Promise 执行器参数不得叫 resolve（遮蔽 path.resolve）；
yauzl lazyEntries 必须显式首次 readEntry 起泵。

## Decision-026 · 开源发布清理：素材本地化与历史重写

**日期**：2026-09-27

**决策**：仓库接入 GitHub 公开发布前，完成三类清理：

1. **Eagle 素材与逆向文档出库**：`docs/` 下逆向交接/提取文档、`eagle-gap-analysis`/
   `eagle-parity-plan`、全部《素材库与Eagle差距分析》轮次文档与 `docs/research/eagle/`，
   连同 `assets/eagle-icons/` 的提取资产（icons 378 + masks 174 + 插画 2），全部转入本地
   `references/eagle/` 归档、不再进版本库（素材在 src 原位 gitignore，本机构建不受影响）；
   插件中心空态插画与「已安装」状态点换本仓原创 SVG。公开口径统一为「设计参考 Eagle 的
   独立实现」。
2. **历史重写**：`git filter-repo --invert-paths` 从全部历史剥离 ① Eagle 素材/文档全部路径
   ② `_compiled-from-cache`、`build-snapshot-2026-09-21T2122`、`_错位-src根` 三个事故恢复/
   编译产物目录（约 3.5 万处个人绝对路径）③ 历史 tsbuildinfo。原始完整历史备份在仓库外
   `~/Desktop/leaf-library-backup-pre-rewrite-20260927.bundle`（考古走 bundle，不再走
   git log）；commit 映射存 `references/rewrite-20260927-commit-map.txt`。代价：既有文档
   引用的历史提交哈希全部失效，对照换算走 bundle 或 commit-map。
3. **身份**：提交作者邮箱保留 QQ 邮箱（1074385735@qq.com），用户拍板接受公开。

**边界声明**：CHANGELOG/DECISIONS/BACKLOG 中「Eagle 式 / 对齐 Eagle」等表述属设计参照，
保留；图标资产本体（ic-*/mask 体系）暂以本地形态维持构建，fresh clone 图标为空槽——
整体替换为原创/开源图标集已列 BACKLOG P2，完成后素材恢复入库。

**验证**：`pnpm lint/typecheck/test/build` 全绿后提交清理 commit，再执行 filter-repo
（工作区文件不动，素材在盘上原位保留）；重写后 `git log --name-only` 全历史对
eagle / build-snapshot / _compiled / _错位 / tsbuildinfo 路径零命中。

## Decision-027 · 撤销手动相册：组织维度与 Eagle 对齐（文件夹/智能夹/标签）

**日期**：2026-09-27

**决策**：砍掉「手动相册」概念（`photo_albums`/`photo_album_items`、相册视图、右键
「加入相册…」、MCP `leaf_create_album`），组织维度收敛为 Eagle 同款三件：
**文件夹（唯一归属）+ 智能文件夹（规则）+ 标签（多对多）**。智能文件夹不受影响。

**理由**：

- Eagle 无手动相册（实包取证）；Leaf 相册是一期自扩展，与文件夹语义重叠——
  「加入相册」不改文件夹归属，用户实际无法发现其存在（侧栏相册组默认隐藏，
  建完无入口），实测成一个「点得着但看不见去处的」死胡同功能。
- 右键菜单把「加入相册…」放在显眼位，与「默认隐藏的入口」自相矛盾；
  修入口（默认显示）等于把 Eagle 没有的维度摆上台面，与复刻定位相悖。
- 一张素材可进多个相册的「收集册」语义，标签已覆盖（多对多），无需两套。

**数据处置**：migration 027 `DROP TABLE photo_album_items / photo_albums`。
对账（2026-09-27 真库）：仅 1 相册「测试相册」、1 条素材引用，无实际数据损失；
删除素材时的相册条目清理 SQL 随表移除。**未分类语义随之简化**：
原「不在任何文件夹且不在任何手动相册」→ 现与 Eagle 一致的「不在任何文件夹」。

**影响面**：DB（027 迁移 + DB_SCHEMA）、主进程（AlbumRepository/Store/IPC/preload/
MCP 工具/ClipServer 注入）、渲染层（AlbumModal/右键菜单项/侧栏相册组/FilterBar 相册
操作/TitleBar 面包屑/设置侧栏可见性行/命令面板/视图路由 `album:` 前缀/Album 类型）、
相关单测。MCP 客户端引用 `leaf_create_album` 的编排需改用标签或文件夹维度。

## Decision-028 · 数据库按「非加密库」交付，优先全盘加密与加密备份

**日期**：2026-12-05

**决策**：当前版本不为 `leaf.db`/缩略图缓存引入 SQLCipher 或应用层字段加密；设置页
明确展示「数据库未加密」，建议用户启用 BitLocker/FileVault 与加密备份。中期若需要
「设备丢失不可直接读」，优先评估**加密容器/加密卷**，SQLCipher 需先完成密钥恢复、
迁移回滚与 5 万库性能基线。

**理由**：见 `docs/数据库加密评估-2026-12.md`。密码锁（I-01）只锁 UI/协议读取，不能
被表述为磁盘加密；SQLCipher 会更换原生模块并重验 FTS、迁移、备份全链路，收益与风险
暂不匹配。

## Decision-029 · 素材类型展示与能力判定收口到 `assetVisuals`

**日期**：2026-12-17

**决策**：`src/shared/assetVisuals.ts` 作为素材类型展示（图标/标签/分类）与能力判定
（位图/音频/字体/书签/Office/文本/可缩略图、单选与多选能力）的唯一来源；资源库列表、
网格卡片、详情检查器、预览工具栏、右键菜单统一读取它，不再各自写 `kind` 判断。

- PDF/AI/PSD/PSB/EPS 仍以 `kind='image'` 入库以复用缩略图与文档索引链路，但
  `isBitmapImageAsset` 把它们排除在位图动作之外（AI 编辑、裁切封面、A/B 对比、转 WebP、
  对比候选等）；展示层 `getAssetFileVisual` 按扩展名细分为 PDF / 设计稿扩展名标签。
- 右键类型专属动作：单选提供类型动作；同类型多选提供批量动作，混合多选按「全部满足」
  取交集隐藏；批量打开书签（上限 10 个）与批量安装字体（上限 5 个）先经应用内确认框
  显示数量与超出上限的跳过数；正文提取未开启时 Toast 提供「启用并重试」。
- `AssetThumb` 内部按 `kind` 的渲染分支与筛选器 `kindFilter` 属于展示/筛选本身，可保留
  直接判断；后续新增素材能力必须先扩展 `assetVisuals` 谓词再接入各消费方。

**理由**：

- 上一轮迭代中图标、详情页、右键菜单各自按 `kind` 判断，导致 PDF/PSD 等非位图仍露出
  位图动作、混合多选露出单文件入口、旧图标与 emoji 残留、书签标题带抓取时间戳/随机
  短哈希等口径分叉。
- 保持 `kind='image'` 不动，避免破坏缩略图/文档索引/既有迁移与历史数据；用能力谓词
  而不是新增 kind 来收敛动作口径，改动面更小且无需数据库迁移。
- 批量动作加确认框与单次上限，避免一次弹出过多浏览器标签或系统字体安装窗口。

**影响面**：共享 `assetVisuals.ts` 与单测、`photoContextMenuTypeActions.ts`、
`usePhotoContextMenu.ts`、`PhotoListView.vue`、`AssetThumb.vue`、`PhotoInspector.vue`、
预览相关 composable/工具栏、`ic-file-design.svg` 等图标；回归见
`e2e/context-menu-types.spec.mjs`（已入 `test:e2e:core`）与相应组件单测。

## Decision-030 · 新增独立工具箱页 `/tools`，复用偏好设置与工具弹窗而非复制实现

**日期**：2026-12-17

**决策**：新增左侧栏固定入口「工具箱」与 `/tools` 路由，聚合素材库周边工具；
`SettingsView.vue` 增加 `embedded` / `embeddedTab` 内嵌模式，`LibraryHealthModal.vue` /
`OperationHistoryModal.vue` / `views/stats/index.vue` 增加 `embedded` 模式，工具页直接复用
现有组件与 composable；依赖素材库当前选择的工具（批量重命名、格式转换、导出预设）读取
`usePhotoSelection` 同源状态，不复制图片池。左侧栏新增 `inTools` 高亮与 `tools` 可见性项，
`TitleBar` 在工具箱路由显示资源库选择器与「工具箱」面包屑。

- 工具注册表与搜索/分类/深链接统一收口在 `views/tools/toolCatalog.ts` 与
  `useToolsPage.ts`；`/tools?tool=<id>` 可刷新保持。
- 开发者脚本速查放在 `views/tools/devScripts.ts`，完整说明独立交付到 `docs/TOOLS.md`。
- 内嵌模式不注册 ESC 返回栈，避免在工具箱按 Esc 跳回素材库。

**理由**：开发素材库过程中沉淀了大量工具，但入口散落在设置页签、右键菜单与多个弹窗中；
复制一套工具实现会造成状态与口径分叉。复用现有组件并增加最小内嵌属性，改动面小，且
设置页/旧弹窗/工具箱共享同一份状态与初始化清理链路。

**影响面**：`router/index.ts`、`i18n.ts`、`App.vue`、`TitleBar.vue`、`LibraryPanel.vue`、
`useLibraryPanel.ts`、`useSettingsPreferences.ts`、`SettingsView.vue`、
`LibraryHealthModal.vue`、`OperationHistoryModal.vue`、`stats/index.vue`、新增
`views/tools/**`（23 个工具面板）、`docs/TOOLS.md`。

## Decision-031 · 媒体处理工具薄封装既有开源引擎，产物落库内 converted/ 不覆盖原文件

**日期**：2026-12-18

**决策**：工具箱新增「图片处理」「音视频处理」两个分类共 8 个工具（图片压缩、图片尺寸调整、
隐私与元数据清理、视频压缩、音频转码、视频提取音频、视频截帧、视频转 GIF）。
不引入新依赖、不自研编解码：图片复用 `sharp`，音视频复用 `@ffmpeg-installer/ffmpeg`。
主进程新增 `MediaToolService`（纯文件处理 + 可单测参数构造器）与 `photoMediaToolsIpc`；
IPC 只接收库内 UUID 与严格 zod 参数，产物统一落 `activeSubdir('converted')`、
`uniqueFilePath` 防重名、`photoRepository.addPhoto` 入库并送 `AssetProcessingService.enqueue`。

- 图片统一先 `rotate()` 烘焙 EXIF 方向再缩放/重编码，Sharp 默认不保留 metadata，从而剥离
  EXIF/GPS/XMP/IPTC；音视频隐私清理用 `-map_metadata -1 -map_chapters -1 -c copy` 无损重封装。
- 当前为阻塞式批处理，不提供进度事件/取消；逐条隔离失败，返回 `processed/failed/skipped` 摘要。

**理由**：用户明确要求优先复用 GitHub 开源方案、尽量不自研编解码或基础算法；`sharp` 与
FFmpeg 已是项目依赖并被缩略图/视频链路使用，薄封装改动面小、无需新增安装包或数据库迁移。
产物作为新素材入库而非覆盖原文件，避免不可逆破坏并自动进入现有缩略图/元数据处理队列。

**影响面**：`src/shared/mediaTools.ts`、`src/main/services/MediaToolService.ts`、
`src/main/ipc/photoMediaToolsIpc.ts`、`photosSchemas.ts`、`photos.ts`、preload
`mediaTools`、`views/tools/toolCatalog.ts`、`useMediaTools.ts`、`ImageToolPanel.vue`、
`MediaToolPanel.vue`、`ToolPanelHost.vue`、相关单测与 `docs/TOOLS.md`。

## Decision-032 · 媒体工具改为后台串行队列（进度/取消）+ 压缩预设 + 可选 ExifTool 无损清理

**日期**：2026-12-18

**决策**：在 Decision-031 基础上，把媒体工具从阻塞式直调升级为后台任务模型：

- 主进程新增 `MediaToolBatchRunner`（批处理、落库、取消清理）与 `MediaToolJobQueue`（串行、并发 1、终态快照保留 30 分钟/最多 30 个）；
- IPC 由 8 个直调通道收敛为 `photos:mediaToolStart / mediaToolCancel / mediaToolList / mediaToolCapabilities` 4 个通道，任务进度通过 `photos:mediaToolProgress` 事件推送；请求为带 `tool` 字段的判别联合，zod 严格校验；
- 渲染层使用模块级单例任务 store 订阅进度并用 `list()` 恢复；面板展示排队/进度/当前文件/正在取消，切换工具页任务继续后台运行；
- 结果摘要增加「在素材库查看 / 打开所在文件夹」，任务终态写入本地操作历史（撤销＝将生成副本移入回收站）；
- 图片压缩与视频压缩内置 3 档预设（网页分享 / 微信尺寸 / 归档保真），手动修改参数显示为自定义；
- ExifTool 作为可选外部依赖按 `LEAF_EXIFTOOL_PATH` → `resources/exiftool/` → PATH 探测并缓存；仅方向正常（未记录或 1）的图片复制后执行 `exiftool -all= -overwrite_original` 无损剥离，方向非 1、未安装或失败时回退 Sharp 重编码。

**理由**：FFmpeg / Sharp 批处理耗时不可控，阻塞式 IPC 无法取消且切页会丢失结果；串行队列避免多任务争抢 CPU/IO。ExifTool 不新增 npm 依赖、不随安装包默认捆绑以控制体积，未安装时功能不降级为不可用。

**影响面**：`src/shared/mediaTools.ts`、`src/main/services/MediaToolBatchRunner.ts`、`MediaToolJobQueue.ts`、`MediaToolService.ts`、`src/main/ipc/photoMediaToolsIpc.ts`、preload `api.mediaTools`、`useMediaTools.ts`、`ImageToolPanel.vue`、`MediaToolPanel.vue`、`MediaToolProgressPanel.vue`、`MediaToolResultSummary.vue`、相关单测与 `e2e/tools.spec.mjs`、`docs/TOOLS.md`、`CHANGELOG.md`。

## Decision-033 · 媒体工具扩展社交预设、ExifTool 设置入口与独立任务中心

**日期**：2026-12-18

**决策**：在 Decision-032 基础上补齐三项媒体工具运营能力：

- 图片压缩与视频压缩预设扩至各 5 档：图片新增「小红书尺寸（JPG 85 / 最长边 1440）」「头像尺寸（JPG 88 / 512）」，视频新增「小红书视频（H.264 CRF 25 / 1080p）」「抖音短视频（H.264 CRF 26 / 1080p）」，定义继续收口在 `src/shared/mediaTools.ts`。
- ExifTool 仍不随安装包捆绑，但在偏好设置新增 `mediaTools:exiftoolPath` 与设置页配置入口：支持手动输入、文件选择框浏览、保存并探测、一键探测与恢复自动探测；探测顺序变为「设置指定路径 → 环境变量 → 资源目录 → 系统 PATH」，IPC 增加 `photos:mediaToolProbeExiftool / mediaToolSetExiftoolPath / mediaToolPickExiftool`；隐私清理面板显示生效来源与路径并可直达设置。
- 新增工具箱「任务中心」（`task-center`）统一展示全部媒体任务：主进程任务快照增加原始 `request`（深拷贝隔离），任务中心复用模块级任务 store，进行中置顶显示进度与取消，终态展示结果/失败原因并支持按原参数重试/再次运行、跳转对应工具、查看产物与打开文件夹。

**理由**：不同发布平台对尺寸与码率有固定习惯，预设比每次手调更高效；ExifTool 路径配置把“可选无损清理”变成用户可自助启用，不增加安装包体积；任务中心把散落在各工具面板的排队与历史集中起来，失败重试无需重新选素材和参数。任务历史仍沿用主进程内存快照（30 分钟/30 个），暂不引入跨重启持久化。

**影响面**：`src/shared/mediaTools.ts`、`src/main/services/MediaToolService.ts`、`MediaToolJobQueue.ts`、`src/main/stores/PreferencesDataStore.ts`、`src/main/ipc/photoMediaToolsIpc.ts`、`photosSchemas.ts`、preload `api.mediaTools`、`src/renderer/src/views/settings/useSettingsDeveloper.ts`、`SettingsDeveloperTab.vue`、`SettingsView.vue`、`useSettingsViewLifecycle.ts`、`views/tools/useMediaTools.ts`、`TaskCenterPanel.vue`、`ImageToolPanel.vue`、`toolCatalog.ts`、`ToolPanelHost.vue`、`e2e/tools.spec.mjs`、`docs/TOOLS.md`、`CHANGELOG.md`。

## Decision-034 · UI 组件体系统一迁移到 Naive UI（撤自研 U* 套件与页面原生控件）

**日期**：2026-12-18

**决策**：渲染层 UI 控件统一采用 Naive UI（MIT，`naive-ui@2.45.x`），全局替换自研 `components/ui/`
套件（19 个文件）与页面里的原生 `button` / `input` / `select` 控件；视觉接受 Naive UI 默认外观，
只把品牌主色三态映射到 `tokens.css` 的 brand 值，并跟随现有亮/暗主题与 `vue-i18n` 语言。

- 新增 `composables/useNaiveTheme.ts`：读 `html.dark` 决定亮/暗（`darkTheme` / 默认亮色），
  主色以字面量 hex 传入 `themeOverrides.common`（Naive 主题对象在 JS 里派生颜色，不能传 `var(--*)`），
  `locale` / `dateLocale` 随 `currentLocale()` 在 zh-CN / zh-TW / en / ja 间切换。
- `App.vue` 包 `NConfigProvider` + `NMessageProvider` + `NaiveFeedbackBridge`；全局确认框改用
  `NModal preset="card"` + `NCheckbox` + `NButton`，全局输入框改为 `GlobalPromptModal.vue`（Naive 版）。
- `useToast()` 保留原调用签名与 `items` 镜像队列，真实渲染改由 Naive 全局消息承担（`NaiveFeedbackBridge`
  把 `useMessage()` 实例注册到 `composables/naiveFeedback.ts`，解决事件回调/单例里无法 inject 的问题；
  带 action 的提示在消息内容里内嵌 `NButton text`）。删除 `UToastProvider.vue`。
- 自研 `components/ui/*` 全部删除；`UButton→NButton`、`USwitch→NSwitch`、`UCheckbox→NCheckbox`、
  `UModal→NModal`、`UTooltip→NTooltip`、`UProgress→NProgress`、`UBadge→NTag`，`UContextMenu`
  迁到 Naive 的 `NDropdown` 方案，未在页面使用的 `UInput` / `USelect` / `UDrawer` / `UTabs` /
  `USkeleton` / `UEmpty` 直接删除。
- 依赖基线：`scripts/check-dependency-policy.mjs` 增加 `naive-ui: 2`；`docs/依赖升级策略.md`
  兼容矩阵登记 `naive-ui` 行。迁移在独立 worktree（`feat/naive-ui-migration` 分支）进行，避免与在飞工作互相覆盖。
- 第二阶段把页面散落的原生控件全部替换为 Naive 对应组件：`NButton` / `NInput`（含 textarea）/ `NInputNumber` / `NSelect` / `NCheckbox` / `NSlider` / `NRadioGroup` / `NDatePicker`；仅保留取色与本地音频选择两个隐藏原生 `input`。`tailwind.config.js` 设 `important: true`，避免 Naive 运行时注入样式覆盖既有 Tailwind 工具类。单测中依赖原生 `<select>` / `<input type=number>` / checkbox 的断言改为针对 Naive 组件实例与 `role="checkbox"`，e2e 依赖的 `data-*` / `id` 选择器通过 `input-props` 透传到内部 `<input>`。

**理由**：自研 UI 套件实际只覆盖按钮/弹窗/开关等少数控件（`UInput`/`USelect` 等 6 个导出零使用），
页面仍散落 360+ 原生 `button`、170+ `input`、35 个 `select`，弹层焦点管理与复杂控件能力靠手写；
用户明确要求换成成套组件库并接受库默认外观，选 Naive UI 是因为它 MIT、Vue 3 + TS 原生、90+ 组件、
tree-shaking、数据组件自带虚拟列表，且不需要引任何 CSS 文件。

**影响面**：`package.json` / `pnpm-lock.yaml`、`src/renderer/src/App.vue`、`composables/useNaiveTheme.ts`、
`composables/naiveFeedback.ts`、`composables/useToast.ts`、`components/NaiveFeedbackBridge.vue`、
`components/GlobalPromptModal.vue`、`components/shell/AppShell.vue`、`tailwind.config.js`、删除 `components/ui/**`、
各页面 `.vue` 控件替换、受影响单测、`docs/COMPONENTS.md`、`CHANGELOG.md`、依赖基线脚本与升级策略文档。

## Decision-035 · 合并 Frond 核心效率能力（双域数据库 + Naive UI 重写 + 胶囊启动器）

**日期**：2026-12-20

**决策**：按 `docs/plans/Frond全功能合并-实施计划.md` 以功能级移植方式把 Frond 在用能力合入 Leaf，不引入 Frond 的 Tailwind 4 / 自研 `U*` 组件 / 旧 `frond.db` 单库结构：

- **双域单连接**：新增应用域数据库 `<userData>/leaf-app.db`（`src/main/db/appDatabase.ts` + `app-migrations/`，`app_meta` 记录版本，启动/退出接入 `src/main/index.ts`）。Frond 表统一 `frond_` 前缀（`frond_tag_tags` / `frond_folder_folders` / `frond_snip_*` / `frond_pom_*` / `frond_note*` / `frond_reminders` / `frond_launcher_*` / `frond_usage_*` / `frond_shot_index` / `frond_sync_state` / `frond_metrics_events` / `frond_log_entries`），全局偏好存 `app_pref_preferences`（`app.*` / `frond.*` 命名空间）。不建废弃的 `rec_*` / `ss_screenshots` / `photo_*` / `wall_*` / `music_*` / `om_*` / `lib_files` / `snip_snippets_fts` 等表；库级 `library.db` 与各素材表保持不动。应用域迁移失败自动回滚快照，schema 版本高于代码时拒绝启动。
- **共享访问层**：`src/main/frond/db/` 提供兼容连接层、类型化 SQL 工具与 12 个 Frond 仓库（片段/文件夹/标签/番茄钟/计时状态/项目/项目设置/笔记/提醒/偏好/使用记录/截图索引）；日志走 `LogService` 适配器；密钥加解密 `src/main/frond/utils/crypto.ts`（AES-256-GCM，`enc:` 前缀）。
- **IPC / preload 契约**：Frond 能力统一挂在 `window.api.frond.*`（`src/preload/api/frond.d.ts` 声明，`src/preload/index.ts` 实现），主进程处理器在 `src/main/frond/ipc/`（snippets/folders/tags/pomodoro/notes/reminders/launcher/prefs/app/import）；入参经 `sanitize.ts` 校验，写操作通过 `frond:*:changed` 事件广播。IPC 契约由 `scripts/check-ipc-contract.mjs`、`scripts/check-preload-arity.mjs` 校验。
- **旧数据导入**：`FrondImportService` 只读打开旧 `frond.db`（`quick_check` 校验），导入前强制应用域快照，单事务搬运表并跳过 FTS 影子表；目标表非空整表跳过、偏好 `INSERT OR IGNORE` 只补缺，支持 `dryRun`；设置页「效率模块」提供试运行/导入与结果报告。`FrondReminderScheduler` 每 30 秒扫描到点提醒并发送系统通知。
- **渲染层**：按 Naive UI + Tailwind 3 + vue-i18n 重写，路由新增 `/snippets`、`/pomodoro`、`/notes`、`/reminders`；`FrondPageLayout` 复用 TitleBar + LibraryPanel 布局；TitleBar 左段新增效率模块菜单与面包屑；设置页新增 `frond`（效率模块）页签；`launcher.html` + `LauncherApp.vue` 实现透明胶囊窗口（搜索代码片段 `quickSearch`、复制富文本/文本、输入 `>` 打开模块、键盘上下选择/Enter/Esc），入口接入 `electron.vite.config.ts` 多 HTML 构建、全局快捷键 `launcher`（默认 `Alt+Space`，仅注册失败写日志不弹系统通知）与主窗口路由事件 `frond:navigate`。
- **范围说明**：本决策覆盖 Phase 0/1 地基与 Phase 3 核心效率模块（片段/番茄钟/笔记/提醒/胶囊启动器/旧数据导入/设置整合）。计划中的文件索引、剪贴板历史、AI Agent、MCP 客户端、自动化、启动器插件运行时与 22 个内置插件、三平台系统适配器属于后续阶段，按 `docs/BACKLOG.md` 排期推进，不在本次提交中伪造空壳开关。

**理由**：Frond 的全局效率数据与 Leaf 的资源库数据生命周期不同（切库/拷贝库不应带走片段与偏好），双域隔离可回滚且不破坏现有 `library.db`；统一 Naive UI 与 Tailwind 3 避免双组件栈和样式体系冲突；胶囊窗与现有 TitleBar/LibraryPanel 视觉 token 一致。

**影响面**：`src/main/db/appDatabase.ts`、`src/main/db/app-migrations/**`、`src/main/frond/**`、`src/shared/frond/**`、`src/shared/shortcut.ts`、`src/main/index.ts`、`src/preload/api/frond.d.ts`、`src/preload/index.ts`、`src/preload/index.d.ts`、`electron.vite.config.ts`、`src/renderer/launcher.html`、`src/renderer/src/launcher/**`、`src/renderer/src/views/frond/**`、`src/renderer/src/components/frond/**`、`src/renderer/src/views/settings/SettingsFrondTab.vue`、`src/renderer/src/router/index.ts`、`src/renderer/src/App.vue`、`src/renderer/src/components/shell/TitleBar.vue`、`src/renderer/src/views/SettingsView.vue`、`src/renderer/src/views/settings/useSettingsNav.ts`、`src/renderer/src/i18n.ts`、相关单测、`docs/DB_SCHEMA.md`、`docs/COMPONENTS.md`、`docs/SHORTCUTS.md`、`CHANGELOG.md`、`docs/BACKLOG.md`。

## Decision-036 · 引入 uiohook-napi 承载全局按键监听（文本扩展与 Hyper Key）

**日期**：2026-12-21

**决策**：引入 `uiohook-napi@^1.5.5`（MIT，N-API 预编译原生模块）作为主进程全局键盘事件源，供片段文本扩展（键入触发词 + 分隔符展开）与 macOS Hyper Key（F18 单按/组合键判定）共用；封装在 `src/main/frond/modules/globalKeys.ts` 的 `GlobalKeyHookService` 中：

- **惰性加载 + 引用计数**：原生模块仅在存在订阅者时动态 `import` 并 `start()`，最后一个监听注销后 `stop()`；文本扩展只有在总开关开启且片段库确有触发词时才订阅，零触发词用户不常驻系统钩子。
- **只观察不拦截**：libuiohook 事件仅用于判定触发词/快按行为，按键仍传递给前台应用；注入走既有平台通道（Windows PowerShell SendKeys / macOS osascript / Linux xdotool）与剪贴板粘贴。
- **优雅降级**：加载或 `start()` 失败（如 macOS 未授予辅助功能权限）时置 `available=false` 并写日志/UI 状态，不影响应用其他功能；权限探测由 `probeGlobalKeys` 提供。
- **打包**：`electron-builder.yml` 的 `asarUnpack` 解包 `node_modules/uiohook-napi/**`，确保 `prebuilds/**/uiohook-napi.node` 可被 `dlopen`；许可证清单随之更新并受 `pnpm licenses:check` 校验。

**理由**：Electron 的 `globalShortcut` 只能注册固定组合键、无法观察任意字符输入，`robotjs` 等已停维护或不支持 N-API；`uiohook-napi` 提供 N-API 预编译产物（无需 electron-rebuild）、覆盖三平台且只监听不拦截，与 Frond 现有语义一致，可直接复用其 `expansionBuffer`/`expansionTemplate`/`hyperKey` 纯逻辑与测试。Hyper Key 的 Caps Lock→F18 重映射依赖 macOS 自带 `hidutil`，不额外引入原生工具。

**风险与约束**：原生依赖升级需跟随 N-API/Electron 主版本回归；macOS 需辅助功能授权，未授权时监听静默降级；Windows/Linux 的 Hyper Key 明确标注不支持，避免误导用户。

**影响面**：`package.json` / `pnpm-lock.yaml`、`electron-builder.yml`、`src/main/frond/modules/{globalKeys,keycodes,expansionBuffer,expansionTemplate,textExpansion,hyperKey}.ts`、`src/main/frond/utils/{inputBox,pasteKeystroke}.ts`、`src/main/frond/ipc/{expansion,broadcast,index}.ts`、`src/main/index.ts`、`src/preload/index.ts`、`src/preload/api/frond.d.ts`、`src/shared/frond/wire/expansion.ts`、`src/renderer/src/views/settings/{SettingsExpansionPanel,SettingsFrondTab}.vue`、新增单测与探针、`docs/第三方依赖许可证.md`、`docs/COMPONENTS.md`、`CHANGELOG.md`、`docs/BACKLOG.md`。

## Decision-037 · AI 对话主入口采用主窗口 `/ai` 页，复用 Leaf Provider 并以独立 `frond:aiChat:*` 通道承载 Agent 审批

**日期**：2026-12-21

**决策**：按用户确认的方案，Phase 4 AI 剩余能力落在主窗口新增 `/ai`「AI 对话」页（启动器保留现有单轮 `frond:ai:ask` 快速问答，不改造为多轮）：

- **单一 Provider 配置源**：流式传输层 `src/main/frond/services/ai/client.ts` 直接调用 Leaf 既有 `deepseekConfig`（`getTextProviderConfig/localChatEndpoint/readStoredKey`）、`AiProviderRegistry` 与 `AiUsageService`（仅本地开关、预算、用量记账），不复制 Frond 的 `ai.config` / SecretStore 或第二套设置页；叶子素材 AI（打标/视觉/向量）设置保持不变。
- **独立 IPC 命名空间**：新能力使用 `frond:aiChat:*` invoke 通道与 `frond:aiChat:stream` / `frond:aiChat:agent` 推送事件，避免与 Leaf 既有素材 AI 的 `ai:*` 通道冲突；对外只经 preload 暴露 `api.frond.aiChat`。
- **会话与流式**：会话以本地 JSON 存应用域偏好 `frond.aiChat.sessions`（上限 50 条），不进入素材库 `library.db`；OpenAI 兼容 SSE 为主、非流式 JSON 兜底；用户停止生成按正常结束处理并保留已输出部分。
- **Agent 审批**：最多 8 轮推理 / 12 次工具调用；只读工具自动执行，写操作（`create_note`/`create_reminder`）与读取剪贴板必须逐次经 `awaiting_approval` 审批（允许一次/拒绝，2 分钟超时视为拒绝），拒绝不执行；工具返回作为不可信数据回填，参数经清洗与长度截断。
- **Screen Awareness**：第一层只读前台应用名 + 窗口标题，仅 macOS（System Events / 辅助功能授权）实现，其它平台返回明确 `unsupported`，不静默伪造上下文。

**理由**：用户明确选择主窗口 `/ai` 页而非升级启动器内联页；复用现有 Provider 配置可保证同一套端点/模型/Key/预算在素材 AI、单轮启动器问答与 `/ai` 多轮对话/Agent 中一致生效，避免两套配置互相漂移；Agent 逐次审批与独立命名空间把自动化写入风险限制在显式确认范围内，且不破坏已有 IPC 契约。

**风险与约束**：流式响应依赖 Provider 的 OpenAI 兼容 `/chat/completions` 协议（Ollama / LM Studio / OpenAI / DeepSeek 均支持；不支持工具调用的本地小模型在 Agent 模式下可能只回复文本而不发起工具调用）；Agent 任务进度仅保存在当前页面内存，未写入会话历史；非 macOS 前台窗口上下文不可用；审批期间关闭窗口或退出会按停止/拒绝处理。

**影响面**：`src/shared/frond/aiChat.ts`、`src/main/frond/services/ai/{client,tools}.ts`、`src/main/frond/services/{AiChatService,AiAgentService}.ts`、`src/main/frond/utils/screenAwareness.ts`、`src/main/frond/ipc/{aiChat,index}.ts`、`src/preload/{index.ts,api/frond.d.ts}`、`src/renderer/src/views/frond/AiChatPage.vue`、`src/renderer/src/router/index.ts`、`src/renderer/src/components/shell/{TitleBar,LibraryCommandPalette}.vue`、新增单测与 `scripts/_probes/frond-ai-chat-probe.mjs`、`docs/COMPONENTS.md`、`CHANGELOG.md`、`docs/BACKLOG.md`。

## Decision-038 · 插件开发 CLI / React SDK / Raycast 兼容层以 pnpm workspace 子包迁入本仓

**日期**：2026-12-21

**决策**：按用户确认选择「迁移并接入仓库」，把 Frond 的三个组件开发包原样迁入 `packages/`，保留原包名、协议与运行时契约，作为仓库内 workspace 子包维护而不是合并进 Electron 应用源码：

- **包边界**：`packages/frond-plugin-cli`（零依赖作者 CLI，`pnpm plugin` 根别名）、`packages/frond-plugin-sdk`（`react-reconciler` 序列化 React 视图树）、`packages/frond-raycast-api`（`@raycast/api` 形状适配层）。宿主运行时仍由 `src/main/frond/services/Plugin*`、`src/main/frond/windows/PluginWindowManager.ts` 与 `src/preload/plugin.ts` 提供，本次不改协议。
- **Workspace 接入**：新增 `pnpm-workspace.yaml`（仅 `packages/*`），`pnpm install` 为 SDK/Raycast 安装 devDependencies 并链接 `frond-plugin-sdk`；根生产依赖不变，许可证清单不受影响。`scripts/build-plugin-packages.mjs` 用根 TypeScript 编译 SDK → Raycast，被 `pnpm build:packages`、`pnpm typecheck` 与 Vitest 全局 setup 共用；`dist/` 保持 gitignored。
- **CLI 同源校验内置**：把 Frond `scripts/lib/makePluginRelease.mjs` 复制为 `packages/frond-plugin-cli/lib/pluginRelease.mjs`，使 CLI 脱离仓库根脚本独立运行且与主进程 `PluginMarketService` 条目录入规则同口径；Windows zip 命令对路径做 PowerShell 单引号转义，脚手架提示/页面文案改为 Leaf 插件中心导入目录与「重载开发插件」。
- **Raycast 契约文档化**：新增 `docs/PLUGIN_DEVELOPMENT.md`，兼容性契约表与 `packages/frond-raycast-api` 的 `notSupported()` 双向钉住（测试同步引用）。
- **ESLint 例外**：仅对 `packages/frond-plugin-cli/**/*.mjs` 关闭 `@typescript-eslint/explicit-function-return-type`，因为纯 JS CLI 无类型注解语法。

**理由**：插件模板、内置插件与外部作者资产依赖 `frond-plugin-sdk` / `frond-raycast-api` 包名与 `window.launcherApi` 协议；保留独立包可继续用标准 React 工具链编译、测试与分享，不与主应用 Vue/Electron 构建链纠缠。workspace 链接让三包单测纳入根 `pnpm test`，globalSetup 自动构建 dist 消除「新 clone 缺产物」的坑。

**风险与约束**：SDK 关闭 `noImplicitAny`（`react-reconciler` 0.34 无类型声明）；`react` / `react-reconciler` 只作为包 devDependencies 安装，不进入主应用生产依赖/第三方许可清单；若未来要发布 npm 包，需改用 workspace 协议与正式版本号；CLI `pack` 依赖系统 `zip`（macOS/Linux）或 PowerShell（Windows）。

**影响面**：`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`package.json`、`vitest.config.mts`、`vitest.global-setup.ts`、`eslint.config.mjs`、`scripts/build-plugin-packages.mjs`、`src/renderer/src/views/tools/devScripts.ts`、`docs/PLUGIN_DEVELOPMENT.md`、`docs/TOOLS.md`、`packages/frond-plugin-cli/**`、`packages/frond-plugin-sdk/**`、`packages/frond-raycast-api/**`、`docs/COMPONENTS.md`、`CHANGELOG.md`、`docs/BACKLOG.md`。

## Decision-039 · 设置页信息架构收口：MCP 服务端/客户端分区、上报开关归入隐私与数据、设置项搜索索引

**日期**：2026-12-21

**决策**：把 Frond 合并后的设置入口按「用户意图」而不是「来源模块」重新收口：

- **MCP 工具页双分区**：`SettingsMcpTab.vue` 新增「本地 MCP 服务端（Leaf）」分区（`SettingsMcpLocalSection.vue`），复用 `ClipServer` / `api.photos.clipServer` 的状态、主 Token、最小权限 Token 与鉴权审计；下方保留「外部 MCP 客户端（连接工具服务器）」（`api.frond.mcp` 的 stdio/HTTP 服务器与工具策略）。`SettingsClipTab.vue` 仅保留浏览器扩展需要的服务地址/主 Token，并提示前往 MCP 页管理令牌，不再重复渲染令牌与审计控件。
- **上报与诊断归入隐私与数据**：`useSettingsNav.ts` 将 `privacy` 页签更名为「隐私与数据」（id 不变，深链兼容）并扩充关键词；日志模式与本地崩溃报告开关从开发者选项页移到 `SettingsPrivacyTab.vue` 的「上报与诊断」分区（默认本地/关闭、不联网上报）；`SettingsDeveloperTab.vue` 保留日志预览导出、诊断包与崩溃包目录入口，并提供跳转按钮，避免两处重复开关。
- **设置项级搜索**：新增 `settingsItemIndex.ts`（纯数据 + `searchSettingsItems`），`useSettingsNav` 在左侧搜索框同时返回页签 `filteredNav` 与具体设置项 `navItemResults`；`SettingsNav.vue` 显示「设置项」分组，点击经 `gotoSettingItem` 跳到对应页签，带锚点的项（如 `settings-backup`）滚动定位。
- **i18n 边界**：现有界面以简体中文为完整语言，本次补充 `fallbackLocale` 回退单测；后续 D-040 已明确 Frond 合并做简体中文单语言，不做全量文案迁入 i18n。

**理由**：合并后同一能力常有两套入口（剪藏页与 MCP 页都管 Token、开发者选项与隐私页都可能放上报开关），用户不知道去哪找；按「连接外部工具」「隐私与上报」收口后职责清晰，同时保持旧页签 id 与深链不变，避免破坏既有用户路径和测试。

**风险与约束**：页签名称变化可能影响外部文档/截图（已同步 `MCP接入.md`、`FAQ.md`、`用户手册.md`）；`settingsCtx` 仍为宽松 `Record<string, any>`，后续可逐步类型化。

**影响面**：`src/renderer/src/views/settings/{SettingsMcpTab,SettingsMcpLocalSection,SettingsClipTab,SettingsPrivacyTab,SettingsDeveloperTab,SettingsNav,settingsItemIndex,useSettingsNav}.ts/vue`、`src/renderer/src/views/SettingsView.vue`、`src/renderer/src/__tests__/i18n.test.ts`、`src/renderer/src/views/settings/__tests__/settingsItemIndex.test.ts`、`e2e/frond-merge.spec.mjs`、`README.md`、`docs/{COMPONENTS,DECISIONS,BACKLOG,FAQ,用户手册,MCP接入}.md`、`CHANGELOG.md`。

## Decision-040 · Frond 合并不要求多语言 i18n 迁移

**日期**：2026-12-22

**决策**：按用户明确确认，Frond 全功能合并不做多语言 i18n 迁移：界面以简体中文为准，不把 Frond 页面约 925 行硬编码中文迁入 `i18n.ts`，也不新增英文/繁体/日文翻译；已存在的应用壳层 i18n 与 `fallbackLocale` 回退机制保持现状，作为防御性兜底而非交付项。

**理由**：Frond 合并阶段的剩余价值集中在功能完整性与三平台稳定性，多语言翻译不阻塞当前使用场景；保持中文单语言可避免大规模文案改动引入回归与维护双份文案的成本。

**风险与约束**：海外用户或需要多语言的场景下界面仍以简体中文展示；未来若立项多语言，需重新评估全量文案抽取与翻译流程，而不是在本分支顺手补丁。

**影响面**：`docs/BACKLOG.md`、`docs/安全复查-2026-12-Frond合并.md`；不涉及代码改动。

## Decision-041 · 遥测明确不做远程上报，移除 remote 选项

**日期**：2026-12-22

**决策**：按用户确认，遥测仅保留「本地（落盘可导出）」与「关闭（仅内存）」两档，明确不做远程上报；移除 `TelemetryMode` 中的 `remote`、设置页「远程（1.0 暂未启用）」选项与相关占位注释，主进程 IPC 对非 `off`/`local` 入参直接拒绝。历史 `telemetry_mode='remote'` 偏好读取时按默认 `local` 处理。

**理由**：Leaf 的隐私口径是本地优先（见 `PRIVACY.md`），远程遥测长期作为占位选项存在于设置页会误导用户并增加无效选择；保留本地日志、诊断包与本地崩溃包已满足排障需要。

**风险与约束**：未来如需远程错误上报需重新立项并评估隐私合规与上报端点。

**影响面**：`src/shared/types.ts`、`src/preload/types.ts`、`src/renderer/src/types/log.ts`、`src/main/services/LogService.ts`、`src/main/ipc/log.ts`、`src/renderer/src/views/settings/useSettingsDeveloper.ts`、`docs/BACKLOG.md`、`docs/安全复查-2026-12-Frond合并.md`、`CHANGELOG.md`。

## Decision-042 · 内置迷你浏览器与三档色彩管理（对齐 Eagle）

**日期**：2026-12-22

**决策**：

- **迷你浏览器**采用独立小窗 + `WebContentsView`：窗口本身只加载应用渲染层的本地工具栏路由 `/mini-browser`，远程网页放入子视图并使用独立持久化会话分区 `persist:leaf-mini-browser`；拒绝页面权限请求/检查、非 http(s) 导航与外链下载，远程页不开启 Node。地址栏输入由共享 `normalizeMiniBrowserUrl` 归一（显式 http(s) 校验、域名补 https、localhost/IPv4 补 http、其余走 Bing 搜索，`file://`/`javascript:`/`data:` 等一律拒绝）。网页右键菜单提供「另存图片到素材库 / 复制图片链接 / 复制链接地址 / 复制选中文字 / 导航 / 收藏当前页 / 系统浏览器打开」；入库图片落盘 `mini-browser/` 目录并以 `source='browser'` 登记素材，主窗口通过 `miniBrowser:imported` 事件刷新素材池。
- **色彩管理**采用与 Eagle 对齐的三档：未管理（默认）/ sRGB / Display P3。偏好写入 `userData/display.json`；应用启动时按档位向 Chromium 注入 `--force-color-profile`（`srgb` / `display-p3`；未管理不注入）。入口为设置 › 常用 › 外观与「显示」菜单；切换后由 `appliedProfile` 与 `profile` 差异计算 `restartRequired`，界面提示重启并提供「立即重启」入口。
- 两者入口补充：文件菜单「迷你浏览器…」与命令面板「工具：迷你浏览器」；设置项搜索索引新增「色彩管理」。

**理由**：独立窗口 + 隔离分区能避免远程页面接触应用权限与本地数据，同时保留完整浏览器交互；色彩管理作为启动级 Chromium 开关需要显式重启提醒，避免用户切换后困惑于无即时变化。

**风险与约束**：`--force-color-profile` 的具体表现依赖 Chromium/系统显示器色彩配置，多屏混合色域/HDR 场景需真机回归；mini 浏览器的收藏当前页复用 `BookmarkService` 的内网地址防护，本地/内网页面收藏会被拒绝（另存图片不受该防护影响）。当前 `interaction_ask` 未获用户回复时按推荐方案（独立小窗、菜单+设置页入口、重启生效）先行落地，如用户要求改为嵌入主窗或即时生效需按反馈调整。

**影响面**：`src/shared/{colorManagement,miniBrowser,ipc-contract}.ts`、`src/main/modules/displayConfig.ts`、`src/main/services/MiniBrowserService.ts`、`src/main/ipc/{display,miniBrowser}.ts`、`src/main/{index,modules/appMenu,modules/libraryRegistry}.ts`、`src/preload/{index,api/core.d}.ts`、`src/renderer/src/views/{MiniBrowserView.vue,SettingsView.vue,settings/SettingsGeneralTab.vue,settings/useSettingsPreferences.ts,settings/settingsItemIndex.ts,settings/useSettingsNav.ts}`、`src/renderer/src/{App.vue,router/index.ts,components/shell/LibraryCommandPalette.vue}`、`docs/BACKLOG.md`、`CHANGELOG.md`。

## Decision-043 · 3D 模型预览采用 three.js 按需懒加载

**日期**：2026-12-22

**决策**：按用户确认的「评估后直接接入」，3D 预览采用 `three`（MIT，^0.188.0）+ 官方示例加载器，渲染层动态 import 形成独立分包；首期内置 glb/gltf（单文件/内嵌 data URI）、obj、stl、ply、3mf、3ds，glb/gltf 通过 `DRACOLoader` 支持 KHR_draco_mesh_compression（decoder 文件由 Vite 以 URL 资源随懒加载分包输出，无需自定义协议），并通过 three 自带 `MeshoptDecoder` 支持 EXT_meshopt_compression（`meshopt_decoder.module.js` 随懒加载分包输出）；支持内嵌贴图。支持轨道控制（旋转/缩放/平移）、自动旋转、重置视角、网格与几何统计。模型读取复用 `rawfile://` 库内素材协议（新增 `supportFetchAPI/corsEnabled` 与 CORS 头，仍校验入库路径与锁态），单文件上限 200MB；CSP `connect-src` 补充 `data:` 与 `blob:` 仅供 GLTFLoader 读取内嵌 data URI 与 bufferView 贴图，不新增网络出口。

**理由**：three.js 是 MIT 开源、维护活跃、WebGL 生态最成熟的方案，官方加载器覆盖常见交换格式，无需自研解析器；懒加载 + 仅打官方 loader 控制包体增量（不引入 OCCT/Rhino3dm/IFC 等重型 CAD 内核）；纯渲染进程解析无脚本执行面，且读取路径仍受 rawfile 素材白名单约束。

**风险与约束**：STEP/IGES/DWG/DXF/IFC/SKP/RVT 等依赖 CAD 内核的格式不内置（用户 2026-12-22 明确不做 CAD 内核）；Meshopt 与 Draco 解码器均已接入；glTF 外部 .bin/贴图不加载（UI 已提示改用 .glb 或内嵌 data URI）；macOS/Linux WebGL 表现需真机回归。Windows 探针覆盖 STL/OBJ/内嵌 glTF/带贴图 GLB/Draco+贴图 GLB/Meshopt+贴图 GLB/PLY/3MF/3DS/损坏 glb 错误卡与 ESC 关闭。

**影响面**：`package.json`、`src/shared/model3d.ts`、`src/renderer/src/views/photos/components/{Model3DPreview.vue,PhotoPreviewMediaViews.vue,usePhotoPreviewText.ts,usePhotoPreview.ts}`、`src/main/modules/protocols.ts`、`src/renderer/index.html`、`THIRD_PARTY_NOTICES.md`、`docs/第三方依赖许可证.md`、`docs/BACKLOG.md`、`CHANGELOG.md`。

## Decision-044 · 图标风格统一与工具栏重叠修复（合并 master UI 整改）

**日期**：2026-12-25

**决策**：全应用图标收敛为单色线性风格。工具栏缩放区改为正常 flex 剩余空间居中（不再用
`absolute left-1/2` 与 `ml-auto` 工具组相撞）；AppIcon 沿用新架构 D-034 的 Lucide 24px+ 收口到 20px 视觉盒
（合并时曾试 16px，与 AppIcon.test.ts 回归闸冲突，故以 20px + flex 居中为准）；缩略图缩放按钮用纯 −/+ 而非放大镜；树节点折叠箭头改为兄弟真 `<button>` +
`ic-chevron-right` chevron（消除嵌套 `span[role=button]` 键盘不可达）；侧栏树与文件夹卡片
统一灰蓝线性文件夹图标，不再显示自定义 emoji（`photo_folders.icon` 与 `setFolderIcon` IPC
保留兼容历史数据，UI 不再消费）。同时保留 master UI 整改中的 AA 对比度语义 token、主操作
`--primary-*`、≥11px 排版下限（`2xs`/`3xs` 均为 11px）与 TitleBar 显性设置入口。

**理由**：截图审查发现工具栏图标互相压叠、线重粗细不一；侧栏 emoji 与线性文件夹混排破坏
视觉一致性。合并最新主干（D-034 Naive UI 迁移）时，以新架构为基底移植上述改进，避免自研
U* 组件与新体系并存。

**影响面**：Tokens / Tailwind fontSize / AppIcon / TitleBar / LibraryPanelRow / FolderCard /
designSystem 单测；D-034 已撤的自研 U* 套件不复活。后续清理（2026-12-28 代码审查）：文件夹
emoji 右键菜单入口与 `FOLDER_ICON_EMOJIS` 常量已移除（`folderMenuModel` / `useLibraryPanelMenus` /
`useFolderCardActions` / `libraryPanelModel` / `useLibraryPanel`），侧栏与卡片不再存在「点了没变化」
的死入口；`useToast` 移除自建计时器，悬停暂停改由 Naive `keepAliveOnHover` 承担；渲染层
`window.confirm` 全部迁移至 `useDialogs.confirmDialog`（Promise 风格，复用全局 NModal 确认框）；
孤儿文件 `LibraryShell.vue` / `constants/colorSwatches.ts` 删除，`tokens.css` 清掉无引用的 `--pomo-*`。

## Decision-045 · 全仓死代码清理（2026-12-28）

**日期**：2026-12-28

**决策**：完成一次全仓死代码专项清理，删除无运行时引用的文件、导出、资产、依赖与死分支：
1. **孤儿/仅测试文件**：删 `src/shared/frond/wire/preferences.ts`（类型与 preload/PreferencesDataStore
   重复且零引用）；删 `capture/core/{annotations,geometry}.ts` 与 2 个测试（截图交互已由
   electron-screenshots 提供，capture 仅承载贴图小窗）。
2. **图标资产**：删 6 个未引用 lucide 图标（含 `ic-emoji`）；`icon-sizes.ts` 删 377 条无资产对应声明；
   `AppIcon.vue` 删 `MULTI_COLOR` 白名单（9 项均无资产）、`isMultiColor` 与 `<img>` 分支，统一 mask 渲染。
3. **死导出**：删 43 个无引用值导出（`typedSql` 旧 API 7、`crypto` 5、`platform.ts` 4、两份 `repo.ts`
   重复 `mustGet/SQL_*` 6、其余 21），后续删 `toAccelerator` / `modKeyName` / `isLocalAddressLiteral`
   与 19 个无引用类型声明；对 465 处仅内部使用却带 `export` 的值/类型与 23 条 `export { … }` 列表做
   冗余导出收敛（保留 test-only 导出；`ipc-contract` 的契约表 `IpcContract` 保持 export）。
4. **依赖**：移出未使用的 `@vueuse/core`、`@playwright/test`（重复于 `playwright`）、
   `stylelint-config-html`、`stylelint-config-standard`；`pnpm-lock.yaml` 保留 39+2 个 `libc:` 字段；
   同步 `docs/第三方依赖许可证.md`。
5. **死 IPC 通道**：删除 `platform:setDockBadge / setProgressBar / requestUserAttention` 整链路
   （`src/main/ipc/platform.ts`、`main/ipc/index.ts`、`main/index.ts` 注册、preload 暴露与类型、
   `utils/platform.ts` 实现）。
6. **死路由分支**：删 `App.vue` 的 `HIDE_SHELL_ROUTES`/`ROUTE_LABEL_KEYS` 中 screenshot/recorder/
   duplicateGroups 项、`router/index.ts` 的 recorder/capture 骨架分支、`RouteLoading.vue` 对应模板与样式。
7. **死 i18n**：删 `routes.screenshotCapture/screenRecorderClip/duplicateGroups`、`app.name`、`common.back/
   forward/viewName/loading/searchResults/noSelection/selected` 与 `formatDate/formatNumber/formatSelected`
   （及其 2 个测试；保留 `messages` 供 4 语言 key 结构守护）。
8. **CSS**：删 `tokens.css` 中 47 个零 `var()` 引用变量（录屏旧变量 7、`--shot-*` 14、`--space-*` 8、
   `--motion-*` 4、`--z-*` 8、`--shell-sidebar-w*` 2、`--glass-saturate`、`--splash-glow`、`--sidebar-tint`、
   `--color-on-accent`）。

**理由**：合并后遗留大量历史模块（录屏/截图旧 UI、Frond 迁移残留）的未接线代码与资产；仅测试
保活的模块会持续消耗维护成本并掩盖真实覆盖。清理后 `lint` 门禁的 `check-source-integrity`
仍通过，`ipc-contract` main 642→639 / preload 622→619、`preload-arity` 668→665。

**影响面**：见上述文件；门禁：`pnpm lint` / `typecheck` / `vitest`（299 files、1818 passed、12 skipped）/
`pnpm build` / `licenses:check` 全绿。`fileIndexWorker.ts` 仍为构建入口（utilityProcess 以路径字符串启动，
非静态 import，`check-source-integrity` 仅提示不挡门）。
