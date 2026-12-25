# Leaf 工具箱与开发者脚本

本文档面向两类读者：想在应用内使用「工具箱」的用户，以及需要维护 `scripts/` 下校验、夹具、
发布与诊断脚本的开发者。应用内工具页的注册表是
`src/renderer/src/views/tools/toolCatalog.ts`，本文档与 `src/renderer/src/views/tools/devScripts.ts`
保持同步；新增工具或脚本时请一并更新这三处。

## 一、应用内工具箱

### 1. 入口与布局

- 左侧固定项「工具箱」（所有素材库视图通用），或直接访问 `/tools`。
- 深链接：`/tools?tool=<toolId>`（例如 `/tools?tool=health`），切换工具时会把当前 tool 写回 query，便于刷新保持状态。
- 布局沿用三栏壳子：`TitleBar` + 素材库 `LibraryPanel` + 工具导航（搜索、分类过滤、收藏/最近使用、完整偏好设置入口）+ 当前工具面板。
- 工具箱支持按名称、描述与关键词搜索；分类筛选与搜索可叠加。
- 工具行尾星标可收藏工具；收藏与最近使用（最多 5 个）保存在 `localStorage`（`leaf.tools.favorites.v1` / `leaf.tools.recents.v1`），刷新后保留。
- 全局命令面板（`Ctrl+K` / `⌘K`）可搜索「工具：<名称>」直接打开对应工具，或搜索「打开：工具箱」进入工具页。

### 2. 工具清单

| 分类       | 工具             | tool id          | 面板说明                                                                                                                                               |
| ---------- | ---------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 整理与维护 | 相似查重         | `duplicates`     | 全库 pHash 相似扫描 / MD5 相同文件扫描；结果复用 `DuplicateGroupsView`，支持忽略、导出报告、按推荐处理                                                 |
| 整理与维护 | 动作宏           | `actions`        | 内嵌 `AssetActionsPanel`（与 `ActionsModal` 共用）：新建/编辑/克隆动作流水线，对当前选中素材一键执行                                                   |
| 整理与维护 | 批量整理         | `batch-organize` | 对当前选中素材批量设置评分（1–5 星 / 清除）、收藏 / 取消收藏与追加标签；复用 `usePhotoActions`                                                         |
| 整理与维护 | 批量旋转与翻转   | `transform`      | 对当前选中图片批量旋转 90° / 180° / 270° 或水平 / 垂直翻转；逐张调用 `edit` IPC，不支持格式自动跳过                                                    |
| 整理与维护 | 标签管理         | `tags`           | 内嵌 `views/tags/index.vue`（`embedded` 模式，隐藏自带 TitleBar 与 LibraryPanel），管理群组、合并标签、常用标签与星标                                  |
| 整理与维护 | 库体检与存储分析 | `health`         | 内嵌 `LibraryHealthModal`，扫描断链、缩略图、向量、数据库健康度与空间分布                                                                              |
| 整理与维护 | 批量重命名       | `batch-rename`   | 作用于素材库当前选中项；复用 `BatchRenameModal` 与 `usePhotoSelection`                                                                                 |
| 整理与维护 | 格式转换         | `convert`        | 作用于当前选中项；复用 `ConvertModal`（WebP / PNG / JPG / AVIF）                                                                                       |
| 整理与维护 | 导出与预设       | `export`         | 作用于当前选中项；复用 `useExportPreset` 单例与 `ExportPresetModal`                                                                                    |
| 整理与维护 | 元数据清单       | `metadata`       | 导出 CSV / JSON 清单，或导入回填评分、收藏、描述与标签                                                                                                 |
| 整理与维护 | 备份与恢复       | `backup`         | 自动备份、数据库导出导入、库快照与恢复出厂                                                                                                             |
| 图片处理   | 图片压缩         | `image-compress` | 基于 Sharp 批量压缩选中位图，支持 5 档预设（网页分享/微信尺寸/小红书尺寸/头像尺寸/归档保真）或自定义格式、质量与最长边，产物入库为新素材               |
| 图片处理   | 图片尺寸调整     | `image-resize`   | 按最长边或百分比批量缩放选中图片，保持宽高比与原格式，默认不放大                                                                                       |
| 图片处理   | 隐私与元数据清理 | `privacy-clean`  | 优先用 ExifTool 无损剥离图片元数据（未安装或方向非 1 时回退 Sharp 重编码）；视频与音频走 FFmpeg 流拷贝丢弃容器元数据与章节                             |
| 音视频处理 | 视频压缩         | `video-compress` | 基于 FFmpeg 重编码选中视频为 H.264 / H.265（MP4）或 VP9（WebM），支持 5 档预设（网页分享/微信尺寸/小红书视频/抖音短视频/归档保真）、CRF 与最大高度限制 |
| 音视频处理 | 音频转码         | `audio-convert`  | 将选中音频在 MP3 / M4A / FLAC / WAV / OGG 之间互转，有损格式可调码率                                                                                   |
| 音视频处理 | 视频提取音频     | `extract-audio`  | 从选中视频提取音轨并转码为 MP3 / M4A / WAV 音频素材                                                                                                    |
| 音视频处理 | 视频截帧         | `extract-frame`  | 在指定时间点从视频截取一帧，输出 PNG / JPG 图片素材；支持秒数与 `mm:ss` / `hh:mm:ss`                                                                   |
| 音视频处理 | 视频转 GIF       | `video-to-gif`   | 截取视频片段（≤ 60 秒）转为 GIF，支持帧率、宽度与起始时间设置                                                                                          |
| 采集与集成 | 截图设置         | `screenshot`     | 内嵌偏好设置截图页签；截图触发仍走菜单「工具 → 截图」或全局快捷键                                                                                      |
| 采集与集成 | 书签收藏         | `bookmark`       | 打开 `BookmarkModal`，支持单条收藏与批量导入网址                                                                                                       |
| 采集与集成 | 剪藏与 MCP       | `clip`           | 内嵌偏好设置剪藏页签，管理剪藏服务与最小权限 Token                                                                                                     |
| 采集与集成 | 自动导入与剪贴板 | `autoimport`     | 内嵌偏好设置自动导入页签，管理监听文件夹与剪贴板导入                                                                                                   |
| 采集与集成 | Eagle 迁移       | `eagle`          | 导入 `.library` / `.eaglepack`，或导出 eaglepack                                                                                                       |
| 智能与扩展 | AI 模型与任务    | `ai`             | 内嵌偏好设置 AI 页签：OCR、正文抽取、向量索引、文本/视觉模型与调用统计                                                                                 |
| 智能与扩展 | 插件中心         | `plugins`        | 内嵌插件页签，并提供「打开插件中心」按钮（`PluginCenterModal`）                                                                                        |
| 数据与系统 | 统计面板         | `stats`          | 内嵌 `views/stats/index.vue`（embedded 模式），展示汇总卡与分布图                                                                                      |
| 数据与系统 | 整库迁移         | `migration`      | 把当前资源库迁移到移动磁盘并校验数据库                                                                                                                 |
| 数据与系统 | 任务中心         | `task-center`    | 统一查看媒体工具后台任务的排队、运行与历史，展示进度与结果摘要，支持取消与按原参数重试/再次运行                                                        |
| 数据与系统 | 操作历史         | `history`        | 内嵌 `OperationHistoryModal`，查看批量操作记录并撤销可逆操作                                                                                           |
| 诊断与开发 | 性能与日志       | `developer`      | 内嵌偏好设置开发者页签：日志模式、诊断包、崩溃报告、性能与 FFmpeg / ExifTool 探测与路径配置                                                            |
| 诊断与开发 | 开发脚本与文档   | `scripts`        | `scripts/` 速查列表（见下文），完整说明见本文档                                                                                                        |

### 3. 依赖素材选择的工具

`actions`、`batch-organize`、`transform`、`batch-rename`、`convert`、`export`、`image-compress`、`image-resize`、`privacy-clean`、`video-compress`、`audio-convert`、`extract-audio`、`extract-frame`、`video-to-gif` 依赖素材库页面的当前选择（`usePhotoSelection` 模块单例）：

- 工具箱会显示当前已选数量；未选中素材时按钮禁用，并提示先前往素材库（⌘1）选择。
- 选择状态与素材库实时同步；即使从素材库切换过来，选中状态仍保留。
- `transform` 仅处理 `isEditableImageFile` 允许的位图格式（HEIC / RAW / PSD 等会跳过）；批量执行前用确认框说明作用范围，完成后面板展示成功与失败数量。
- 媒体类工具按类型与扩展名判定可处理范围（如 `image-compress` 仅处理 JPG / PNG / WebP / AVIF，`privacy-clean` 额外覆盖 TIFF 及视频/音频），不支持的选中项计入「跳过」；产物一律写入当前库 `converted/` 并作为新素材入库，原文件保持不动。
- 这些工具不要求在工具箱页复制一套图片池，避免与素材库视图筛选产生两套语义。

### 4. 媒体处理工具（开源引擎薄封装）

图片与音视频工具不引入新依赖，也不自研编解码/基础算法：

- **图片**：复用项目已有 `sharp`（libvips）。处理链统一先 `rotate()` 按 EXIF 方向纠正，再缩放/重编码；Sharp 默认不携带 `withMetadata()`，因此输出天然剥离 EXIF / XMP / IPTC / GPS / 内嵌缩略图。PNG 保持原格式走无损压缩，JPG / WebP / AVIF 使用质量参数。
- **音视频**：复用项目内置 `@ffmpeg-installer/ffmpeg`（FFmpeg 4.4）。视频压缩用 `libx264` / `libx265` / `libvpx-vp9` + `aac`/`libopus`，音频转码用 `libmp3lame` / `aac` / `flac` / `pcm_s16le` / `libopus`；GIF 使用 `palettegen` + `paletteuse` 两遍调色板滤镜；隐私清理使用 `-map_metadata -1 -map_chapters -1 -c copy` 无损重封装。
- **IPC 与落盘**：IPC 共 7 个通道——`photos:mediaToolStart`（单参数为带 `tool` 的判别联合请求，只接受库内 UUID 与严格 zod 参数对象，不接受任意路径）、`photos:mediaToolCancel`、`photos:mediaToolList`、`photos:mediaToolCapabilities`、`photos:mediaToolProbeExiftool`、`photos:mediaToolSetExiftoolPath`、`photos:mediaToolPickExiftool`；主进程通过 `photos:mediaToolProgress` 事件推送任务进度。`MediaToolService` 只做文件到文件处理，`MediaToolBatchRunner` 统一落盘到 `activeSubdir('converted')`、用 `uniqueFilePath` 防重名、`photoRepository.addPhoto` 入库并送入缩略图/元数据处理队列，逐条隔离失败原因。任务快照携带原始 `request`，供任务中心重试复用。
- **后台队列与取消**：`MediaToolJobQueue` 串行执行（并发 1），任务快照保留 30 分钟（上限 30 个），状态为 `queued / running / done / cancelled / failed`。面板显示排队位置、`已完成/总数`、当前文件与进度条，可点击「取消」；运行中取消会触发 `AbortSignal`（终止 FFmpeg 子进程 / 中止 Sharp 流程）并清理当前输出半成品，已生成副本保留入库。切换工具页不会中断任务，回到面板经 `mediaToolList` 恢复进度与结果。
- **任务中心**：工具箱「数据与系统」下的 `task-center` 面板统一展示所有媒体任务，使用与工具面板相同的模块级任务 store；进行中任务置顶显示进度与取消按钮，终态任务显示结果摘要、产物与失败原因，支持按原参数「重试 / 再次运行」、跳转对应工具、查看产物与打开所在文件夹。
- **预设**：图片压缩 5 档（`网页分享 / 微信尺寸 / 小红书尺寸 / 头像尺寸 / 归档保真`）与视频压缩 5 档（`网页分享 / 微信尺寸 / 小红书视频 / 抖音短视频 / 归档保真`），定义在 `src/shared/mediaTools.ts`；点击预设填充参数，手动调整任一字段后自动显示为「自定义参数」。
- **可选 ExifTool 无损清理**：不新增 npm 依赖、不随安装包捆绑。按「设置指定路径（偏好键 `mediaTools:exiftoolPath`）→ `LEAF_EXIFTOOL_PATH` 环境变量 → `process.resourcesPath/exiftool/exiftool(.exe)` → 系统 PATH」顺序探测并缓存；设置页「性能与日志（诊断与开发）」提供路径输入、浏览选择、保存并探测、一键探测与恢复自动探测，隐私清理面板也提供「配置 ExifTool」直达入口并显示实际来源与路径。仅当图片未记录方向或方向为 1 时，复制输入后执行 `exiftool -all= -overwrite_original` 无损剥离。方向非 1、未安装或执行失败时清理半成品并回退 Sharp 重编码（JPEG/WebP 质量 95、AVIF 75、TIFF 100，先 `rotate()` 烘焙方向）。
- **结果摘要与操作历史**：结果摘要除生成数量、跳过/失败原因与体积变化外，提供「在素材库查看」（选中首个产物并跳转素材库）与「打开所在文件夹」入口；任务进入终态后自动写入本地操作历史（`leaf.operation-log`），支持撤销将本次生成的副本移入回收站。
- **测试**：相关单测见 `src/shared/__tests__/mediaTools.test.ts`、`src/main/services/__tests__/MediaToolService.test.ts`（含真实 FFmpeg 合成样本）、`MediaToolBatchRunner.test.ts`、`MediaToolJobQueue.test.ts` 与 `src/main/ipc/__tests__/validation.test.ts`；真机 E2E 见 `e2e/tools.spec.mjs`（含后台切页恢复、进度展示、取消清理半成品、预设、任务中心重试、ExifTool 设置与操作历史断言）。

### 5. 复用偏好设置页签

`SettingsView.vue` 支持内嵌模式：

```vue
<SettingsView embedded :embedded-tab="'ai'" />
```

- `embedded` 为 true 时不渲染遮罩、左侧导航与底部按钮，只渲染指定页签；`embeddedTab` 取偏好设置页签 id（`general` / `sidebar` / `control` / `shortcuts` / `screenshot` / `notification` / `privacy` / `autoimport` / `ai` / `plugins` / `clip` / `developer`）。
- 内嵌模式不注册 ESC 返回栈（`useSettingsViewLifecycle` 收到 no-op 的 attach/detach），避免在工具箱按 Esc 跳回素材库。
- 仍会执行完整初始化与卸载清理（含更新事件订阅、向量状态定时器、迁移进度监听等）。

### 6. 新增工具

1. 在 `toolCatalog.ts` 的 `ToolId` 与 `TOOLS` 中登记工具（名称、描述、分类、图标、关键词、`settingsTab`）。
2. 若复用偏好设置页签：填写 `settingsTab`；否则在 `views/tools/components/` 新建面板并在 `ToolPanelHost.vue` 的 `CUSTOM_PANELS` 注册（需要额外 props 时补 `customPanelProps`）。
3. 需要为工具页新增动作按钮时，在 `ToolPanelHost.vue` 中按 `tool.id` 分支处理。
4. 更新本文档的工具清单与 `CHANGELOG.md`（用户可感知变化）。

### 7. 与偏好设置、旧弹窗的关系

- 工具箱复用现有组件和 composable，不复制业务实现；设置项仍以偏好设置为唯一编辑入口，工具页是同一份状态的内嵌视图。
- 原有弹窗（动作宏、库体检、操作历史、批量重命名、格式转换、导出预设、书签、插件中心）继续保留原入口；`LibraryHealthModal`、`OperationHistoryModal` 与 `views/tags/index.vue` 增加内嵌模式以支持无遮罩内嵌，`ActionsModal` 与工具箱共用 `AssetActionsPanel`。

## 二、开发者脚本（`scripts/`）

### 前置环境

- Node：项目期望 `>=20 <21`；Node 22 会打印 engine 警告，但当前 CI 与本地验证均可运行。
- pnpm 9；安装依赖时若本地 store 与 `node_modules/.modules.yaml` 不一致，请带 `--store-dir` 指向既有 store。
- Python 夹具脚本需要对应依赖（`python-docx` / `openpyxl` / `python-pptx` / `reportlab` / `pypdf`）。
- 部分夹具脚本需要 ffmpeg 或网络下载样本；产物通常不入库。

### 1. 校验门禁

| 脚本                             | 命令                                                                | 作用 / 何时运行                                                                    |
| -------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `check-sfc-integrity.mjs`        | `node scripts/check-sfc-integrity.mjs`                              | 检查 `.vue` 模板/脚本段是否残缺；`pnpm lint` 已包含                                |
| `check-source-integrity.mjs`     | `node scripts/check-source-integrity.mjs`                           | 检查截断文件、缺失资源与死文件；`pnpm lint` 已包含                                 |
| `check-ipc-contract.mjs`         | `node scripts/check-ipc-contract.mjs`                               | 核对 IPC 契约、preload 暴露与主进程 handler；`pnpm lint` 已包含                    |
| `check-preload-arity.mjs`        | `node scripts/check-preload-arity.mjs`                              | 比对 preload 实现与类型声明的参数个数；`pnpm lint` 已包含                          |
| `check-dependency-policy.mjs`    | `node scripts/check-dependency-policy.mjs`                          | 依赖大版本基线检查；`pnpm lint` 已包含                                             |
| `check-doc-consistency.mjs`      | `node scripts/check-doc-consistency.mjs`                            | 文档与代码一致性闸（Electron 版本、BACKLOG、`leaf://` 协议等）；`pnpm lint` 已包含 |
| `check-core-coverage.mjs`        | `pnpm test:coverage:core` 或 `node scripts/check-core-coverage.mjs` | 核心目录覆盖率门（数据库、服务等）                                                 |
| `check-worktree-state.mjs`       | `node scripts/check-worktree-state.mjs` / `--strict`                | 写盘前对账（只读）；CI 用 `--strict`，有已跟踪改动即失败                           |
| `check-light-mode-readiness.mjs` | `node scripts/check-light-mode-readiness.mjs`                       | 浅色主题静态兼容检查（硬编码 hex、内联颜色等）                                     |
| `lint-css-changed.mjs`           | `pnpm lint:css:changed`                                             | 只对 git 改动的 `.vue/.css/.less` 跑 stylelint token 规则                          |
| `check-release-tag.mjs`          | `pnpm check:release -- --tag v1.2.3`                                | 发布前版本一致性校验（tag 与 package/更新配置）                                    |

### 2. 测试夹具

| 脚本                            | 命令                                         | 产物 / 说明                                                                                        |
| ------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `make-ai-eval-fixtures.mjs`     | `node scripts/make-ai-eval-fixtures.mjs`     | 合成 AI 评估集（50 图 + 20 查询 + 10 动作）→ `e2e/fixtures/ai-eval/`                               |
| `make-ai-eval-real.mjs`         | `node scripts/make-ai-eval-real.mjs`         | 从 Wikimedia Commons 拉真实照片评估集 → `e2e/fixtures/ai-eval-real/`（仅本地评估）                 |
| `make-office-fixtures.py`       | `python scripts/make-office-fixtures.py`     | Office 预览矩阵夹具（docx/xlsx/pptx/odt/ods/odp/rtf/epub/损坏样本）→ `e2e/fixtures/office-matrix/` |
| `make-pdf-matrix.py`            | `python scripts/make-pdf-matrix.py`          | 20 个 PDF 边界样本 → `e2e/fixtures/pdf-matrix/`（需 `reportlab`、`pypdf`）                         |
| `make-video-codec-fixtures.mjs` | `node scripts/make-video-codec-fixtures.mjs` | 视频编码 / HDR / 旋转样本矩阵 → `e2e/fixtures/video-codecs/`（需 ffmpeg）                          |
| `fetch-raw-fixtures.mjs`        | `node scripts/fetch-raw-fixtures.mjs`        | 按需下载相机 RAW 样本（不入库）；对应 RAW 测试在本机缺样本时跳过                                   |
| `fetch-audio-fixtures.sh`       | `bash scripts/fetch-audio-fixtures.sh`       | 下载三份音频真素材到 `LEAF_AUDIO_DIR`（默认不入库）                                                |

### 3. 构建与发布

| 脚本                               | 命令                                                                                    | 作用                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `app-icon-map.mjs`                 | `node scripts/app-icon-map.mjs`                                                         | 缺失 Eagle 图标的 Lucide 替代映射表（键为 `AppIcon` 名称，值为 lucide-static 文件名） |
| `generate-app-icons.mjs`           | `node scripts/generate-app-icons.mjs`                                                   | 按映射把 Lucide SVG 复制到 `src/renderer/src/assets/lucide-icons/`                    |
| `icon-inventory.mjs`               | `node scripts/icon-inventory.mjs`                                                       | 扫描源码中的 `AppIcon` 引用并列出缺口（缺失时退出码 1）                               |
| `generate-sbom.mjs`                | `pnpm sbom`（`--out sbom.cdx.json`）                                                    | 从生产依赖生成 CycloneDX 1.5 SBOM；发布附件与 CI artifact                             |
| `generate-third-party-notices.mjs` | `pnpm licenses` / `pnpm licenses:check`                                                 | 生成或校验第三方许可清单（`--check` 用于 CI）                                         |
| `generate-release-notes.mjs`       | `pnpm notes` / `node scripts/generate-release-notes.mjs --write`                        | 从上一个 `v*` tag 到 HEAD 的提交生成 CHANGELOG 草稿，需发布前润色                     |
| `write-release-checksums.mjs`      | `node scripts/write-release-checksums.mjs --dir dist --out dist/SHA256SUMS-win-x64.txt` | 为发布安装包生成 SHA256SUMS（不含 blockmap/更新元数据）                               |
| `compare-builds.mjs`               | `node scripts/compare-builds.mjs out-a out-b`                                           | 比较两次构建产物 SHA256，用于可复现构建验证                                           |
| `build-plugin-packages.mjs`        | `pnpm build:packages`                                                                   | 构建 `packages/frond-plugin-sdk` → `packages/frond-raycast-api` 的 `dist`（单测前自动执行） |

### 4. 环境与诊断

| 脚本                     | 命令                                      | 作用                                             |
| ------------------------ | ----------------------------------------- | ------------------------------------------------ |
| `check-ai-env.mjs`       | `node scripts/check-ai-env.mjs`           | 检查本机 onnxruntime / AI 运行环境，不启动应用   |
| `bench-embedding.mjs`    | `node scripts/bench-embedding.mjs [张数]` | 向量化与语义检索基准（纯 Node，默认 100 张）     |
| `capture-shell.mjs`      | `node scripts/capture-shell.mjs`          | 启动应用并截图，做视觉走查                       |
| `patch-dev-electron.mjs` | `pnpm dev` 自动执行                       | macOS 开发态重命名 Electron 壳子（打包态不影响） |

### 5. 与 pnpm 脚本的关系

- `pnpm lint`：eslint + `check-sfc-integrity` + `check-source-integrity` + `check-doc-consistency` + `check-ipc-contract` + `check-preload-arity` + `check-dependency-policy`。
- `pnpm lint:css:changed`：`lint-css-changed.mjs`；完整 CSS 检查用 `pnpm lint:css`。
- `pnpm typecheck` / `pnpm build` / `pnpm test`：常规提交前验证；动主进程/渲染加载链加跑 `pnpm build`。
- `pnpm test:e2e:core`：CI 核心 e2e 电池；`pnpm test:a11y` 单独跑无障碍用例。
- `pnpm licenses`、`pnpm licenses:check`、`pnpm sbom`、`pnpm notes`、`pnpm check:release`：发布/法务相关脚本入口。

### 6. 注意事项

- `scripts/_probes/` 是一次性调试脚本归档位，不纳入 git、不作为实现依据。
- 夹具产物若体积较大或来自网络，按脚本注释决定是否入库；不要顺手提交二进制样本。
- 修改 IPC / preload / 路由 / 文档口径后，先跑 `pnpm lint` 再提交；CI 会跑 `check-worktree-state.mjs --strict`。
