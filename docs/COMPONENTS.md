## 9. Edge 壳层重构新增组件（2026-09）

> 素材库独立版参照 Microsoft Edge（Fluent 风格）重构壳层与素材库视图，本节为本次新增/改造组件的清单与约定。
> 视觉一律走 `tokens.css` v4（禁裸色值）；动效走 motion tokens 且尊重 `prefers-reduced-motion`。

### 9.1 TitleBar（替代 TopBar）

- 窗口标题栏行：整条 `-webkit-app-region: drag`，内部控件 `no-drag`；darwin 左侧 80px 红绿灯留白（`titleBarStyle: hiddenInset`，仅 darwin）。
- 结构：Logo ＋ 中部 `LibraryTabStrip` ＋ 右侧操作（搜索→聚焦 ⌘K、主题快切、设置、关于）。
- 高度 `--shell-topbar-h`（2.5rem）不变；win/linux 保留系统标题栏，本组件自动隐藏拖拽留白。

### 9.2 LibraryTabStrip

- Edge 圆角标签页：类型图标＋标题＋关闭 ×；活动 tab 浮起（surface-2 + shadow-xs），非活动透明 hover surface-hover。
- 交互：点击激活、中键/× 关闭、＋ 新建、溢出 ▾ 列表、HTML5 拖拽排序；`⌘T` 新建、`⌘W` 关闭、`Ctrl+Tab` 切换。
- 状态源：`stores/useLibraryTabs.ts`（pinia，localStorage 持久化，至少保留 1 个 tab）。

### 9.3 LibraryPanel（替代 Sidebar）

- 树形资源面板：图库（全部图片/收藏/地图）、智能夹、相册、文件夹、标签（色点+层级）、回收站（badge）；底部固定设置/关于。
- 折叠 = 整栏隐藏（标题栏 ☰ 切换）；活动项 = 圆角填充 pill（bg-brand-500/10，弃左缘色条）。
- 交互：点击在当前 tab 打开、⌘click/中键新开 tab、右键上下文菜单、外部拖拽（卡片）落入相册/文件夹/标签。

### 9.4 FilterBar（原内联筛选条组件化）

- 类型 chips · 色相桶 · 格式/分辨率/时间快筛 · 布局三态 segmented（方格/瀑布流/列表）· 排序 ▾ · 总数。
- 状态随 tab（useLibraryTabs），不再放视图本地 ref。

### 9.5 PhotoToolbar（重构为分组＋溢出）

- 18 个平铺按钮 → 导入▾｜标签·相册·文件夹·智能夹｜查重·重命名·转WebP·书签｜选择模式｜🔒｜⋯ 溢出（危险项收纳）。
- 32px 图标按钮 + 分组分隔线；全部裸色值换 token。

### 9.6 PhotoListView

- 列表布局（补 Eagle 差距 #11）：40px 缩略图 + 名称 + 类型徽章 + 尺寸/大小 + 日期 + 评分 + 标签。
- `layout: 'grid' | 'waterfall' | 'list'` 三态；排序（名称/日期/大小/评分）与网格通用。

### 9.7 UContextMenu（ui 套件新增；D-034 已迁至 components/ContextMenu.vue 的 NDropdown 实现）

- Fluent 风右键菜单：rounded-lg + shadow-md + fast 动效、键盘可达（↑↓/Enter/Esc）、边缘翻转定位。
- 使用点：网格卡片（含回收站/多选态）、LibraryPanel 节点。

### 9.8 UPromptModal（ui 套件新增；D-034 已迁至 components/GlobalPromptModal.vue）

- 单输入小模态，替代散落的 `window.prompt`（相册/文件夹重命名等）。

### 9.9 composables（views/photos/composables/）

`usePhotoData` / `usePhotoFilters` / `usePhotoSearch` / `usePhotoActions` / `useDuplicateScan` / `usePreview` / `usePhotoKeyboard` / `useConfirmDialog`——`views/photos/index.vue` 收敛为组装层（~300 行）。
`useWallpaper`（新增）：三处「设为壁纸」入口（预览面板 / 卡片右键 / 检查器）共用一份策略菜单与 toast 文案；适配判定与出图在主进程，见 Decision-016。

---

## 9.a Eagle 布局对齐（D-011，2026-09）

- **TitleBar** 重写为 Eagle 单行工具栏：左段 导入▾/布局切换/侧栏开关；中段 ‹ › + 面包屑（路径+总数）；右段 进度 pill/缩略图滑块/筛选开关/⋯更多/主题/设置/关于。
- **LibraryTabStrip** 移除（D-011 去标签页）；**PhotoToolbar** 移除（职责拆入 TitleBar/FilterBar/侧栏组头）。
- **LibraryPanel** 重排：库名行 → 固定项（带计数）→ 智能文件夹/相册/文件夹/标签小节；底部设置/关于移除。
- **FilterBar**：行首搜索框（id=library-search + AI 开关）；选择态 chip「已选 N ✕」。
- **PhotoGrid/PhotoListView**：卡片下方常驻两行（文件名 + 尺寸），Eagle 卡片元信息样式。

> 注：本节及后续各节中的「相册」（AlbumModal/相册组/加入相册…/`album:` 视图）已随
> **D-027 撤销手动相册**（2026-09-27）整体出库，组织维度=文件夹/智能夹/标签；
> 历史条目按当时状态保留。

## 9.b 三轮像素级对齐（2026-09-03，对照 Eagle 4 真机实测）

- **TitleBar** 控件顺序对齐 Eagle：左段 🔔通知/＋导入/▤侧栏；右段 −滑块+/⚡插件(打开 PluginCenterModal 插件中心，D-025)/⋯更多/▦布局/▽筛选▾(维度池)/🔍搜索（最右）。主题/设置/关于移入「更多」菜单（原生菜单 ⌘, 亦有设置）。「更多」常驻任意页面。
- **DimensionPoolPopover**（新组件）：筛选维度池弹层（搜索+图钉），TitleBar 漏斗▾ 与 FilterBar「＋」共用；图钉集经 `leaf:dimensions-changed` 事件跨组件同步（localStorage 单源）。
- **LibraryPanel**：固定项=全部/未分类/未标签/随机模式/标签管理/回收站（Eagle 顺序；「未加标签→未标签」）；删「全部标签」与「快捷入口」组（收藏/最近添加/最近查看转为智能文件夹组预置行）；删侧栏标签组（标签归「标签管理」页）；智能文件夹组头去计数；文件夹树逐行 ▸ 折叠（`leaf.sidebar-folder-expanded` 持久化，默认折叠）；文件夹右键=打开/重新命名/新建文件夹(预选父级)/新建智能收藏夹/删除。
- **PhotoGrid** 卡片简介两行对齐 Eagle：L1 `格式: X 尺寸: W × H 文件大小: Y`（视频音频=时长段，书签=域名，字体=字体）＋ L2 `修改日期: … 创建日期: …`（10px 灰字）。
- **PhotoInspector** 单选结构对齐：类型徽标＋置顶 pin 头部 → 预览图(高160 contain) → 6 快捷图标(默认应用/Finder/复制/以图搜图/重命名/回收站) → 名称就地编辑 → 注释 → 标签 → 文件夹 → 基本信息(评分星+尺寸/文件大小/格式/时长/添加/创建/修改日期) → EXIF(含拍摄) → 主色/插件 → 底部「导出」整宽按钮；批量态保留原操作区。
- **index.vue** 网格空白区右键菜单（新建文件夹/新建智能收藏夹/粘贴⌘V/全选⌘A/重新加载⌘R/文件夹视图含「打开文件夹设置…」）；卡片命中守卫走 `[data-photo-id]/.photo-item`。
- **filterDimensions** 默认图钉集与顺序=颜色/标签/文件夹/形状/评分/格式（Eagle 实测）。
- 视图：`random` = 侧栏「随机模式」专有视图（候选池打散，与 shuffle 开关叠加）。

## 9.c 四轮整窗对照修正（2026-09-03）

- **卡片**：文件名 + 单行简介（`showSummary` 枚举 none/dimensions/size/added/modified/created，LayoutPopover 简介下拉）；扩展名徽章移至缩略图左上；网格平铺（移除日期分组头）。
- **常驻右栏**：新 `LibraryInfoPanel.vue`（无选中/非文件夹视图时显示：视图过滤输入框 + 基本信息 文件数/文件大小）；检查器宽度统一 240（w-60）。
- **筛选 chips**：新 `DimensionChip.vue` + `OptionRow.vue`——图标+文字按钮弹层化（颜色/标签/文件夹/形状/评分/格式），激活态描边；其余维度暂保留内联控件。
- **侧栏**：组头 chevron/＋ 悬停显现；文件夹树缩进参考线（PanelRow `depth`）。

## 9.b 三轮像素级对齐（2026-09-03，对照 Eagle 4 真机实测）

- **TitleBar** 控件顺序对齐 Eagle：左段 🔔通知/＋导入/▤侧栏；右段 −滑块+/⚡插件/⋯更多/▦布局/▽筛选▾(维度池)/🔍搜索（最右）。主题/设置/关于移入「更多」菜单（原生菜单 ⌘, 亦有设置）。「更多」常驻任意页面。
- **DimensionPoolPopover**（新组件）：筛选维度池弹层（搜索+图钉），TitleBar 漏斗▾ 与 FilterBar「＋」共用；图钉集经 `leaf:dimensions-changed` 事件跨组件同步（localStorage 单源）。
- **LibraryPanel**：固定项=全部/未分类/未标签/随机模式/标签管理/回收站（Eagle 顺序；「未加标签→未标签」）；删「全部标签」与「快捷入口」组（收藏/最近添加/最近查看转为智能文件夹组预置行）；删侧栏标签组（标签归「标签管理」页）；智能文件夹组头去计数；文件夹树逐行 ▸ 折叠（`leaf.sidebar-folder-expanded` 持久化，默认折叠）；文件夹右键=打开/重新命名/新建文件夹(预选父级)/新建智能收藏夹/删除。
- **PhotoGrid** 卡片简介两行对齐 Eagle：L1 `格式: X 尺寸: W × H 文件大小: Y`（视频音频=时长段，书签=域名，字体=字体）＋ L2 `修改日期: … 创建日期: …`（10px 灰字）。
- **PhotoInspector** 单选结构对齐：类型徽标＋置顶 pin 头部 → 预览图(高160 contain) → 6 快捷图标(默认应用/Finder/复制/以图搜图/重命名/回收站) → 名称就地编辑 → 注释 → 标签 → 文件夹 → 基本信息(评分星+尺寸/文件大小/格式/时长/添加/创建/修改日期) → EXIF(含拍摄) → 主色/插件 → 底部「导出」整宽按钮；批量态保留原操作区。
- **index.vue** 网格空白区右键菜单（新建文件夹/新建智能收藏夹/粘贴⌘V/全选⌘A/重新加载⌘R/文件夹视图含「打开文件夹设置…」）；卡片命中守卫走 `[data-photo-id]/.photo-item`。
- **filterDimensions** 默认图钉集与顺序=颜色/标签/文件夹/形状/评分/格式（Eagle 实测）。
- 视图：`random` = 侧栏「随机模式」专有视图（候选池打散，与 shuffle 开关叠加）。

## 9.c 四轮整窗对照修正（2026-09-03）

- **卡片**：文件名 + 单行简介（`showSummary` 枚举 none/dimensions/size/added/modified/created，LayoutPopover 简介下拉）；扩展名徽章移至缩略图左上；网格平铺（移除日期分组头）。
- **常驻右栏**：新 `LibraryInfoPanel.vue`（无选中/非文件夹视图时显示：视图过滤输入框 + 基本信息 文件数/文件大小）；检查器宽度统一 240（w-60）。
- **筛选 chips**：新 `DimensionChip.vue` + `OptionRow.vue`——图标+文字按钮弹层化（颜色/标签/文件夹/形状/评分/格式），激活态描边；其余维度暂保留内联控件。
- **侧栏**：组头 chevron/＋ 悬停显现；文件夹树缩进参考线（PanelRow `depth`）。

## 十五轮（2026-09-16，Eagle 4.0 同屏实拍对齐）

- **PhotoInspector**：预览图左上扩展名徽标、预览下方主色板色点行（006 `palette`，无值退化单主色）、
  名称框纯名（保存自动拼回扩展名）、日期斜杠式、未归类文件夹区块「＋」、右下 `?` 帮助钮（开命令面板）、
  导出按钮深灰、移除 ✕（面板显隐走布局弹层「检查器」开关）。
- **AssetThumb**：新增文本内容预览卡（kind=file 且 txt/md/json 等，懒加载 readTextFile，400 字截断）。
- **TitleBar**：搜索框右侧 ˅ 下拉（AI 语义搜索开关 + 最近搜索历史 + 清除，localStorage 上限 10）；
  新增 ✦ 动作按钮（⚡ 与 ▦ 之间，Eagle ic-toolbar-action 同位）；移除 ⋯更多按钮（入口迁原生菜单）。
- **ActionsModal + useAssetMacros**：素材动作宏 MVP——步骤（重命名/加标签/评分/备注/转WebP/移入文件夹）
  顺序执行于当前选中，localStorage `leaf.macros.v1`；空态「建立动作」引导。
- **LibraryPanel**：文件夹右键补「在新窗口中打开」「改变颜色…」（007 `color`，二级色板 9 色，
  侧栏图标染色覆盖名称派生色）。
- **index.vue 卡片菜单**：按 Eagle 4.0 实拍重排；新增 在新窗口打开 / 插件… / 分享（降级复制） /
  添加至上次使用的文件夹…（FolderModal 归组时记录）。
- **libraryTabs**：`boot-view` 参数驱动新窗口初始视图；引导窗口（sessionStorage 标记）不回写持久化。

## 右栏宽度收口（2026-09-20，对齐 D-018）

- 新增 token `--shell-inspector-w: 250px`（Eagle 4.0 `.inspector{width:250px}`，实测记录见
  本地归档 `references/eagle/`）。右栏三个全高面板——`PhotoInspector` /
  `FolderInspector` / `LibraryInfoPanel`——一律用它，此前是 260 / 240 / 240 三个值，
  选中与取消选中会让右栏跳 20px。
- `--shell-library-panel-w` 280→300（同上 spec 的 `.sidebar{width:300px}`）；
  左侧栏宽度只有 token 一处，`index.vue` 折叠动画与 `TitleBar` 红绿灯避让都读变量。
- F8 高级模式不再加宽检查器（`expanded` 此前只影响宽度 class，加宽后是一栏空白）：
  改为信息全展开——基本信息尾部多出 文件路径 / 原始路径 / 像素总数 / 感知哈希 / 内容哈希，
  三个日期与 EXIF 拍摄时间补秒、GPS 补到 6 位小数，EXIF 值与图片文字/文档正文不再截断。

## 预览弹窗去挤（2026-09-20，对齐 D-019）

- **PhotoPreview 顶栏**改为单行 32px 图标键（`.pv-icon`）：关闭 / 上一张 / 下一张 / 文件名 + 计数 /
  评分五星 / 收藏 / 幻灯片 / ⋯ 更多。图标全部走 `AppIcon`（本地图标资产，mask + currentColor）。
  低频与破坏性动作（找相似、设为壁纸、壁纸适配方式、重命名、在文件夹中显示、用默认应用打开、
  复制文件路径、导出、丢到回收站）收进 ⋯ 菜单，不再有常驻红色「从库中移除」大按钮。
- **快捷键提示**（`shortcutHint`）不再常驻占一整列：`.pv-hint` 建框时浮出，5s 内自动淡出。
- **缩放 HUD** 的「100% / 适应」文字键换成 `ic-toolbar-zoom-actual` / `ic-toolbar-zoom-fit` 图标键，
  百分比数字保留可读。
- **外框静止淡出**：顶栏 / 缩放 HUD / 底部两行共用 `chromeVisible` 一个状态，鼠标静止 2.2s 一起淡出、
  一动即回；指针停在外框上（`pinChrome`）或正在外框的输入框里打字时不收。简报模式控制栏并入同一套计时
  （原 `briefControlsVisible` / `resetBriefControlsTimer` 已合并删除）。

## 插件中心（P1 离线核心，D-025 · 2026-09-27）

- **PluginCenterModal**（components/plugins/）：三栏中心——分类 tab+搜索｜插件列表（来源徽标
  内置/已导入/开发者目录 + USwitch 启停）｜详情（描述/权限清单/入口/卸载）。导入 `.leafplugin`
  走 `plugins:pickAndImport`（选文件→权限确认→落盘）；卸载/安装过 requestConfirm。取代旧
  PluginManagerModal 的 TitleBar 挂载（文件保留）。
- **usePluginRegistry**（composables/）：渲染层插件单例——全量列表 + enabledPlugins 视图 +
  乐观启停（IPC 失败回滚）；reload 自吞错误（消费方 onMounted void 调用）。
- **PluginService 扩展**：setEnabled/isEnabled（pref `plugins:enabled:<id>`，缺失=启用）、
  uninstall（仅 userData/plugins 安装件）、importPlugin（yauzl 解包 + zip slip 防护 + 同 id 拒绝）、
  listAll（ManagedPlugin：+enabled/+source）。类型单源 `src/shared/plugin.ts`。
- 消费方 PhotoInspector/PhotoPreview 改读 enabledPlugins——禁用插件扩展点即时消失。

## 素材类型语义与右键动作（2026-12-17）

- **`src/shared/assetVisuals.ts`**：素材类型视觉与能力的唯一判定源。
  - `getAssetFileVisual` 输出 `{ category, icon, label }`：PDF → `pdf/ic-file-text/PDF`；PSD / PSB /
    AI / EPS（即使 `kind='image'`）→ `design/ic-file-design` + 对应扩展名标签；普通位图仍为
    `image/ic-file-image/图片`。新增 `ic-file-design.svg`（Lucide `file-pen`）。
  - 能力判定：`isImageAsset` / `isVideoAsset` / `isAudioAsset` / `isFontAsset` / `isBookmarkAsset` /
    `isOfficeDocAsset` / `isTextualAsset` / `isThumbableAsset` / `isBitmapImageAsset` /
    `isAnimatedCoverAsset`。其中 `isBitmapImageAsset` 排除 PDF/AI/PSD/PSB/EPS，位图动作
    （AI 编辑、裁切封面、A/B 对比、转 WebP、对比候选）统一用它。`bookmarkTitleOf` 统一去掉
    抓取时间戳与随机短哈希前缀。
  - `SelectionCapabilities` / `selectionCapabilitiesOf`：单选 `singleAudio/singleFont/singleBookmark/
singleOfficeDoc/singleThumbable`，纯类型多选 `allAudio/allFonts/allBookmarks/allOfficeDocs` 等；
    混合多选按「全部满足」取交集，类型专属动作自然隐藏。
- **`photoContextMenuTypeActions.ts`**：右键类型专属动作的构建与分发，`usePhotoContextMenu.ts`
  只负责调用与主分发。
  - 单选：音频「播放音频 / 复制时长」；字体「安装字体 / 复制字体信息」；书签「打开来源链接 /
    复制来源链接 / 复制书签标题」（无 `sourceUrl` 时隐藏链接动作）；Office「复制文档正文 /
    提取或重新提取文档正文」，PDF 排除。
  - 纯类型多选：批量复制时长/字体信息/书签标题/文档正文，批量「打开来源链接」与「安装字体」；
    批量打开书签上限 10 个、批量安装字体上限 5 个，均经 `useDialogs().requestConfirm` 二次确认
    并提示跳过数量。正文提取返回未开启时 Toast 提供「启用并重试」。
- **预览与检查器**：
  - `usePhotoPreview.ts` 通过 `assetVisuals` 计算 `isRasterImage` / `isThumbable` 等能力；
    `PhotoPreviewToolbar` 仅在 `ctx.isThumbable` 时显示自定义缩略图，`usePhotoPreviewCompare`
    候选只用 `isBitmapImageAsset`；`usePhotoPreviewText` / `usePhotoPreviewBookmark` /
    `usePhotoPreviewVideo` 共用类型判定。
  - `PhotoInspector` 按类型裁剪信息（非图片不显示 EXIF/主色，音频显示时长与节拍）；`PhotoPreview`
    支持 `autoplayAudio`（`usePreview.openPhoto(photo,{autoplayAudio:true})` 触发，同一 id 只播一次）。
  - `AssetThumb.vue` 兜底图标取 `fileVisual.icon`；`AudioPlayer.vue` 改用 `AppIcon`；
    `PhotoListView.vue` 类型列直接使用 `getAssetFileVisual` 的图标与标签。
- **测试**：`assetVisuals.test.ts`、`photoContextMenuTypeActions.test.ts`、
  `usePhotoPreviewCompare.test.ts`、`PhotoPreviewNonBitmapActions.test.ts`、
  `PhotoListView.types.test.ts`；真机 `e2e/context-menu-types.spec.mjs` 覆盖单选/多选/混合多选与
  批量确认框，已纳入 `pnpm test:e2e:core`（共 15 个 spec）。
- `AssetThumb` 内部按 `kind` 的渲染分支与 `usePhotoFilters` 的 `kindFilter` 属于展示/筛选本身，
  保持直接判断；新增能力请先加 `assetVisuals` 判定，避免各端口径再次分叉。

## 工具箱页 `/tools`（2026-12-17）

- **入口与路由**：`src/renderer/src/router/index.ts` 新增 `tools` 路由；`LibraryPanel.vue`
  固定项新增「工具箱」（`key: 'tools'`，`useLibraryPanel` 暴露 `inTools`，点击跳 `/tools`）；
  `TitleBar.vue` 在 `tools` 路由显示资源库选择器与「工具箱」面包屑；`useSettingsPreferences.ts`
  左栏可见性新增 `tools` 行；`App.vue` 路由播报补 `routes.tools`（四语言 i18n）。
- **页面壳**：`views/tools/index.vue` 复用 `TitleBar` + `LibraryPanel` 三栏壳子，主区含工具标题条、
  `components/ToolsNav.vue`（搜索/分类过滤/完整偏好设置入口）与 `ToolPanelHost.vue`。
- **注册表与状态**：`views/tools/toolCatalog.ts` 定义 `TOOL_CATEGORIES` 与 23 个 `TOOLS`
  （organize / capture / intelligence / system / developer 五类）；`useToolsPage.ts` 负责
  `/tools?tool=<id>` 深链接同步、搜索与分类过滤；`toolPrefs.ts` 负责收藏与最近使用的
  `localStorage` 持久化（`leaf.tools.favorites.v1` / `leaf.tools.recents.v1`），
  `components/ToolNavRow.vue` 提供收藏星标与管理面板；`LibraryCommandPalette.vue`
  通过 `TOOLS` 生成「工具：<名称>」直达命令与「打开：工具箱」入口。
- **工具面板**：
  - 复用偏好设置：`ai` / `plugins` / `clip` / `autoimport` / `screenshot` / `developer` 通过
    `SettingsView` 的 `embedded` + `embeddedTab` 内嵌渲染（不注册 ESC 返回栈）。
  - 复用旧弹窗/视图：`health` → `LibraryHealthModal embedded`；`history` →
    `OperationHistoryModal embedded`；`stats` → `views/stats/index.vue embedded`；
    `duplicates` → `DuplicateGroupsView` + `useDuplicateScan` + `DuplicateScanModal`；
    `bookmark` → `BookmarkModal`；`plugins` 额外提供 `PluginCenterModal` 打开按钮。
  - 内嵌整页视图：`tags` → `views/tags/index.vue embedded`（隐藏自带 TitleBar 与
    LibraryPanel，保留标签管理侧栏与内容区）。
  - 专属面板：`ActionsToolPanel.vue`（复用 `components/AssetActionsPanel.vue`，与
    `ActionsModal` 共用动作宏编辑/列表逻辑）、`BatchOrganizePanel.vue`（复用
    `usePhotoActions` 批量评分/收藏/标签）、`TransformToolPanel.vue`（调用 `edit.rotate/flip`
    逐张处理并汇总失败）、`SelectionActionPanel.vue`（`batch-rename` / `convert` / `export`，
    读取 `usePhotoSelection` 当前选择，未选中时禁用并提示去素材库）、`BackupToolPanel.vue`、
    `MetadataToolPanel.vue`、`MigrationToolPanel.vue`、`EagleToolPanel.vue`、
    `DeveloperScriptsPanel.vue`（数据来自 `devScripts.ts`）。
- **内嵌属性**：`SettingsView.vue` 新增 `embedded` / `embeddedTab` 并用动态组件映射 12 个页签；
  `LibraryHealthModal.vue` / `OperationHistoryModal.vue` 新增 `embedded`（Teleport 禁用、去掉
  遮罩与关闭按钮）；`views/stats/index.vue` 新增 `embedded`（隐藏返回按钮与页标题）。
- **开发者文档**：`docs/TOOLS.md` 汇总应用内 23 个工具、内嵌模式说明与 `scripts/` 全部脚本
  用法；工具页 `devScripts.ts` 与之同步维护。
- **测试**：`views/tools/__tests__/` 覆盖注册表完整性、分类、深链接解析与收藏/最近使用存储；
  `e2e/tools.spec.mjs`（已纳入 `pnpm test:e2e:core`）在真机 Electron 中覆盖侧栏入口、
  深链接面板、内嵌设置页签、插件中心弹窗、收藏/最近使用持久化与 `Ctrl+K` 直达；
  真机走查 `/tools` 各分类面板与设置页签内嵌渲染。

## UI 组件基座（Naive UI，D-034 · 2026-12-18）

- **统一组件来源**：渲染层控件全部来自 `naive-ui@2.45.x`（MIT），不再维护自研 UI 套件（原 `src/renderer/src/components/ui/` 已删除）；页面模板不直接使用原生 `button/input/select/textarea`，仅保留 `ColorPickerPanel` 取色与 `PhotoPreview` 选择本地音频两个隐藏原生 `input`（`type=color` / `type=file`）作系统能力桥接。
- **全局主题与语言**：`App.vue` 外层 `NConfigProvider` 注入 `useNaiveTheme()`；主题跟随 `html.dark`（`darkTheme` / 默认亮色），`themeOverrides.common` 仅映射 `tokens.css` 的 brand-400/500/600 字面量 hex 与全局字体栈（`--font-sans` / `--font-mono`）；`locale` / `dateLocale` 跟随 `vue-i18n`（zh-CN / zh-TW / en / ja）。`tailwind.config.js` 开启 `important: true`，保证现有 Tailwind 布局/间距类能覆盖 Naive 运行时注入的组件样式。
- **样式兼容层**：`styles/naive-ui-compat.css`（主界面 `assets/main.css` 与贴图小窗 `capture/capture.css` 共用）恢复被 Naive `n-global` 覆盖的 `body` 字体/字号基准；把 `NButton` 根节点的 `text-left` / `gap` / `flex-col` / `justify-between` 等布局语义下沉到内部 `.n-button__content`；为带旧 Tailwind 边框类的 `NInput` / `NInputNumber` 恢复 `:focus-within` 品牌焦点环。贴图小窗是独立入口，需通过 `capture/capture.css` 单独引入 tokens、兼容层与 Tailwind 工具类。
- **全局反馈与弹层**：`App.vue` 挂 `NMessageProvider` + `NaiveFeedbackBridge`（把 `useMessage()` 实例注册给 `composables/naiveFeedback.ts`），`useToast()` 保留原有调用签名与 `items` 队列并转发到 Naive message；全局确认框用 `NModal preset="card"` + `NCheckbox` + `NButton`；全局单输入弹窗为 `components/GlobalPromptModal.vue`（替换原 UPromptModal）。`components/ContextMenu.vue` 基于 `NDropdown`（`trigger="manual"` + x/y 定位）实现右键菜单，搜索框、颜色点、评分星、快捷键与子菜单通过 `render-label` 渲染。
- **状态页组件**：`EmptyState` / `ErrorState` / `LoadingSkeleton` 迁至 `src/renderer/src/components/states/`，内部按钮统一为 `NButton`。
- **表单控件映射**：输入 / 密码 / 搜索 / 多行文本 → `NInput`，数值 → `NInputNumber`，单选下拉 / 多选 → `NSelect`，日期 → `NDatePicker`（`formatted-value` + `value-format="yyyy-MM-dd"` 承接原字符串日期），开关 → `NSwitch`，复选 → `NCheckbox`，滑块 → `NSlider`，按钮 → `NButton`，徽标 → `NTag`，进度 → `NProgress`，提示 → `NTooltip`。
- **测试约定**：单测挂载 Naive `NModal` 时 stub 键为 `Modal`（组件 name 为 `Modal`），并渲染 `#header` 槽；`NSelect` / `NInputNumber` / `NCheckbox` 不渲染原生 `<select>` / `number` / `checkbox`，交互与断言改用组件实例（`findAllComponents`）或 `role="checkbox"` + `aria-checked`；保留 e2e 依赖的选择器（如 `input[data-rename-input]`、`[data-annotation-editor]`、`#quick-switcher-input`、`#share-watermark`）通过 `input-props` 落到内部 `<input>`。

## Frond 效率模块（D-035 · 2026-12-20）

- **页面与布局**：
  - `components/frond/FrondPageLayout.vue`：复用 `TitleBar` + `LibraryPanel` 的页面骨架（返回素材库按钮、标题/副标题、`actions` 插槽、内容插槽），`SnippetsPage` / `PomodoroPage` / `NotesPage` / `RemindersPage` 共用。
  - `views/frond/SnippetsPage.vue`：左侧模式（全部/未分类/收藏/回收站/文件夹）与标签筛选、中间片段列表、右侧详情与多内容块复制；新建/编辑用 `NModal`，新建标签用输入弹窗。
  - `views/frond/PomodoroPage.vue`：三模式计时（200ms tick）、任务/项目选择、今日/本周统计、设置弹窗（`NInputNumber` 数值项）。
  - `views/frond/NotesPage.vue`：文件夹侧栏 + 列表 + 标题/文件夹/置顶/正文编辑与回收站。
  - `views/frond/RemindersPage.vue`：新建提醒（标题/备注/截止/提醒时间）与列表勾选完成/删除。
  - `views/settings/SettingsFrondTab.vue`：胶囊启动器配置、旧 Frond 数据导入（试运行/正式导入/冲突策略跳过或覆盖确认/进度条/报告表/失败重试）、应用域数据库路径信息。
- **胶囊启动器**：`src/renderer/launcher.html` + `src/renderer/src/launcher/{main.ts,LauncherApp.vue}`，透明无边框窗口（760×68 折叠 / 760×480 展开），主进程 `src/main/frond/windows/LauncherWindowManager.ts` 管理多屏定位、失焦隐藏、`Alt+Space` 全局快捷键与 `frond:launcher:visibility` 广播；输入 `>` 进入模块命令模式，Enter 跳转主窗口路由（`frond:navigate` 事件，`App.vue` 订阅后 `router.push`）。
- **IPC / 数据**：`window.api.frond.{snippets,folders,tags,pomodoro,notes,reminders,prefs,launcher,app,legacyImport}`；主进程处理器位于 `src/main/frond/ipc/`，入参经 `sanitize.ts` 校验；应用域数据库连接与迁移在 `src/main/db/appDatabase.ts` + `app-migrations/`；仓库在 `src/main/frond/db/repos/`；旧库导入 `src/main/frond/services/FrondImportService.ts`；提醒通知 `FrondReminderScheduler.ts`。
- **启动器内联页**：`src/shared/frond/launcherPages.ts` 维护 25 个第一方内联页注册表（`ready` / `phase3` / `phase4` / `phase5`）；`src/renderer/src/launcher/LauncherInlinePage.vue` 统一渲染标题、阶段徽标、数据列表/空态/阶段占位；`LauncherApp.vue` 的 `>` 模块模式先经 `src/shared/frond/fuzzy.ts`（子序列 + 中文全拼/首字母）排序，选中内联页后在展开面板内打开，Esc 返回。`LauncherWindowManager` 与 `ShieldWindowManager`（`shield.html` + `ShieldApp.vue`，占位）共用透明无边框窗口模式。
- **样式**：沿用 Leaf `tokens.css` 语义类（`bg-surface-*`、`border-line-subtle`、`text-fg-*`、`text-brand-600` 等）与 Naive 组件；胶囊窗在 scoped CSS 中用 `--surface-3` / `--border-default` 与毛玻璃阴影，亮暗主题跟随 `html.dark`。
- **启动器插件运行时（Phase 5 起步）**：
  - `resources/frond-plugins/com.frond.*`：22 个内置插件（manifest `plugin.json` + `index.html` + `lib.js`），`electron-builder.yml` 通过 `extraResources` 复制到打包目录 `frond-plugins/`。
  - `src/main/frond/services/PluginRegistryService.ts`：`scan/list/get/setEnabled`（停用列表存偏好 `frond.plugins.disabled`）、`validateManifest`（id 与目录一致、main 仅允许单段 `.html`、权限白名单过滤）、`resolveAsset`（拒绝 `..`/越界/不存在）、`getPreferences/setPreference`、`kvGet/kvPut/kvRemove/kvList`；单例 `pluginRegistryService`。
  - `src/main/frond/windows/PluginWindowManager.ts`：单活动插件窗口（760×560，`sandbox:true`、`contextIsolation:true`、`nodeIntegration:false`），加载 `plugin://<id>/<main>?cmd=`，`will-navigate` 仅放行同源插件、`setWindowOpenHandler` 一律拒绝；`did-finish-load` 向插件派发 `Enter`/`Ready` 钩子。
  - `src/main/modules/protocols.ts`：`plugin://` 设为 standard/secure 特权协议，映射 `pluginRegistryService.resolveAsset` 并返回正确 MIME，HTML 附严格 CSP（禁外链脚本/连接，仅允许内联样式与 `data:/https:` 图片）。
  - `src/preload/plugin.ts`（独立 preload 入口 `out/preload/plugin.js`）：向插件页注入 `window.launcherApi`（`onEnter/onSubInputChange/onAction/onCallback`、`readText/copyText`、`renderList/popView/clearList`、`setSubInput`、`showHud/notify/alert`、`db/preferences`、`fetch` 等）与 `window.frondPluginHooks.emit`，并自带声明式列表 DOM 宿主与输入框。
  - `src/main/frond/ipc/plugins.ts`：`frond:plugins:{list,setEnabled,open,close,active}` 与 `frond:plugapi:*`；所有 `plugapi` 处理器要求调用方是插件窗口，`clipboard.read/clipboard.write/fs.open/net` 须插件 manifest 显式声明对应权限，`fetch` 仅 http(s)、15s 超时、响应上限 2MB。
  - 启动器「插件」内联页：列出已启用/已停用插件与版本、命令数，点击已启用插件打开其首个命令。
- **MCP 外部工具客户端（Phase 4 部分）**：
  - `src/main/frond/utils/netGuard.ts`：`classifyIpRisk`（loopback/lan/blocked/public，纯函数）；`aiEndpointGuard.ts`：AI/MCP 端点 SSRF 守卫（禁元数据/链路本地/保留段与 URL 内嵌凭据，回环与局域网放行）。
  - `src/shared/frond/wire/mcp.ts` + `src/shared/frond/mcp.ts`：MCP 配置/工具/策略/视图与命令表共享类型。
  - `src/main/frond/services/mcp/{client,httpClient,protocol,mcpConfirm,store,types}.ts`：从 Frond 迁入的 stdio/HTTP MCP 客户端（换行分帧、工具名清洗、超时、内容上限）、配置清洗（`mcp.servers` 存应用域偏好，凭据只落本机不回显）、配置哈希差分确认（默认取消，`FROND_E2E`/`LEAF_E2E` 可旁路）、工具清单缓存（`mcp.toolCache`）与 `runMcpTool` 活会话校验。IPC：`mcp:overview/setServers/connect/stop/callTool/toolCommands/runTool`，注册于 `registerFrondIpcHandlers`，应用退出时 `stopAllMcpServers()` 清理子进程。单测 45 条（真实 stdio 夹具进程、HTTP、确认逻辑）。
  - 设置 › MCP 工具：`views/settings/SettingsMcpTab.vue`（新增/删除服务器、stdio/http 切换、参数与环境变量/请求头多行输入、保存、连接/断开、工具标签与错误展示）；`useSettingsNav` 新增 `mcp` 项，`SettingsView` 注册组件。
  - 启动器「MCP 工具调用」内联页（`LauncherInlinePage.vue`）：列出 `mcp.toolCommands()` 缓存工具，输入 `name=value&...` 后点击执行 `mcp.runTool` 并回显文本结果。

- **片段导入导出（Phase 3 起步）**：
  - `src/main/frond/services/SnippetTransferService.ts`：纯逻辑 —— `buildExportPayload`（`{app:'frond',kind:'snippets',version:1,exportedAt,snippets[]}`，与 `Snippet` 字段对齐）、`parseImportPayload`（文件级错误/条目级丢弃分离）、`partitionForImport`（按全库 id 含回收站去重）。
  - `src/main/frond/services/EspansoImportService.ts`：`parseEspansoYaml`（`matches[].trigger/replace/vars`；`date` 型按 strftime→dayjs 常用 token 映射为 `{date:格式}`，未知 token 保留并告警；`clipboard` → `{clipboard}`；其余变量降级为手动输入参数并告警）与 `espansoItemsToSnippets`。
  - IPC `frond:snippets:exportAll`（保存对话框写入 JSON）、`importFile`（20MB 上限、全库 id 去重、`snippetRepository.importMany`、广播变更）、`importEspanso`（20MB 上限、触发词去重、广播变更）；preload `api.frond.snippets` 同步。代码片段页右上角提供「导入 JSON / 导入 Espanso / 导出 JSON」按钮与结果提示。单测 17 条。

- **启动器最近片段面板**：`LauncherApp.vue` 空查询按 `↓` 展开最近 5 条片段（收藏带「收藏」徽标），点击/Enter 复制（含富文本 `text/html` 双格式），Esc 先收起面板再隐藏；`loadRecent` 由 `snippets.onChanged` 与可见性事件刷新。

- **浮动笔记窗（Phase 3 起步）**：
  - `src/main/frond/windows/FloatingNoteWindowManager.ts`：按笔记 id 管理多个独立 BrowserWindow（380×460，无边框可缩放、`alwaysOnTop('floating')`，复用主 preload、`sandbox/contextIsolation`、`setWindowOpenHandler` 拒绝新窗、`will-navigate` 仅允许 `note.html`）；`openFloatingNote` 已存在则聚焦、`closeFloatingNote`/`closeAllFloatingNotes`（应用退出清理）。
  - IPC `frond:notes:openFloating`（校验笔记存在）与 `frond:notes:closeFloating`；preload `api.frond.notes.openFloating/closeFloating`。
  - 渲染入口 `src/renderer/note.html`（electron.vite renderer input 增加 `note`）+ `src/renderer/src/note/{main.ts,FloatingNoteApp.vue}`：读取 `?noteId=`，标题/正文编辑 500ms 防抖调用 `notes.update`，底部显示保存中/已保存/上次保存时间；自定义拖动标题栏（`-webkit-app-region: drag`），`Esc` 或 × 关闭。主窗口笔记页右上角新增「浮动窗」按钮（编辑中先保存再弹出）。

- **启动器系统内联页（Phase 3 起步）**：
  - `src/shared/frond/emojiData.ts`：203 个常用 Emoji（含中英文关键词），`LauncherInlinePage.vue` 以 8 列网格展示，`computed` 实时过滤，点击经 `navigator.clipboard.writeText` 复制。
  - 「日程」内联页：读取未完成提醒，取 `remindAt ?? dueAt` 升序展示前 12 条，标注“已过期 / 今天 / 即将”及“提醒 / 截止”，点击调用 `reminders.complete` 并刷新。
  - 「快捷链接」内联页：内置 百度/必应/Google/Bilibili/GitHub/维基百科 6 个 `{q}` 搜索模板，并合并偏好键 `frond.quicklinks`（JSON 数组 `{name, template}`，仅接受 http/https）；关键词经 `encodeURIComponent` 替换后在系统浏览器打开。主进程新增 IPC `frond:launcher:openExternal`（仅放行 http/https，长度 ≤4096）。
  - `LauncherWindowManager.findMainAppWindow()`：排除 launcher / shield / note / `plugin://` 窗口后定位主窗口；`focusMainWindow` 与 `frond:launcher:openRoute` 均改用该函数，修复存在浮动笔记或插件窗时路由被发往错误窗口的问题。

- **旧 Frond 数据导入增强（Phase 6 起步）**：
  - `findFrondLegacyCandidates()` 候选目录增加 `frond-desktop`、`Frond-Desktop`、`frond-desktop-app`（对齐 Frond `package.json` name `frond-desktop` / productName `Frond`）。
  - `ClipboardHistoryStore.importEntries(items)`：按文本去重，保留 `createdAt` 与 `pinned`，统一使用当前密钥加密后按置顶/时间排序落盘。
  - `FrondImportService.run`：导入数据库后读取 `dirname(sourcePath)/clipboard-history/index.json`，使用源目录 `.frond-key`（AES-256-GCM，iv12+tag16）解密 `kind=text|link` 条目；无旧密钥时回退当前 `decryptText`；解密失败/格式异常写入报告 `warnings`，成功条数写入 `clipboardEntries`；试运行仅统计不写入；重复运行因去重返回 0。忽略图片/文件条目与缺失文件。
  - `SettingsFrondTab` 导入结果提示补充剪贴板块数与警告。单测覆盖旧密钥解密、置顶/时间保留、幂等重跑。

- **剪贴板历史自动捕获**：
  - `ClipboardWatcherService` 新增 `ClipboardHistorySink`（`enabled()` / `record(text)`）与 `setHistorySink()`、`refresh()`；轮询条件改为 `clipboard:watch` 或历史记录任一开启；`tick()` 在前台应用排除检查之后、素材导入之前记录文本（`snap.text` 非空且历史开启时调用 sink），素材路径/图片导入仍要求 `isEnabled()`；关闭素材监听仅在历史也关闭时停表。
  - `src/main/ipc/clipboardWatch.ts` 在 `init()` 前注入 sink：`enabled` 读应用域偏好 `frond.clipboardHistory.enabled`（默认开启，`'0'` 关闭），`record` 调用 `clipboardHistoryService.addText`。
  - IPC `frond:clipboard:getCaptureEnabled` / `setCaptureEnabled`（写入偏好并调用 `clipboardWatcherService.refresh()`）；preload `api.frond.clipboard` 同步；设置 › 效率模块新增「剪贴板历史自动记录」开关。
  - 真机探针：复制文本后 1.8s 内历史出现；关闭开关后新复制不进入；重新开启后恢复捕获且不补录关闭期间内容。

- **截图索引接入**：
  - `src/main/frond/services/ShotIndexService.ts`：`sync()` 扫描当前资源库 `screenshots/` 与系统图片目录 `Leaf Screenshots`（仅 png/jpg/jpeg/webp，单目录最多 5000 项），批量 upsert 到 `frond_shot_index`；`indexFile(path,size)` 供截图保存后即时登记；`search/latest/stats/open/reveal`；`open/reveal` 要求路径已在索引中。
  - `ScreenshotService` 在 es 截图落盘（`applyEsCapture`）与贴图保存（`applySave` 写文件分支）后调用 `shotIndexService.indexFile`。
  - IPC `frond:shots:{sync,search,latest,stats,open,reveal}`；preload `api.frond.shots`；类型 `src/shared/frond/wire/shots.ts`。
  - 启动器「截图索引」内联页（`LauncherInlinePage.vue`）：进入时先 `sync()` 再按文件名搜索最近 20 张，显示待 OCR 数与扫描目录，点击已索引项用系统默认程序打开。

- **词典与搜索历史**：
  - `src/main/frond/services/DictionaryService.ts`：`queryDictionary(word)` 请求 `dictionaryapi.dev`（8 秒超时、512KB 响应上限、只保留 word/phonetic/meanings 前 3 条）；`openInDictionary(word)` macOS 走 `dict://`，其它平台打开 Merriam-Webster 页面；单词长度上限 64。
  - IPC `frond:dictionary:{query,open}`、`frond:searchHistory:{get,add,clear}`（`src/main/frond/ipc/dictionary.ts`）；搜索历史存应用域偏好 `frond.searchHistory`，最多 20 条、忽略大小写去重并提前；preload `api.frond.dictionary` / `api.frond.searchHistory`。
  - 启动器「词典」内联页（`LauncherInlinePage.vue`）：回车查询，最多显示 12 条释义（点击复制），末尾提供「在词典中打开」。
  - `LibraryCommandPalette.vue`：打开面板时读取搜索历史；空输入置顶最近 5 条（点击即执行素材搜索）；非空输入首项/次项提供「搜索素材：“原文”」兜底（自然语言搜索指令存在时不重复）；执行搜索写入历史并广播 `leaf:search-text`。

- **AI 统一服务与截图 OCR 回填**：
  - `src/main/frond/services/AIService.ts`：`getAiServiceStatus()` 读取 Leaf `getTextProviderConfig()`（provider/label/kind/model/keyConfigured/keyHint）；`askAi(prompt, system?)` 校验 8000 字上限与 Key 配置后调用 Leaf `deepseekClient.chat`（含用量记账与回退策略），返回 `{ok,text?,error?,provider,model}`。
  - `src/main/frond/services/OcrService.ts`：`backfillShotOcr(limit=5)` 取 `frond_shot_index` pending 行，读取图片调用 Leaf `ocrService.recognizeImageBuffer`，成功写 `ocr_text`（≤20000 字）并标 done，空结果/异常标 failed；并发闸防止重复进入。
  - IPC `frond:ai:{status,ask}`、`frond:shots:ocrPending`（`src/main/frond/ipc/ai.ts`）；preload `api.frond.ai` 与 `api.frond.shots.ocrPending`；共享类型 `src/shared/frond/wire/ai.ts`。
  - 启动器「AI 对话」内联页：未配置时提示去 设置 › AI；输入问题回车发送，回答展示在信息区并可复制；「截图索引」内联页在有待 OCR 条目时置顶「回填 OCR」动作并展示成功/失败/剩余数量。

- **插件中心双 Tab 与启动器插件根搜索**：
  - `PluginCenterModal.vue`：新增 `centerTab`（`leaf` / `launcher`，每次打开重置为 `leaf`，保持既有素材插件流程与 e2e 稳定）；左栏增加 `.pc-scope-tabs` 切换，启动器 Tab 展示 `api.frond.plugins.list(force)` 结果，支持全部/已启用/已停用筛选、搜索、启停、打开、详情页（开发者/版本/分类/权限/入口 + 命令清单逐命令打开）、刷新清单与打开插件目录。
  - `pluginCenterModel.ts`：新增 `LauncherPluginFilter`、`LAUNCHER_PERMISSION_LABELS`、`describeLauncherPermissions()`、`filterLauncherPlugins()`（启用优先 + 中文名称序）；新增 `__tests__/pluginCenterModel.test.ts`。
  - IPC/preload：`frond:plugins:list` 接受 `force` 参数触发重新扫描；新增 `frond:plugins:openDir`（`shell.openPath(resolveRoot())`）；`setEnabled` 停用当前活动插件时调用 `closeActivePlugin()`；preload `api.frond.plugins.list(force?)` / `openDir()` 同步。
  - `src/shared/frond/pluginCommands.ts`：`buildPluginCommandEntries()` 把已启用插件清单 `commands` 摊平为搜索条目（无命令插件退化为单条）；`LauncherApp.vue` 普通搜索（片段之后最多 6 条）与 `>` 模式（模块/页面之后最多 8 条）合并 `fuzzyRank` 模糊匹配，回车打开对应插件与命令并隐藏启动器；停用插件即从搜索消失。新增 `__tests__/pluginCommands.test.ts`。

- **启动器命令别名与 frecency 排序**：
  - `src/shared/frond/launcherCommands.ts`：抽出启动器模块命令定义 `LAUNCHER_MODULE_COMMANDS` 与稳定 key 生成（`cmd:<id>` / `page:<id>`），供启动器与设置页共用。
  - `src/main/frond/services/AliasService.ts`：别名存应用域 `app_pref_preferences` 的 `aliases` 键（沿用旧 Frond 键名，旧库导入直接生效）；别名统一 trim + 小写，单命令上限 8 个、单别名上限 40 字符，重复/非法返回 false；IPC `frond:aliases:{getAll,set,remove}`。
  - `src/main/frond/ipc/launcher.ts`：新增 `frond:usage:{stats,record,recent}`，复用 `UsageRepository`（`frond_usage_records` / `frond_usage_favorites`，4000 行护栏 + 64 次写入修剪）；命令 key 长度上限 300，recent limit 夹在 1–50。
  - `src/shared/frond/launcherRanking.ts`：`rankLauncherItems()` 支持别名精确命中（500 分）> 别名模糊（+8）> 主文本模糊，再叠加 `computeUsageBoosts()`（新近 rank0 +40、每名 -4、最低 0；频次 `log2(count)*6` 上限 30，口径对齐 Frond `useUsageBoost`）；新增 `__tests__/launcherRanking.test.ts` 与 `AliasService.test.ts`。
  - `LauncherApp.vue`：挂载与每次显隐时读取别名表与使用统计；普通搜索返回片段 + 最多 4 条模块/内联页 + 最多 6 条插件命令，`>` 模式返回全部模块/内联页 + 插件命令；执行任意非最近片段行后异步记录使用并刷新加权；占位文案更新为「搜索片段、命令与插件… 输入 > 筛选命令」。
  - `SettingsFrondTab.vue`：新增「命令别名」区块（选择模块/启动器页 → 输入别名 → 添加；已设别名以可关闭标签展示），挂载时读取别名表。
  - 真机探针 `scripts/_probes/frond-alias-probe.mjs`：设置别名 `dn` 后设置页可见；启动器输入 `dn` 首条命中「代码片段（模块）」，回车跳转 `#/snippets` 且 `frond_usage_records` 记录 `cmd:snippets` 一次；截图 `settings-alias.png` / `launcher-alias-search.png`。

- **截图索引查询语法与复制最近截图**：
  - `src/main/frond/services/shotQuery.ts`：`parseShotQuery()` 纯函数解析 `name:` / `text:` / `date:today|yesterday|last week`（支持引号多词值，未知 date 值回退自由文本）；`ShotIndexService.search()` 改用其输出作为 `ShotIndexRepository.search` 过滤条件；新增 `__tests__/shotQuery.test.ts`。
  - `ShotIndexService.copyLatest()`：取 `frond_shot_index` 最新一行，校验仍在索引中，`nativeImage.createFromPath` 读取并转 PNG，通过 Electron 44 `clipboard.write([new ClipboardItem({'image/png': ...})])` 写入系统剪贴板，返回 `{ok, fileName?, error?}`；IPC `frond:shots:copyLatest`，preload `api.frond.shots.copyLatest()`；类型 `ShotCopyResult`（`src/shared/frond/wire/shots.ts`）。
  - 启动器模块命令新增「复制最近截图」（`cmd:copy-latest-shot`，`LauncherModuleCommand.action = 'copyLatestShot'`），执行后提示并收起；`LibraryCommandPalette.vue` 新增「复制：最近截图」；`LauncherInlinePage.vue` 截图索引页置顶「复制最近截图到剪贴板」动作，搜索占位提示更新为 `name:/text:/date:` 语法。
  - 真机探针 `scripts/_probes/frond-shot-probe.mjs`：临时资源库写入 1×1 PNG → `sync` 索引 1 张；`name:shot` / `date:today` 命中、`text:发票` 不命中；`copyLatest` 返回 `{ok:true,fileName}` 且 Electron 剪贴板读到 1 个条目；启动器搜索「复制最近截图」命中该模块。

- **MCP 工具策略（allow / ask / disable）**：
  - `src/main/frond/services/mcp/policy.ts`：`resolveMcpToolPolicy(cfg, toolName, annotations?)` 按「显式 tools[tool] > toolPolicy.default > annotations（只读且非破坏性 allow，其余 ask）」解析；`destructiveHint=true` 强制降级为 `ask`（显式 disable 仍禁用）；新增 `mcpPolicy.test.ts`。
  - `store.ts`：缓存工具时保留 `annotations`（`cacheTools`/`cacheTool` 双向清洗）；`mcpToolCommands()` 过滤 `disable` 工具并在 `McpToolCommand.policy` 标注 `ask/allow`；`runMcpTool()` 在拿到活会话工具后再次解析策略：`disable` 返回失败、`ask` 弹系统模态确认（`BrowserWindow` 父窗，展示服务器·工具与参数 JSON，取消返回「已取消执行」）、`allow` 直接执行。
  - `SettingsMcpTab.vue`：草稿服务器新增 `policyText` 字段（编辑/回显 `toolPolicy` JSON），保存前校验必须为 JSON 对象，非法时报错阻止保存；说明文案注明默认需确认与破坏性不可绕过。
  - `LauncherInlinePage.vue`：MCP 工具行副标题在 `policy === 'ask'` 时追加「需确认」。

- **启动器动作/详情面板与快捷链接管理**：
  - `LauncherActionPanel.vue`：选中结果后 `Tab` 打开，展示主操作（复制片段/打开插件/打开内联页/执行命令）与「查看详情」「复制标题」「复制标识」；`↑↓` 选择、`Enter` 执行、`Esc` 或继续输入返回搜索。
  - `LauncherDetailPanel.vue`：`Shift+Enter` 或动作面板「查看详情」进入，展示徽标/标题/副标与元数据列表；`Enter` 直接执行、`Esc` 返回结果列表。`LauncherApp.vue` 为命令/内联页/插件/片段/历史行补充 `meta`，片段通过 `snippets.get` 异步加载语言、内容块数、收藏与内容预览。
  - 搜索历史：空输入按 `↓` 打开最近面板时合并展示最近搜索（最多 5 条，点击回填搜索词）；执行带查询词的结果或兜底跳转时写入 `frond.searchHistory`；即使没有最近片段、只有历史也可展开面板。
  - `src/shared/frond/quicklinks.ts`：`parseQuickLinks()` 解析并清洗 `frond.quicklinks`，`addQuickLink()` 校验空名称/非 http(s)/同名或重复模板并返回新数组；`__tests__/quicklinks.test.ts` 覆盖 5 个用例。设置 › 效率模块「快捷链接」区块可添加/删除自定义链接，`LauncherInlinePage.vue` 快捷链接页复用同一解析并显示自定义数量。
  - 真机探针 `scripts/_probes/frond-launcher-actions-probe.mjs`：设置页添加/删除自定义链接后偏好同步；启动器搜索「快捷链接」进入内联页显示「自定义 1 个」，关闭后 `↓` 展开最近面板可见「历史 快捷链接」；搜索「复制最近截图」后 `Tab` 打开动作面板、`↓ Enter` 进入详情面板、`Esc` 返回、`Tab` 两次 `↓` 执行「复制标题」显示提示；截图 `settings-quicklinks.png` / `launcher-quicklink-custom.png` / `launcher-history.png` / `launcher-action-panel.png` / `launcher-detail-panel.png`。

- **MCP 工具进启动器根搜索（参数填写 + 审批提示）**：
  - `src/shared/frond/mcpCommands.ts`：`mcpCommandKey()`、`mcpToolSearchText()`（工具名拆 snake/kebab 词 + 服务器 + 描述）、`mcpToolSubtitle()`（参数数与「需确认」提示）、`mcpToolArgSummary()`、`missingRequiredMcpArgs()`、`cleanMcpArgValues()`；新增 `__tests__/mcpCommands.test.ts`（4 用例）。
  - `LauncherApp.vue`：挂载与每次显隐读取 `mcp.toolCommands()`；`rankMcpRows()` 复用 `rankLauncherItems`（别名 + 使用加权），普通搜索（基础结果后最多 4 条）与 `>` 模式（最多 6 条）合并 MCP 工具；ASCII 工具名前缀命中时通过 `mergeMcpRows()` 置顶，避免被中文拼音模糊命中淹没；详情元数据包含服务器、工具名、参数摘要、不支持参数数量、审批策略与说明。
  - `LauncherMcpToolPanel.vue`：`openMcpTool()` 渲染参数面板（string/number/integer/boolean 输入，标注必填/可选与描述，`droppedArgs` 如实提示，`policy === 'ask'` 展示琥珀色审批提示与「确认并执行」按钮、allow 展示绿色「按当前策略直接执行」）；无参数工具打开即调用 `submitMcpTool()`；提交走 `api.frond.mcp.runTool(serverId, tool, cleanMcpArgValues(...))`，结果区展示成功/失败状态、文本（`pre` 可滚动）与「复制结果」；`Esc`/返回回到根搜索。
  - 真机探针 `scripts/_probes/frond-mcp-root-probe.mjs`（`FROND_E2E=1` 旁路配置确认弹窗，启动临时 mock stdio MCP 服务器）：连接后 `toolCommands()` 返回 `echo_text(allow, 2 args)` 与 `delete_item(ask, 1 arg)`；搜索 `delete` 行副标含「需确认」，回车面板显示「执行前需系统确认」与「确认并执行」；搜索 `echo` 时 `echo_text` 置顶，空提交提示「请填写必填参数：text」，填写 `text=你好 MCP`、`times=2` 执行返回 `echo_text:{"text":"你好 MCP","times":2}`；`Shift+Enter` 详情面板展示 MCP 工具元数据；截图 `launcher-mcp-approval.png` / `launcher-mcp-form.png` / `launcher-mcp-result.png` / `launcher-mcp-detail.png`。

- **番茄钟迷你悬浮窗 / 托盘状态 / 专注护盾完整策略**：
  - `src/shared/frond/pomodoroRuntime.ts`：`PomodoroRuntimeSnapshot`（mode/status/timeLeftMs/totalMs/taskTitle/projectName/todayCompleted/strictMode/updatedAt）、`PomodoroRuntimeCommand`（toggle/skip/reset）、`mergeRuntimePatch()` 白名单夹紧、`formatPomodoroClock()`、`describeTraySnapshot()`（托盘 tooltip / 状态两行 / menuKey）；`__tests__/pomodoroRuntime.test.ts` 4 用例。
  - `src/shared/frond/focusShield.ts`：`normalizeShieldMode()`、`enforcementFor()`（仅 app 命中且 hide/quit 才真拦截，网站命中恒提醒）、`sanitizeShieldList()` / `parseShieldListText()`（去空、大小写不敏感去重、上限 50）、`mergeShieldConfig()`、`extractDomain()`、`matchesBlocklist()`、`matchesWebsiteBlocklist()`；`__tests__/focusShield.test.ts` 7 用例。
  - `src/main/frond/services/PomodoroRuntimeService.ts`：启动时从应用域偏好 `pomodoro_timer_state_global` + 番茄钟设置恢复（仅 idle/paused），`syncFromRenderer()` 接收渲染层同步并在 running 时按 `deadlineAt` 每秒独立递减（主窗口隐藏被节流也不停）；`onChange()` 供托盘/护盾订阅，同时把快照推给迷你窗；到 0 先落 00:00 空闲态，由渲染层完成记录/切阶段后再次同步。
  - `src/main/frond/windows/MiniTimerWindowManager.ts` + `src/renderer/mini-timer.html` + `src/renderer/src/miniTimer/MiniTimerApp.vue`：256×150 无边框透明置顶、跳过任务栏、可拖动（`-webkit-app-region: drag`，按钮 no-drag），默认停靠主屏工作区右下角 16px；`electron.vite.config.ts` 增加 `mini-timer` 渲染入口。展示圆环进度（剩余比例）、倒计时、模式/暂停标记、项目/任务与暂停-继续、跳过、关闭按钮；点击空白处调用 `pomodoro.focusMain()` 回到番茄钟页；`onMiniUpdate` 订阅主进程快照。
  - `src/main/frond/services/FocusShieldService.ts` + `src/main/frond/windows/ShieldWindowManager.ts` + `ShieldApp.vue`：配置存应用域偏好 `frond.focusShield.config`（白名单合并校验）；`init()` 订阅运行态快照，仅 `mode==='work' && status==='running'` 时激活；2 秒轮询前台应用（Windows PowerShell 缓存 DLL 调 `GetForegroundWindow`，macOS `osascript`+浏览器 URL 检测），命中应用/网站弹全屏置顶遮罩并展示命中详情，遮罩聚焦时保持不闪烁；切到未屏蔽应用自动收起；「放行 60 秒（Esc）」写入 `tempAllowUntil` 并在 macOS 恢复被隐藏应用；macOS hide（System Events 隐藏）与 quit（优雅退出）真拦截按档位执行，退出前恢复隐藏应用；`frond:shield:{getConfig,setConfig,currentInfo,temporaryAllow}` IPC 与 `onInfo` 事件。
  - `src/main/modules/tray.ts`：托盘菜单顶部固定展示 `describeTraySnapshot()` 状态两行与开始/暂停/继续、跳过、重置、打开番茄钟、显示迷你悬浮窗、开启专注护盾等项；运行态变化时更新 tooltip 并按 menuKey 重建菜单；`findMainAppWindow()` 排除 `mini-timer.html`，避免辅助窗被当成主窗。
  - `src/main/frond/ipc/pomodoro.ts`：新增 `frond:pomodoro:{runtimeSnapshot,syncRuntime,runtimeReady,runtimeUnready,runtimeCommand,focusMain,miniShow,miniHide,miniToggle,miniIsVisible}`；`runtimeReady` 返回排队命令，番茄钟页未挂载时托盘/迷你窗命令自动跳转 `/pomodoro` 并在挂载后消费；preload `api.frond.pomodoro` 增补对应方法与 `onMiniUpdate` / `onCommand`。`PomodoroPage.vue` 在开始/暂停/重置/跳过/切模式/切任务项目/完成/挂载/卸载时同步快照，挂载时消费排队命令，卸载时将运行中状态落为 paused；标题栏新增「迷你悬浮窗」按钮，设置弹窗新增专注护盾区块（开关、拦截方式、应用/网站清单，平台能力差异提示）。
  - 真机探针 `scripts/_probes/frond-pomodoro-shield-probe.mjs`：验证运行态主进程独立倒计时、迷你窗文本与秒级刷新、迷你窗暂停/继续/跳过/隐藏、运行态命令通道、页面未挂载时命令排队跳转、设置页保存护盾配置、前台 electron 命中弹出遮罩并显示应用名与命中片段、放行 60 秒后遮罩消失且放行期内不重现；截图 `pomodoro-initial.png` / `pomodoro-mini.png` / `pomodoro-paused.png` / `pomodoro-settings-shield.png` / `pomodoro-shield-hit.png`。

- **日历服务（本地 + macOS EventKit）与日程页**：
  - `src/shared/frond/calendar.ts`：`CalendarEvent` / `CalendarEventInput` / `CalendarStatus` / `CalendarRangeResult` 等共享类型；`extractMeetingLink()`（URL > 位置 > 备注，识别 zoom/teams/meet/webex/facetime/whereby/jitsi/skype，其余 http(s) 回退 generic）、`autoJoinDue()` / `autoJoinKey()`（开始后 60s 窗口且每会议仅入一次）、`normalizeCalendarInput()`（标题必填、时间顺序、366 天上限与字段截断）、`buildMonthGrid()`（周一起始 42 格）与 `monthRangeMs()`；`__tests__/calendar.test.ts` 5 用例。
  - 存储：`src/main/db/app-migrations/002_frond_calendar.ts` 新建 `frond_calendar_events`（start_ms/end_ms 索引，按区间重叠查询）；`CalendarEventRepository` 提供 listRange/listFuture/get/create/update/delete/count。
  - `src/main/frond/services/CalendarService.ts`：双 Provider 合并查询（本地事件始终可用 + macOS 经 JXA/EventKit 查询 `MAX_SYSTEM_EVENTS=120`、30s 缓存；`mapAuthStatus` 严格 authorized=3，`normalizeRawEvents` 解开双层 JSON）；`getRange/getSchedule(days<=60)/getNextEvent`；`createEvent/updateEvent/deleteEvent` 对 `sys:` 前缀走 EventKit 写入脚本（span 0），本地 id 走仓库；`init()` 启动 15s 自动入会 watcher（偏好 `frond.calendar.autoJoin`，joinedKeys 上限 50，打开前校验 http(s) 由 shell.openExternal 处理）；`frond:calendar:{status,requestAccess,next,schedule,range,createEvent,updateEvent,deleteEvent,setAutoJoin}` IPC 与 preload `api.frond.calendar`，写操作后广播 `frond:calendar:changed`；`main/index.ts` 启动/退出时 init/dispose。
  - `src/renderer/src/views/frond/CalendarPage.vue`（路由 `/calendar`，TitleBar 效率模块菜单、命令面板 `打开：日历`、启动器页面注册表 `calendar`/`schedule` 与模块命令 `calendar` 均可进入）：月视图（上/下月、今天、42 格、事件芯片 2 条折叠 +N 弹窗、点击空白快速新建）、新建/编辑弹窗（全天、地点、备注、会议链接、本地/系统 Provider 选择）、详情弹窗（会议标签与加入按钮、编辑、删除确认）、近期 7 天列表、自动入会开关、系统日历状态与授权按钮；`LauncherInlinePage.vue` 的 `schedule` 内联页合并日历事件（会议可点击打开）与提醒并按时间排序。
  - 真机探针 `scripts/_probes/frond-calendar-probe.mjs`：验证新建含 Zoom 链接日程后 `schedule/next` 返回本地事件并识别 zoom、详情弹窗含加入会议、编辑标题持久化、自动入会开关往返、启动器「日程」内联页合并显示事件；截图 `calendar-empty.png` / `calendar-created.png` / `calendar-detail.png` / `launcher-calendar.png`。

- **自动化 / 脚本命令（cron 定时任务 + 本地脚本命令）**：
  - `src/shared/frond/cron.ts`：标准 5 字段 cron 解析/匹配（`parseCron` / `cronMatches` / `firesPerDay` / `cronError`）；`src/shared/frond/automation.ts`：动作类型（`ai` / `aiDigest` / `copyText` / `openUrl` / `app` / `system` / `plugin`）、简报来源与模板类型、任务视图、每插件限 3 条与每日最多触发 96 次；`src/shared/frond/automationRules.ts`：`sanitizeAction` / `sanitizeTasks` / `mergeRunHistory`（仅 cron 与 action 未变时保留上次运行记录）/ `planPluginTask` / `tick`（同分钟去重、`tickInFlight` 重入保护且保存前合并最新任务）；`src/shared/frond/scriptCommands.ts`：`scriptCommandKey` 与 `scriptCommandSearchText`；`__tests__/automation.test.ts` 7 用例。
  - `src/main/frond/services/automation/digest.ts`：本地简报上下文采集与 Markdown 渲染（今日简报/复盘/周报/自定义模板），可选用 `AIService.askAi` 生成；`src/main/frond/services/AutomationService.ts`：偏好 key `frond.automations.tasks` / `frond.automations.lastDigest`，`list/save/runNow/setEnabled/lastDigest` 与 30s 心跳引擎（`startAutomationEngine/stopAutomationEngine`，`timer.unref()`）；`executeDigest` 汇总日历（本地 + 系统）、提醒、番茄钟统计与近期笔记；`executeAction` 执行 copyText（截 2 万字符）、openUrl（仅 http(s)）、app（`shell.openPath`）、system（调用 `runScriptCommand`）与 plugin（由完整插件运行时以无界面方式执行 `mode: 'action'` 命令）。
  - `src/main/frond/services/ScriptCommandsService.ts`：目录 `app.getPath('userData')/scripts`，首次 `openScriptsDir` 创建并放置平台示例脚本（Windows `example.ps1`，其余 `example.sh` 0755）；`listScriptCommands` 平铺扫描 `.sh/.ps1`（跳过隐藏文件与 >64KB），`extractScriptDescription` 取首个注释行；`resolveScriptPath` 做 basename + 目录包含 + 扩展名 + 存在性校验；`runScriptCommand` Windows 走 PowerShell `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File`，Unix 有执行位直跑、否则/ENOEXEC 回落 `sh`，30s 超时、stdout+stderr 合并截断 8KB；`services/__tests__/ScriptCommandsService.test.ts` 6 用例（平台分支）。
  - IPC：`src/main/frond/ipc/automation.ts` 注册 `frond:automation:{list,save,runNow,lastDigest,setEnabled}` 与 `frond:scripts:{list,run,openDir}`（list 不暴露 path，run 失败发系统通知），`ipc/index.ts`、`main/index.ts`（启动引擎、退出停止）接入；preload `api.frond.automation` / `api.frond.scripts` 与 `api/frond.d.ts` 同步。
  - UI：`SettingsAutomationsPanel.vue` 插入 `SettingsFrondTab.vue`——预置简报按钮、最近简报来源计数（可点击跳转 `/calendar` `/reminders` `/pomodoro` `/notes`）、任务行（cron/非法标注/启停/立刻跑一次/上次结果）、JSON 编辑与拒绝项提示；脚本命令列表支持刷新、打开目录、运行并回显输出。`LauncherApp.vue` 在挂载与每次显隐加载脚本清单，普通搜索和 `>` 模式合并 `rankScriptRows`（复用别名/frecency 加权），回车运行并收起启动器。
  - 真机探针 `scripts/_probes/frond-automation-probe.mjs`：设置页添加「每日 9:00 今日简报」→ 立刻跑一次 `lastOk=true` 并生成最近简报（通知输出）→ JSON 追加非法 cron 被拒绝且合法任务保留 → 自定义 `probe-hello.ps1` 列表展示描述、设置页运行输出 `leaf-probe-script-ok` → 启动器搜索 `probe-hello` 命中「脚本」并回车显示已运行提示；截图 `settings-automation.png` / `settings-script-run.png` / `launcher-script.png`。

- **完整插件运行时（安装根 / 市场 / 开发插件 / React 视图 / 搜索与后台命令）**：
  - `src/shared/frond/pluginProtocol.ts`：迁移声明式列表/表单/搜索条目/偏好/上下文动作/权限/SemVer 清洗与解析，`__tests__/pluginProtocol.test.ts` 5 用例；`wire/plugins.ts` 扩展 manifest（icon/api/searchable/preferences/contextActions/devServer）、安装元数据与市场/开发/审计类型，`FrondPluginContext` 对齐原协议 `{ pluginId, name, cmd, args }`。
  - `PluginRegistryService`：安装根 `userData/launcher-plugins`，`.installed.json` 记录 origin/版本/播种状态与 `audit.jsonl`；首次启动播种 22 个内置插件，内置更新覆盖保留启停/偏好/KV，用户卸载的内置不复活；`importFromDir`、原子替换、安全过滤源目录、开发目录原地覆盖（`http://127.0.0.1|localhost` 去尾斜杠）、`resolveAsset` realpath 防符号链接逃逸、偏好按声明校验（`getPreferences` 只返回声明项）、`searchable` 门控搜索条目（最多 300）、上下文动作仅 enabled 且含 `ai.run`。
  - `PluginMarketService` + `PluginDevService`：内置市场由内置插件清单生成，可选 HTTPS 远程索引（DNS 公网校验/10s/1MB/最多 200 条/6h 缓存）；安装/更新走 `assertPublicPluginUrl` + 20MB + SHA-256 校验 + 临时解包；`checkForUpdates` 对新增权限标记 blocked，自动检查仅通知不越权；30s 首查 + 24h 周期（偏好 `frond.plugins.autoUpdate`）。开发插件 `register/unregister/list/reload`，`fs.watch` 300ms 防抖重载并广播。
  - `PluginWindowManager`：插件窗口与无界面 `runHeadlessPluginCommand`（`mode: 'action'`，15s 超时按已加载返回，插件 `close()` 即完成）；白名单导航（`plugin://<id>/` 与 devServer 前缀）；`frond:plugins:{open,close,active,importFolder,importZip,uninstall,market:*,dev:*,contextActions:list,searchItems:list}` IPC 与 preload/`frond.d.ts` 同步；受控 `fetch` 公网校验 + 2MB 上限 + `{ok,status,contentType,body,text,data}`、`openPath` 绝对路径 + 扩展名拒绝表、`openUrl` http(s)/mailto、`schedule.list/add/remove` 接入自动化（插件 owner 最多 3 条且仅 action 命令）。
  - UI：`PluginCenterModal.vue` 启动器 Tab 增加打开插件目录/导入目录/导入 zip/检查更新/登记开发目录/刷新清单，详情页支持更新、重载开发插件、卸载；`LauncherApp.vue` 合并插件提交的可搜索条目并按别名/frecency 排序，复制/打开/回调动作可直接执行；`preload/plugin.ts` 渲染声明式列表/表单/详情/动作，`pluginProtocol` 经相对路径内联到 preload。
  - 资源补丁：内置 `com.frond.passwordgen` 适配偏好 `{ok,value}` 返回。真机探针 `scripts/_probes/frond-plugin-runtime-probe.mjs`：验证 22 内置播种、`com.frond.currency` React 视图渲染、本地目录与 zip（含外层目录）导入、偏好读写、回调/复制、插件定时任务、自动化后台 `ping` 命令、启动器根搜索并复制、开发插件登记与清单热更新、插件中心 23 行与 6 个按钮、卸载清理；截图 `plugin-currency-react.png` / `launcher-plugin-search-item.png` / `plugin-center-launcher-runtime.png`。

- **旧 Frond 导入向导增强与三平台打包回归（Phase 5 补充）**：
  - `FrondImportService`：旧数据目录探测扩展 `leaf-desktop` / `Leaf`（兼容其 `leaf.db` 与 `.leaf-key`）；新增冲突策略 `skip`（整表跳过、偏好只补缺）/ `overwrite`（`INSERT OR REPLACE` 覆盖同名主键记录、偏好以旧库为准，当前库非冲突记录保留）；新增 `FrondImportOptions { sourcePath?, dryRun?, conflictPolicy?, onProgress? }` 与 `FrondImportProgress`（`backup`/`preferences`/`tables` 逐表 `current/total`/`clipboard`/`plugins`/`done`），`dryRun` 不建备份不写库；真实导入前备份失败 fail-closed 抛 `backup_failed`。新增旧启动器插件目录迁移：读取 `dirname(sourcePath)/launcher-plugins` 与旧 `installed.json` 启停状态，跳过/升级内置插件、按冲突策略导入并保留停用状态，非法清单写入报告 warnings。`FrondImportReport` 增加 `conflictPolicy?` / `plugins?` / `pluginsSkipped?`。
  - IPC/preload：`frond:import:run` 接收 `conflictPolicy` 并通过 `frond:import:progress` 回传进度（sender 销毁忽略）；`legacyImport.onProgress` 与 `frond.d.ts` 类型同步。UI `SettingsFrondTab.vue` 新增冲突策略单选（跳过/覆盖同名记录）、`NProgress` 进度条、剪贴板/插件/策略标签/备份路径/警告列表、失败「重试导入」；覆盖模式先 `NPopconfirm` 再 `NModal` 二次确认。单测 `FrondImportService.test.ts` 覆盖 dryRun、进度、覆盖导入、备份失败中止与旧插件目录迁移；真机探针 `scripts/_probes/frond-import-probe.mjs` 覆盖设置页试运行 → 跳过导入 → 覆盖导入全链路。
  - 打包回归：`src/main/index.ts` 在 `createTray` 前调用 `pluginRegistryService.list(true)`，确保**打包版冷启动**即把 extraResources `frond-plugins` 播种到 `userData/launcher-plugins`（修复开发探针通过、打包冷启动首启未播种的问题）；Windows `pnpm build:win -- --x64` 产出 NSIS/portable 并在干净 `--user-data-dir` 实测冷启动：22 个插件目录、`.installed.json` 22 records/22 seeded、`audit.jsonl` 生成；Linux `electron-builder --linux --dir --x64` 产物 `resources/{plugins,frond-plugins,extension}` 与 asar 内容断言通过（asar 含 `out/main/index.js`、better-sqlite3、pdfjs，无 pnpm-store/docs 污染）。CI `ci.yml` 打包断言补充 `out/main/index.js` 与 extraResources 三目录 + `frond-plugins` ≥22；`release.yml` 新增 `linux-x64` 发布任务（AppImage/deb/snap，安装 snapcraft）并把 macOS 条件从 `!= win-x64` 收紧为 `startsWith(matrix.target, 'mac')`，无证书说明支持 Linux 分支；`docs/RELEASE_SIGNING.md` 同步。

- **系统工具内联页（Phase 2 第三批 / Phase 3 系统工具，三平台）**：
  - 共享层 `src/shared/frond/systemTools.ts`：`assignUniqueWindowIds`（同 pid+标题窗口 `#n` 与 `occurrence`）、`parsePsOutput` / `parseWindowsProcessJson`、`isProtectedProcess`（pid≤1/自身/自身可执行目录/核心进程清单 fail-closed）、`parseMenuBarListing` / `buildMenuListScript` / `buildMenuClickScript`、CDP 纯逻辑（`browserKindFromVersion` / `parseCdpTargets` / `parseCdpTabId` 白名单校验）、Linux `.trashinfo` 解析。单测 `systemTools.test.ts` 11 例。
  - 主进程 `src/main/frond/services/system/`：
    - `BrowserTabsService`：macOS AppleScript 读取 Chrome / Safari 并激活；Windows/Linux 自动读取各浏览器用户目录 `DevToolsActivePort`（Chrome/Edge/Brave/Chromium）并回退探测 `9222/9223`，通过 `127.0.0.1` HTTP 访问 `/json/version`、`/json/list`、`/json/activate/<id>`；未发现调试端口返回 `supported:false` + 启动参数提示。
    - `WindowSwitcherService`：Windows 用 `win32Tools` 辅助 exe 枚举可见非 cloaked 顶层窗口并按 `(pid,title,occurrence,handle)` 激活；macOS System Events + `AXRaise`；Linux `wmctrl -lp` / `wmctrl -ia`，缺失时返回安装提示。
    - `ProcessService`：Windows `Get-Process` + `Win32_PerfFormattedData_PerfProc_Process` 计算 CPU/内存占比，macOS/Linux `ps -axo/-eo pid,pcpu,pmem,comm`（`LC_ALL=C`）；返回 `protected` 标记，`killProcess` 重新拉取列表校验后 `process.kill(pid,'SIGKILL')`。
    - `MenuBarService` + `ForegroundTracker`：`showLauncher()` 抢焦点前先 `captureForegroundTarget()`（Windows 辅助 exe `fg` 记录 pid/app/handle；macOS System Events 记录 pid；Linux xdotool 可选）；macOS 经 System Events 遍历最多 3 层菜单并点击；Windows 通过 `win32Tools menus/trigger` 读取经典 `GetMenu` 菜单并 `PostMessage WM_COMMAND`（标题清洗 `&` 与单字母快捷键），无原生菜单的应用返回空列表；Linux 返回明确的 AT-SPI/全局菜单暂不支持原因。菜单结果缓存 15s，触发后失效。
    - `TrashService`：Windows `Shell.Application NameSpace(10)` 枚举（含删除时间）并 Shell 还原 verb、内部路径 `Remove-Item` 永久删除（避免 Shell 删除 verb 弹窗阻塞）、`Clear-RecycleBin` 清空；macOS `~/.Trash` 恢复桌面；Linux `$XDG_DATA_HOME/Trash` 规范恢复 `.trashinfo` 记录的原路径（跨设备 `EXDEV` 回退复制后删除），所有单条操作均做回收站内部 containment 校验。
    - `win32Tools.ts`：首次按需用 PowerShell `Add-Type -OutputAssembly ... -OutputType ConsoleApplication` 编译 `%TEMP%/leaf-win-tools-v3.exe`（并发锁去重），之后直接 `execFile` 执行（~10–30ms），参数全走 argv、Unicode 标题 Base64 传递；PowerShell 通用执行封装在 `powershell.ts`（强制 UTF-8、无交互、超时/输出上限）。
  - IPC/preload：`src/main/frond/ipc/systemTools.ts` 注册 `frond:system:browserTabs:{list,activate}`、`windows:{list,activate}`、`processes:{list,kill}`、`menuBar:{list,trigger}`、`trash:{list,empty,restore,delete,open}`；`src/preload/index.ts` 与 `api/frond.d.ts` 增加 `frond.system` 类型；`LauncherWindowManager.showLauncher/toggleLauncher` 改为异步先快照前台再显示。
  - UI：`LauncherInlinePage.vue` 五个 `phase3` 占位页升为可用（`launcherPages.ts`）：标签页/窗口/菜单项点击激活或触发后收起启动器并回显失败原因；进程页受保护项禁用，点击需二次确认同 PID；回收站页提供打开、二次确认清空、点击条目恢复。
  - 验证：真机探针 `scripts/_probes/frond-system-tools-probe.mjs` 通过（假 CDP 服务验证 2 标签读取/激活及关闭后 unsupported 提示；拉起记事本验证窗口枚举/激活、前台快照、菜单 22 项与触发「编辑 › 查找...」；进程列表/结束自建 node 子进程/pid 4 拒绝；临时文件送回收站→list→restore 校验内容→再送→delete 校验消失；五个启动器内联页通过搜索打开、渲染断言与截图 `launcher-{browser-tabs,window-switcher,kill-process,menu-bar,trash}.png`）。macOS AppleScript 与 Linux `wmctrl`/Trash 路径按平台实现，待在对应系统/CI 真机回归。
- **启动器内联页收尾（Phase 2：偏好设置 / 胶囊外观 / 日历 / 表单）**：
  - 共享纯逻辑：`src/shared/frond/calendarGrid.ts`（`buildMonthGrid` 固定 42 格、`dayBounds` 本地零点区间、`countByLocalDay`、`shiftMonth`）、`src/shared/frond/inlineForm.ts`（5 种表单类型元数据、`parseLocalDateTime` 本地时区解析并拒绝溢出日期、片段/提醒/笔记/日程草稿校验与 `formatDurationLabel`）、`src/shared/frond/launcherRoutes.ts`（`isAllowedLauncherRoute` 白名单 pathname + 可选 query，拒绝协议相对地址/路径穿越/hash）；单测 `src/shared/frond/__tests__/inlineHelpers.test.ts` 13 例。
  - 渲染层组件：`src/renderer/src/launcher/inline/{QuickSettingsInline,CapsuleSettingsInline,CalendarInline,FormInline}.vue`，由 `LauncherInlinePage.vue` 按页面 id 分发；`LauncherInlinePage` 新增 `openPage` 事件，`LauncherApp.vue` 按 id 打开内联页并给组件加 `:key="activePage.id"` 保证切页重置状态；`openRouteFromPage` 仅在主进程确认跳转成功后收起页面。
  - 偏好设置：主题复用 `useTheme`（与主窗口广播同步），剪贴板/启动器开关走 `frond.clipboard.getCaptureEnabled/setCaptureEnabled` 与 `frond.launcher.getConfig/setConfig`（`hideOnBlur`）；胶囊外观展示尺寸常量、`hideOnBlur`/`showInTray` 开关、`shortcuts.getConfig().values.launcher` 快捷键并深链 `/settings?tab=shortcuts`。
  - 日历：`frond.reminders.list({ isDeleted: false })` + `frond.calendar.range(42 格首尾)` 聚合本地日标记，选中日展示日程（点击跳 `/calendar`）与提醒（点击完成/恢复），「＋ 新建」打开 `form` 内联页。
  - 表单：片段走 `frond.snippets.add`（单内容块 + 可选触发词）、提醒走 `frond.reminders.create`、笔记走 `frond.notes.add`、日程走 `frond.calendar.createEvent`（本地日历、选择 30/60/90/120 分钟）、快捷链接复用 `parseQuickLinks`/`addQuickLink` 写入 `frond.quicklinks` 偏好；成功/校验错误在表单内回显并重置字段。
  - 主进程：`src/main/frond/ipc/launcher.ts` 的 `openRoute` 改用共享 `isAllowedLauncherRoute`，使带 `?tab=` 的设置页深链（含既有的 MCP 工具页 `/settings?tab=mcp`）可用。
  - 验证：`inlineHelpers.test.ts` 13 例通过；真机探针 `scripts/_probes/frond-inline-pages-probe.mjs` 通过（路由拒绝/深链 hash 断言、偏好设置主题循环与剪贴板/失焦开关往返、胶囊外观快捷键深链跳转、日历 42 格/切月/今天/提醒完成与恢复/「＋ 新建」、表单五类创建落库与校验报错），截图 `launcher-{settings,capsule,calendar,form}.png`。

- **应用搜索 / 启动与系统命令（Phase 3 系统工具第二批）**：
  - 共享纯逻辑：`src/shared/frond/applications.ts`（`AppEntry`、`isLaunchableAppPath`、`appSearchText`/`appEntryKey`、`dedupeAppEntries`、`parseDesktopFile`/`desktopEntryToApp`、`sanitizeAppEntries`）、`src/shared/frond/systemCommands.ts`（16 条 `SYSTEM_COMMAND_META`、`systemCommandIdsForPlatform`、`volumePercentOf` 白名单档位解析、`mediaKeyData1`）；单测 `src/shared/frond/__tests__/applicationsCommands.test.ts` 12 例。
  - 主进程服务：`src/main/frond/services/system/ApplicationsService.ts`（Windows 开始菜单递归 ≤3 层 + Program Files 一级目录；macOS `/Applications`、`/System/Applications`、`/System/Applications/Utilities`、`~/Applications` 读取 Info.plist 显示名；Linux `.desktop` 只解析 `[Desktop Entry]` 段并应用 `Icon=` 绝对路径回退；`app.getFileIcon` 限并发 8 生成图标；内存 + `userData/applications-cache-v1.json` 磁盘缓存，24h TTL stale-while-revalidate；`launchApplicationPath` 校验绝对路径/扩展名/存在性后 `shell.openPath`）。
  - `src/main/frond/services/system/SystemCommandsService.ts`：`getSystemCommandIds()` + `runSystemCommand(id)` 按 `process.platform` 分发；空回收站复用 `TrashService.emptyTrash`；macOS `osascript`（含辅助功能/自动化权限中文提示）+ JXA 媒体键合成（失败回退运行中的 Music/Spotify）+ `pmset`/`open`；Windows `rundll32`/`shutdown`/PowerShell（媒体键 `keybd_event`、Core Audio COM 音量、`Shell.Application.ToggleDesktop`）；Linux `loginctl`/`systemctl`/`pactl`/`amixer`/`playerctl`/`xdotool` 及缺失工具提示；`firstOk` 逐工具回退，所有外部命令经 `execFile` 参数数组执行。
  - IPC/preload：`src/main/frond/ipc/applications.ts` 注册 `frond:applications:{list,refresh,launch}`，`src/main/frond/ipc/systemCommands.ts` 注册 `frond:systemCommands:{ids,run}`；`ipc/index.ts` 注册；preload `frond.applications` / `frond.systemCommands` 与 `api/frond.d.ts` 类型。
  - 启动器：`LauncherApp.vue` 新增 `app` 与 `systemCmd` 两种结果行，启动器显示/启动时并行加载 `applications.list()` 与 `systemCommands.ids()`；根搜索与 `>` 模式接入 `rankApplicationRows` / `rankSystemCommandRows`，应用行回车调用 `launch` 成功后收起启动器，系统命令行调用 `run` 后回显「已执行」并收起；动作面板主操作文案区分「打开应用 / 执行系统命令」。
  - 验证：`applicationsCommands.test.ts` 12 例通过；真机探针 `scripts/_probes/frond-apps-syscmd-probe.mjs` 通过（Windows 扫描 126 个应用并写入磁盘缓存、强制刷新、相对路径/非应用扩展名/不存在路径拒绝、临时复制 `whoami.exe` 启动成功、16 条系统命令 id、非法 id 拒绝、`system.showDesktop` 执行两次恢复原状、启动器根搜索应用/系统命令/`>` 命令模式与截图 `launcher-{app-search,system-command}.png`）。

- **剪贴板历史增强（Phase 3 剪贴板第二批）**：
  - 存储与类型：`src/shared/frond/wire/workspace.ts` 扩展 `ClipboardEntry`（`kind: 'text' | 'image'`、`html/rtf`、`filePath/width/height`、`ocrText/ocrStatus`）与 `ClipboardDecodeResult` / `ClipboardPasteResult` / `ClipboardThumbnailResult`；`src/main/frond/services/ClipboardHistoryService.ts` 写回 version 2 索引并兼容无 `kind` 的 v1 纯文本条目：`addText` 支持加密存储 HTML/RTF flavor、`addImage` PNG 落盘 `clipboard-history/images/<id>.png` 并按内容哈希去重、`setOcr/pendingOcr/resolveImagePath` 管理 OCR 状态与安全路径（拒绝路径分隔符与 `..`），`remove/clear/evictOverflow` 同步清理图片文件，单图上上限 20MB、富文本单条 10 万字符、OCR 文本 2 万字符。
  - OCR 队列：`src/main/frond/services/ClipboardOcrService.ts` 复用 Leaf `OcrService.recognizeImageBuffer`（Tesseract）串行处理，同 id 合并等待者；新图自动入队，启动时 `resumePending()` 续跑未完成条目，失败标记 `failed` 可手动重试；空文本按识别成功处理。
  - 二维码与粘贴直达：`src/main/frond/utils/qrDecode.ts` 使用 `jsqr`（新增运行时依赖 `jsqr@^1.4.0`），`bgraToRgba` 纯函数做 BGRA→RGBA + 不透明化，最长边缩到 1500px，R/B 交换兜底；`src/main/frond/utils/pasteKeystroke.ts` 按平台构建粘贴键注入计划（Windows PowerShell SendKeys `^v` / macOS osascript / Linux xdotool），`PASTE_DELAY_MS=180`。
  - 捕获链：`ClipboardWatcherService` 共用 1 秒轮询器，`ClipboardHistorySink` 新增可选 `recordImage(png)` 与 `record(text, rich)` 富文本 flavor；`readRichFlavors()` 读取 `text/html`、`text/rtf`（上限 10 万字符）；新增 `markInternalWrite()` 在应用自身回写剪贴板后刷新基线并短时冻结；`src/main/ipc/clipboardWatch.ts` 将图片写入 store（`nativeImage` 取尺寸）并按需入 OCR 队列，启动时续跑 pending。
  - IPC/preload：`frond:clipboard` 新增 `copy`（Electron 44 MIME `ClipboardItem`：图片 PNG / 文本 `text/plain` + `text/html` + `text/rtf`）、`pasteBack`（写回后 `hideLauncher()` + 延迟注入粘贴键，失败保留剪贴板并提示）、`decodeQr`（识别并 `clipboard.writeText`，完成后冻结基线）、`ocr`（手动重试）、`thumbnail`（96px dataURL）；全部 id 经 `validEntryId` 校验长度，preload 与 `api/frond.d.ts` 同步类型。
  - 渲染层：`src/renderer/src/launcher/inline/ClipboardInline.vue` 替换原通用 `clipboard` 分支（`LauncherInlinePage.vue` 分发）；支持搜索文本/OCR、图片缩略图、统计摘要、复制/粘贴/识别文字/二维码/置顶/删除/清空二次确认；有 pending OCR 时 1.5 秒轮询刷新；`SettingsFrondTab.vue` 与 `launcherPages.ts` 剪贴板页 hint 同步更新。
  - 验证：新增单测 `clipboardEnhancements.test.ts`（图片落盘/去重/OCR 检索/删除清理、富文本加密往返、淘汰清理与 v1 兼容）、`qrDecode.test.ts`（3 例）、`pasteKeystroke.test.ts`（4 例）；真机探针 `scripts/_probes/frond-clipboard-probe.mjs` 通过（富文本捕获与 Paste-as 回写保留 `text/html`、720×180 文本图自动 OCR `HELLO LEAF 2026` + OCR 搜索、缩略图与图片复制、二维码解码 `https://leaf.example/qr-2026`、非二维码/文本条目拒绝、`pasteBack` 返回 ok 且前台粘贴键注入路径可执行、非法 id 拒绝、启动器「剪贴板历史」内联页渲染与截图 `launcher-clipboard.png`）。

- **番茄钟统计与声景白噪音（Phase 3 番茄钟收尾）**：
  - 纯函数：`src/renderer/src/views/frond/pomodoroStats.ts`（`heatLevel` 按窗口峰值归一化 0..4 档；`buildHeatmapRows` 按 day 聚合且星期标签由真实 `date` 推导，避免把行号当星期；`heatmapSummary` 汇总总分钟/峰值/最高时段）。
  - 统计面板：`src/renderer/src/views/frond/components/PomodoroStatsPanel.vue` 接收 `trend` / `distribution` / `heatmap` 三个 prop——最近 7 天趋势柱状图、项目分布进度条、7×24 热力图（24 列 × 7 行、五档热度色阶、`title` 悬停分钟提示、图例）；热力色阶使用 `color-mix(in srgb, var(--brand-500) X%, transparent)` 与 `color-mix(in srgb, var(--text-muted) 14%, transparent)` 基色，规避主题 CSS 变量不支持 Tailwind 透明度修饰符的问题。
  - 页面接入：`PomodoroPage.vue` 在 `loadAll()` 的 `Promise.all` 中并行调用 `pomodoro.dailyTrend(7)`、`focusHeatmap(7)` 与 `projectDistribution(rangeStart, rangeEnd)`（各自 `.catch(() => [])` 容错，不阻断主数据加载），本地时区计算最近 7 天区间；统计区块放在最近记录下方并 `lg:col-span-2`。
  - 声景：`src/renderer/src/views/frond/composables/useSoundscapes.ts` 移植 Frond WebAudio 零资源声景（`SOUNDSCAPES`：雨声/海浪/森林/咖啡馆/壁炉；`makeNoiseBuffer` 白噪/棕噪 3 秒循环，`rain/waves/forest/cafe/fireplace` 各自滤波/LFO/随机 chirp/clink/crackle 音频链；导出 `current/volume/start/stop/setVolume`，`onScopeDispose` 停止并关闭 `AudioContext`；启动失败由页面 toast 兜底）。`PomodoroPage.vue` 专注卡底部接入胶囊按钮、Naive `NSlider` 音量（步进 5）与停止按钮。
  - 验证：`src/renderer/src/views/frond/__tests__/pomodoroStats.test.ts` 3 例；真机探针 `scripts/_probes/frond-pomodoro-stats-probe.mjs`（两个项目 + 今天/昨天 4 条工作记录 → 168 个热力格、4 个活跃格实际着色、2 根非零趋势柱、项目分布展示、热力图无横向溢出；声景播放雨声 → 切换海浪 aria-pressed 往返 → 停止按钮消失）通过，截图 `pomodoro-stats.png`、`pomodoro-soundscape.png`。

- **代码片段 CodeMirror 5 编辑器（Phase 3 代码片段收尾）**：
  - 依赖：`codemirror@^5.65.21`（运行时，MIT）与 `@types/codemirror@^5.60.18`（开发）；`docs/第三方依赖许可证.md` 重新生成（243 个生产依赖）。
  - 语言映射：`src/renderer/src/views/frond/snippetEditorLanguage.ts`（`normalizeSnippetLanguage` 归一化 js/ts/py/sh/md 等别名，未知回退 plaintext；`snippetCodeMirrorMode` 映射到 `javascript / text/typescript / application/json / htmlmixed / python / go / rust / sql / shell / css / markdown`，纯文本返回 null；`snippetLanguageLabel` 显示名；`shouldUseCodeEditor` 仅富文本 `contentType === 'rich'` 返回 false）。
  - 编辑器组件：`src/renderer/src/views/frond/components/SnippetCodeEditor.vue` 封装 CodeMirror 5（`lineNumbers`、`lineWrapping`、`matchBrackets`、`autoCloseBrackets`、`styleActiveLine`、`placeholder` addon；按需引入 javascript/python/htmlmixed/css/xml/markdown/sql/shell/go/rust 与 `addon/mode/simple`），`modelValue` ↔ `change` 双向同步（外部同步时 `syncing` 防回环），监听 `language`/`placeholder` 动态 `setOption`；`onMounted` 后于下一帧、`document.fonts.ready` 与 260ms 定时再次 `refresh()`，避免弹窗挂载/字体就绪前 gutter 宽度测量偏小导致行号压住代码；样式为未 scoped 的 `.snippet-code-editor` 前缀 CSS，全部引用 Leaf tokens（`--surface-1`、`--text-primary`、`--text-muted`、`--border-subtle`、`--brand-500/600`、`--text-success`、`--color-warning`），通过 `color-mix` 派生选中/焦点/括号匹配背景。
  - 页面接入：`SnippetsPage.vue` 内容块在 `shouldUseCodeEditor(block.contentType)` 时渲染 `<SnippetCodeEditor v-model="block.value" :language="block.language" />`，富文本块保留 `NInput type="textarea"`（占位「富文本 HTML 源」）。
  - 验证：`src/renderer/src/views/frond/__tests__/snippetEditorLanguage.test.ts` 3 例；真机探针 `scripts/_probes/frond-snippet-editor-probe.mjs`（预置 JS/Python/富文本三块 → 弹窗 2 个 CodeMirror + 富文本 textarea、可见行号 4 个、lineNumber 右边界不越过 line 左边界、关键字/字符串高亮类存在、暗色主题截图、键盘输入 `const answer = 42` 保存后 API 回读命中）通过，截图 `snippets-codemirror-light.png`、`snippets-codemirror-dark.png`。

- **文件索引引擎与 worker（Phase 3 文件搜索升级）**：
  - `src/main/frond/fileIndex/engine.ts`：`FileIndexEngine` 使用 `better-sqlite3` 维护 `files` 主表与 `files_fts`（FTS5 trigram 外部内容表，bulk replace 后 `rebuild`）；`indexRoots` 异步扫描（`fs/promises.readdir`，跳过噪音目录/隐藏文件/符号链接，深度 12、最多 20 万项），`search` 先走 FTS 候选（≥3 字符）再在候选不足时全表兜底（子序列 / 短中文），`status/hasPath/clear/close` 同步；构造时可将旧版 `frond-file-index.json` 一次性迁移进 SQLite。
  - `src/main/frond/workers/fileIndexWorker.ts` + `src/main/frond/fileIndex/protocol.ts`：utilityProcess worker 入口（`process.argv[2]` = userData，索引库 `<userData>/frond-file-index.sqlite`）与 RPC 消息协议（`status / indexRoots / search / hasPath / clear`）。
  - `src/main/frond/services/FileIndexService.ts`：主进程客户端，`utilityProcess.fork(out/main/file-index-worker.js)`（打包态指向 `app.asar.unpacked`，支持注入 `spawnFn` 便于单测），按请求 id 关联 Promise，常规 10s / 索引 10 分钟超时，worker 退出指数退避重启（1s→16s，最多 5 次后降级为空索引）；`src/main/frond/ipc/workspace.ts` 的 `frond:files:*` 改 await 调用，preload 与启动器渲染层接口不变。
  - 构建/打包：`electron.vite.config.ts` 主进程 `rollupOptions.input` 增加 `file-index-worker` 入口并输出 `chunks/[name]-[hash].js`；`electron-builder.yml` `asarUnpack` 增加 `out/main/file-index-worker.js`、`out/main/chunks/**`、`node_modules/{better-sqlite3,bindings,file-uri-to-path}/**`。

- **片段文本扩展与 Hyper Key（Phase 3 文本扩展 / Hyper Key 收尾）**：
  - 共享类型：`src/shared/frond/wire/expansion.ts`（`ExpansionConfig`、`ExpansionStatus`、`ExpansionProbeResult`、`QuickPressAction`、`HyperKeyConfig`、`HyperKeyStatus`、`HyperKeySetResult`）。
  - 全局按键基础设施：`src/main/frond/modules/globalKeys.ts`（`GlobalKeyHookService` 惰性动态 `import('uiohook-napi')`，引用计数式订阅/退订，失败降级 `available=false`；`probeGlobalKeys(timeoutMs)`；`hasFocusedFrondWindow(windows)`）；`src/main/frond/modules/keycodes.ts`（拼写 uiohook 键码映射、US 布局 `keycodeToChar` / `keycodeToLetter` 与 `acceleratorModifiers`）。
  - 文本扩展引擎：`src/main/frond/modules/expansionBuffer.ts`（分隔符命中、最长触发词后缀匹配、退格回滚、修饰键忽略、3 秒空闲重置）、`expansionTemplate.ts`（`htmlToPlainText`、`renderExpansionTemplate` / `renderExpansionWithCursor`：`{date}`/`{time}`/`{datetime}` 格式与 `+7d`/`-30m` 偏移、`{clipboard}`、`{cursor}` 码点定位、`{{param}}` 动态参数）、`textExpansion.ts`（`TextExpansionService`：仅在 `enabled && 触发词数 > 0` 时订阅 `globalKeyHook`；`start/stop/invalidateTriggers/getStatus/probe/setConfig`；展开按 `buildBackspaceTextPlan`/`buildBackspacePastePlan`/`buildLeftArrowPlan` 三平台注入，短 ASCII 直敲，其余写剪贴板后粘贴并在 600ms 条件还原旧剪贴板快照（Electron 44 异步 MIME `clipboard.read/write` + `ClipboardItem`，兼容图片/富文本 flavor），动态参数仅 macOS 走 `utils/inputBox.ts`；`pasteKeystroke.ts` 新增 `isDirectTypable`）；`src/main/frond/ipc/broadcast.ts` 在 `frond:snippets:changed` 时调用 `textExpansion.invalidateTriggers()`。
  - Hyper Key：`src/main/frond/modules/hyperKey.ts`（`HYPER_KEYCODE_F18=101`、`decideQuickPress` 300ms 阈值、`normalizeQuickPress`、`readHyperKeyConfig/writeHyperKeyConfig` 存应用域偏好 `frond.hyperKey.config`、`HyperKeyService`：仅 darwin 支持，`hidutil` 重映射 Caps Lock→F18 与还原，F18 按住分发字母/单按执行快按行为；非 macOS `enable()` 抛明确错误）。
  - IPC/preload：`src/main/frond/ipc/expansion.ts` 注册 `frond:expansion:{getConfig,setConfig,probe,openAccessibility}` 与 `frond:hyperKey:{getConfig,setEnabled,setQuickPress}`；`src/main/frond/ipc/index.ts` 注册、`src/main/index.ts` 启动 `textExpansion.start()` 与 macOS Hyper Key 重申、`will-quit` 调用 `textExpansion.stop()`/`hyperKeyService.disposeSync()`；preload `frond.expansion` / `frond.hyperKey` 与 `api/frond.d.ts` 同步。
  - 渲染层：`src/renderer/src/views/settings/SettingsExpansionPanel.vue`（片段文本扩展开关/提示音/触发词与监听状态标签/按键探测/macOS 辅助功能设置入口；Hyper Key 平台标签、启用开关、单按行为下拉与实验性说明），挂载于 `SettingsFrondTab.vue`。
  - 打包与许可证：`electron-builder.yml` `asarUnpack` 增加 `node_modules/uiohook-napi/**`；`package.json` 新增运行时依赖 `uiohook-napi@^1.5.5`（MIT）；`docs/第三方依赖许可证.md` 更新为 245 个生产依赖。
  - 验证：`src/main/frond/modules/__tests__/expansion.test.ts`（9 例）与 `hyperKey.test.ts`（3 例）；真机探针 `scripts/_probes/frond-expansion-probe.mjs`（订阅状态机、配置往返、探测、Hyper Key 平台限制、设置页 UI、WinForms 文本框真实键入展开、打包版复跑）通过，截图 `settings-expansion.png`、`settings-hyperkey.png`。

- **AI 主窗口 `/ai` 对话与 Agent 工具审批（Phase 4 AI 剩余能力）**：
  - 共享契约：`src/shared/frond/aiChat.ts`（`AiChatMessage/Session`、`AiStreamChunk`、`AiContextKind/Snapshot`、`AI_CHAT_ACTIONS`、`buildActionPrompt`、`formatContextForPrompt`、`titleFromMessages`、`trimAiChatHistory`、`AiAgentEvent`、`AiToolInfo`、`FrontmostContext` 与 `formatFrontmostContext`）。
  - Provider 复用与流式传输：`src/main/frond/services/ai/client.ts` 使用 `getTextProviderConfig` / `localChatEndpoint` / `readStoredKey` / `getAiLocalOnly` / `getAiUsageSummary` / `recordAiUsage`；`prepareAiCall()` 校验 Key、仅本地与预算，`streamAiCompletion()` 发 OpenAI 兼容 `stream: true` 请求，`extractSseDataEvents` / `parseOpenAiStreamPayload` 纯函数解析 SSE delta / tool_calls / usage，服务端返回 `application/json` 时自动走非流式兜底；支持外部 `AbortSignal` 与 60 秒空闲/10 分钟总超时，结束后记账（失败也记录）。
  - 对话服务：`src/main/frond/services/AiChatService.ts` 会话持久化到应用域偏好 `frond.aiChat.sessions`（最多 50 条、每条最多 200 条消息），`send(sender, req)` 推送 `frond:aiChat:stream`（先 aborted 判定为正常结束不报错），动作模式把上下文正文与补充说明一起交给动作模板，普通模式把上下文块前置；`collectContext(kind, text)` 支持 `none/text/clipboard/note/frontmost`（剪贴板走 Electron 44 异步 `clipboard.readText()`；笔记默认取最近一条未删除笔记；前台窗口非 macOS 返回明确错误）。
  - Agent 服务：`src/main/frond/services/AiAgentService.ts` 最多 8 轮/12 次工具调用，事件 `planning / message_delta / tool_call / awaiting_approval / tool_result / done / error` 走 `frond:aiChat:agent`；审批等待 `approve()` 决策（`once` / `reject`），2 分钟超时视为拒绝，`stop()` 同时中止请求与审批；正常结束/停止/异常都会清理任务表。工具集 `src/main/frond/services/ai/tools.ts`：`get_current_time`、`search_snippets`、`list_notes`、`list_reminders` 只读自动执行，`read_clipboard`、`create_note`、`create_reminder` 标记 `requiresApproval`，参数经长度/数值/JSON 清洗并截断结果。
  - 屏幕上下文：`src/main/frond/utils/screenAwareness.ts`（从 Frond 移植：macOS System Events 读应用名与窗口标题，`parseFrontmostContext` / `classifyContextError` / `frontmostContextScript`，非 darwin 明确 `unsupported`，未授权 `accessibility-denied` + `needsAccessibility`）。
  - IPC/preload：`src/main/frond/ipc/aiChat.ts`（`frond:aiChat:{status,listSessions,getSession,createSession,renameSession,deleteSession,clearSessions,send,stop,collectContext,agentTools,agentStart,agentApprove,agentStop}`），在 `src/main/frond/ipc/index.ts` 注册；`src/preload/index.ts` 与 `src/preload/api/frond.d.ts` 新增 `api.frond.aiChat`（含 `onStream` / `onAgentEvent` 取消订阅函数），保持既有 `ai:*` 与 `frond:ai:ask` 不变。
  - 渲染层：`src/renderer/src/views/frond/AiChatPage.vue`（路由 `/ai`，名称 `ai`；TitleBar 面包屑/效率菜单与命令面板 `go-ai` 接入）：左侧会话侧栏（新建/切换/删除/清空确认）、消息流（用户气泡 + 助手 Markdown 经 `renderMarkdown` 清洗，流式光标与错误条）、快捷动作 chips、上下文下拉与预览、Enter 发送 / Shift+Enter 换行；Agent 页展示内置工具标签、步骤卡（参数/结果/状态）、审批面板（允许一次/拒绝）与流式答案；顶部显示当前 Provider·模型·本地标识与 AI 设置直达。
  - 验证：`src/shared/frond/__tests__/aiChat.test.ts`（7 例）、`src/main/frond/services/ai/__tests__/client.test.ts`（10 例，本地 HTTP 假服务验证 SSE、工具聚合、非流式、401、中止与配置校验）、`src/main/frond/utils/__tests__/screenAwareness.test.ts`（4 例）；真机探针 `scripts/_probes/frond-ai-chat-probe.mjs` 通过（流式回复、会话持久化、停止生成、笔记上下文+总结动作、Agent 只读自动执行 + `create_note` 审批允许写入/拒绝不写入、非 macOS 上下文提示），截图 `shots-frond/ai-chat-empty.png`、`ai-chat-light.png`、`ai-agent-approval.png`、`ai-agent-done.png`。

- **插件开发 CLI / React SDK / Raycast 兼容层（仓库内 workspace 子包）**：
  - Workspace：根 `pnpm-workspace.yaml` 仅收录 `packages/*`；`pnpm-lock.yaml` 新增三包 importer（SDK devDeps：`react`/`react-reconciler@0.34.0`/`@types/react`，Raycast 依赖 SDK 为 `file:../frond-plugin-sdk` link），不改动根生产依赖。`scripts/build-plugin-packages.mjs` 用根 `typescript/bin/tsc` 依次构建 SDK → Raycast 到各自 `dist/`（`.gitignore` 排除），接入根脚本 `pnpm build:packages` 与 `pnpm typecheck` / `pnpm typecheck:full`；`vitest.global-setup.ts` 在每次 `pnpm test` 前调用该脚本重建 `dist/`，`vitest.config.mts` 的 `include` 增加 `packages/**/__tests__/*.test.{ts,mts,mjs}`。
  - `packages/frond-plugin-cli`：`cli.mjs`（`init / pack / publish`，零依赖、`bin: frond-plugin`，根别名 `pnpm plugin`）、`lib.mjs`（`slugify`/`normalizeInit`/`renderScaffold` 与 `upsertEntry` 原子写索引）、`lib/pluginRelease.mjs`（自仓库 `scripts/lib/makePluginRelease.mjs` 迁入的内置同源校验）；Windows zip 使用 PowerShell `Compress-Archive`，路径经单引号转义；脚手架文案与 README 改为 Leaf 插件中心「导入目录… / 重载开发插件」流程。
  - `packages/frond-plugin-sdk`：`src/{components,index,platform,reconciler,registry,types}.ts`，React 组件树经 `react-reconciler` 序列化为 `window.launcherApi` 视图协议，`start(element)` 自动包 `NavigationRoot`，`installCallbackBridge()` 订阅 `launcherApi.onCallback`；`tsconfig.json` 仅关闭 `noImplicitAny`（`react-reconciler` 0.34 无类型声明），其余 strict 开启。
  - `packages/frond-raycast-api`：`src/index.ts` 将 Raycast 组件形态（`List` 的 `items` / `actions` / `accessories`、`Form`、`Detail`、`ActionPanel`、`Toast`、`LocalStorage` 等）适配到 SDK；不支持的 API 经 `notSupported()` 首次告警并列入 `docs/PLUGIN_DEVELOPMENT.md` 的兼容性契约，由 `__tests__/raycast-api.test.ts` 与源码双向校验。
  - ESLint：`eslint.config.mjs` 对 `packages/frond-plugin-cli/**/*.mjs` 关闭 `@typescript-eslint/explicit-function-return-type`（纯 JS 无返回类型注解）；`src/renderer/src/views/tools/devScripts.ts` 与 `docs/TOOLS.md` 登记 `build-plugin-packages.mjs`。
  - 验证：三包单测 51 例（CLI 8 / SDK 30 / Raycast 13）；`pnpm build:packages`、`pnpm lint`、`pnpm lint:css`、`pnpm typecheck`、`pnpm test`（278 files / 1714 passed）、`pnpm build`、`pnpm test:e2e:smoke`（8 passed）、`pnpm licenses:check` 全绿；临时目录 CLI 冒烟（目录名含撇号与空格）走通 `init → pack → publish`（zip 根即 `plugin.json`、sha256 与索引条目正确、非 https 与 `sys.` 非法 id 被拒）。

- **设置页信息架构收口（Phase 4/6 收尾）**：
  - `src/renderer/src/views/settings/SettingsMcpLocalSection.vue`：本地 MCP 服务端分区（运行状态、服务地址/端口、主 Token 显示/复制/重新生成、最小权限 Token 创建/有效期/作用域/撤销、鉴权与来源审计），数据全部来自既有 `clipServer` ctx/API；`SettingsMcpTab.vue` 在其下保留外部 MCP 客户端服务器与工具策略，`SettingsClipTab.vue` 只留浏览器扩展需要的信息与跳转提示。
  - `SettingsPrivacyTab.vue`：新增「上报与诊断」分区（日志模式 radio、本地崩溃报告开关与数量说明，本地优先/不上报）；`SettingsDeveloperTab.vue` 保留日志预览导出、诊断包与崩溃包目录，引导到隐私页。
  - `settingsItemIndex.ts` + `useSettingsNav.ts` + `SettingsNav.vue`：设置项级搜索索引（24 条，覆盖 14 个页签），`searchSettingsItems` 纯函数单测 4 例；左侧搜索在页签结果之外列出具体设置项，点击 `gotoSettingItem` 定位页签/锚点。
  - `useSettingsNav.ts`：`privacy` 页签显示名改为「隐私与数据」，关键词补日志/上报/崩溃/诊断；`mcp` 关键词补服务端/客户端/令牌/审批。
  - 验证：`e2e/frond-merge.spec.mjs` 真机断言 MCP 双分区、隐私诊断区、设置项搜索跳转与 `/ai` 页；`i18n.test.ts` 新增 fallback 用例。
