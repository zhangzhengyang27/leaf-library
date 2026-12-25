# Leaf 素材库 × Frond 全功能合并实施计划

> 日期：2026-12-20  
> 状态：待评审  
> 基线：`F:\publish\leaf-library-naive-ui` / `feat/naive-ui-migration` / `9e99591`  
> 捐赠项目：`F:\publish\frond` / `main` / `84bdcee`  
> 目标分支：`feat/frond-merge`（从上述基线拉出，不直接改 `F:\publish\leaf-library` 主仓）

## 1. 目标与已确认决策

### 1.1 目标

把 Frond 当前实际在用的全部功能合并进 Leaf，形成一个统一的桌面应用：

- 保留 Leaf 现有全部能力：多资源库、素材管理、标签、智能夹、工具箱、语义检索、截图、演示者视图、插件中心等；
- 合入 Frond 的全部在用能力：胶囊启动器、命令注册表、代码片段、番茄钟、剪贴板历史、笔记、提醒、AI 对话/Agent、MCP 客户端、系统集成、启动器插件运行时与 22 个内置插件等；
- 最终交付三平台（Windows / macOS / Linux）功能对齐的版本。

### 1.2 已确认决策

| 决策项 | 结论 | 说明 |
| --- | --- | --- |
| 代码基线 | `leaf-library-naive-ui` 的 `feat/naive-ui-migration` | 已接入 Naive UI、完成样式兼容修复，工作区干净 |
| UI 策略 | 统一迁移到 Naive UI + Tailwind 3 + vue-i18n | 不保留 Frond 的 Tailwind 4 + 自研 `U*` 组件栈 |
| 数据架构 | 双域单连接 | Leaf 每资源库保持独立 `library.db`；新增应用级 `leaf-app.db` 存放 Frond 全局数据；统一数据库访问层、迁移、备份 |
| 平台范围 | 三平台功能对齐 | Windows / macOS / Linux 都要有可用实现；macOS 专属能力需补平台适配器，不能只做 UI 隐藏 |
| 集成方式 | 功能级移植 | 不做 git merge / subtree；Frond 作为捐赠方，按模块移植、命名隔离、逐阶段验证 |

### 1.3 非目标与边界

- 不迁移 Frond 已下线或废弃的东西：录屏表/残留、音乐、壁纸、旧图片管理表、旧截图库表、`snip_snippets_fts` 等。
- 不把 Frond 的文档口径当成事实：功能清单、测试数量、表清单以当前代码和实测为准。
- 不直接改动主仓 `F:\publish\leaf-library`（`remediation/wave0` 有其他会话在飞改动）。
- 第一版合并目标不包含重新设计启动器/插件产品形态，按 Frond 既有交互语义适配到 Leaf 技术栈。

## 2. 现状与约束

### 2.1 代码规模基线

| 项目 | 生产源码 | 测试源码 | 内置插件 |
| --- | --- | --- | --- |
| Frond | 517 文件 / 约 8.99 万行 | 215 文件 / 约 2.22 万行 | 22 个启动器插件（87 文件 / 约 1.81 万行） |
| Leaf（Naive worktree） | 567 文件 / 约 9.72 万行 | 240 文件 / 约 2.31 万行 | 28 个素材插件（约 0.36 万行） |

### 2.2 关键差异

- Electron：Leaf 44.9.1 vs Frond 38.5.0，统一保留 Leaf 版本并验证原生模块。
- Tailwind：Leaf 3.4.13 vs Frond 4.3.3，必须统一到 Leaf 现有的 Tailwind 3。
- 窗口入口：Leaf `index` / `capture`；Frond `index` / `launcher` / `shield`，另有迷你番茄钟、浮动笔记等悬浮窗。
- 数据库：Leaf 每库 `library.db`（35 个迁移）+ 多库注册表；Frond 单 `frond.db`（36 个迁移）。
- 插件：Leaf iframe 沙箱素材插件（`manifest.json`）；Frond BrowserView 启动器插件（`plugin.json` + `plugin://` 协议）。
- 平台：Frond 以 macOS 为主、Windows 为 beta；Leaf 为三平台构建发布。
- 工作纪律：遵循 `AGENTS.md`，一个工作区同一时刻只允许一个写会话；破坏性操作先列清单对账。

## 3. 目标架构

### 3.1 目录与进程边界

```text
src/
├── main/
│   ├── index.ts                    # 统一装配顺序
│   ├── frond/                      # 从 Frond 移植的主进程模块（按领域隔离）
│   │   ├── launcher/
│   │   ├── ai/
│   │   ├── modules/
│   │   ├── services/
│   │   ├── fileIndex/
│   │   └── security/
│   ├── db/
│   │   ├── database.ts             # Leaf 资源库数据库（保持）
│   │   ├── appDatabase.ts          # 新增：应用级 leaf-app.db
│   │   ├── app-migrations/         # 新增：应用域迁移链
│   │   └── migrations/             # Leaf 资源库迁移链（继续 037+）
│   ├── shortcuts/                  # 统一快捷键注册与冲突检测
│   └── windows/                    # 统一窗口、托盘、协议、菜单管理
├── preload/
│   ├── index.ts                    # window.api 主桥（按领域命名空间合并）
│   └── plugin.ts                   # 新增：Frond 启动器插件受控桥
├── renderer/
│   ├── index.html                  # 主窗口
│   ├── capture.html                # 截图/贴图小窗（保留）
│   ├── launcher.html               # 新增：启动器胶囊
│   ├── shield.html                 # 新增：专注护盾
│   └── src/
│       ├── launcher/               # 胶囊内联页（Naive UI + Tailwind 3）
│       ├── views/frond/            # 片段/番茄钟/笔记/提醒等页面
│       ├── components/frond/       # Frond 页面公共组件（基于 Naive）
│       └── i18n.ts                 # 统一国际化入口
└── shared/
    ├── frond/                      # Frond 共享类型/命令/协议（隔离）
    └── ipc-contract.ts             # 统一 IPC 契约扩展
```

### 3.2 数据库：双域单连接

#### 文件布局

```text
<userData>/
├── libraries.json                  # Leaf 现有注册表（不动）
├── leaf-app.db                     # 新增：应用域（Frond 全局数据 + 全局偏好）
├── plugins/                        # Leaf 素材插件（iframe）
├── launcher-plugins/               # Frond 启动器插件（BrowserView）
├── clipboard-history/              # 剪贴板历史（保留文件式存储）
└── <资源库目录>/
    ├── library.db                  # Leaf 资源库域（增加库级迁移，不塞 Frond 全局表）
    ├── images/ thumbs/ bookmarks/ clips/ converted/
```

#### 应用域表命名（`leaf-app.db`）

Frond 自有表统一加 `frond_` 前缀，避免与 Leaf 表冲突：

| 旧 Frond 表 | 新表 | 处理 |
| --- | --- | --- |
| `meta` | `app_meta` | 统一应用迁移版本表 |
| `pref_preferences` | `app_pref_preferences` | 全局偏好，键名使用 `app.*` / `frond.*` 命名空间 |
| `tag_tags` | `frond_tag_tags` | 与 Leaf 素材标签 `tag_tags` 分开 |
| `folder_folders` | `frond_folder_folders` | 片段/启动器文件夹 |
| `snip_folders` / `snip_snippets` / `snip_snippet_contents` / `snip_tags` | `frond_snip_*` | 代码片段全套 |
| `pom_projects` / `pom_tasks` / `pom_pomodoros` | `frond_pom_*` | 番茄钟 |
| `note_folders` / `notes` | `frond_note_folders` / `frond_notes` | 笔记 |
| `reminders` | `frond_reminders` | 提醒 |
| `launcher_docs` / `launcher_link_previews` | `frond_launcher_*` | 启动器插件 KV、链接预览缓存 |
| `usage_records` / `usage_favorites` | `frond_usage_*` | 启动器使用记录与收藏 |
| `shot_index` | `frond_shot_index` | 截图索引 |
| `sync_state` | `frond_sync_state` | WebDAV 同步状态 |
| `metrics_events` | `frond_metrics_events` | 可选指标（本地优先、可关） |
| `log_entries` | `frond_log_entries` | Frond 侧日志（统一走日志适配层） |
| `rec_*` / `ss_screenshots` / `photo_*` / `wall_*` / `lib_files` / `music_*` / `om_*` / `snip_snippets_fts` | 不建表、不导入 | Frond 已删除或废弃的历史表 |

约定：

- **不把 Frond 全局数据写进每个 `library.db`**，切资源库时片段、番茄钟、剪贴板历史、AI 配置保持一致。
- **不把 Leaf 素材表放进 `leaf-app.db`**，保持每个资源库目录可独立拷贝/迁移/上 U 盘。
- `pref_preferences`（资源库库内）继续存在，只承载 Leaf 库级偏好；全局设置从默认库做一次迁移复制到 `app_pref_preferences`，并保留向后兼容读取。
- 敏感信息（AI Key、MCP headers、WebDAV 密码、token）统一走 Electron `safeStorage` 加密存储，不随数据库明文导出。
- `file-index.db` 仍由文件索引 utilityProcess 独占，是可重建缓存，不纳入主迁移链。
- 剪贴板历史保留 `userData/clipboard-history/` 文件式加密存储，作为应用域全局数据统一纳入整机备份，不参与同步。

#### 统一数据库访问层

新增 `src/main/db/appDatabase.ts`，与现有 `LeafDatabase` 一起由 `DatabaseManager` 管理：

- 启动顺序：`leaf-app.db` 打开并迁移 → 解析激活资源库 → `library.db` 打开并迁移。
- 两条迁移链独立版本、独立快照与失败回滚；应用域表使用 `app_meta`。
- 迁移失败处理沿用 Leaf I-17 既有机制（关闭连接、恢复快照、阻塞启动并提示）。
- 禁止跨域 JOIN；跨域组合在 service 层聚合。
- 旧 Frond 数据导入器：探测旧 `frond-desktop/frond.db` → 备份原库 → 只读/复制导入到 `frond_*` 表 → 全事务、主键去重、可重复运行；不修改源库。

### 3.3 共享能力的归属（冲突处理矩阵）

| 能力 | Frond 现实现 | Leaf 现实现 | 合并方案 |
| --- | --- | --- | --- |
| 数据库 | `frond.db` / 36 迁移 | 多库 `library.db` / 35 迁移 | `leaf-app.db` + `library.db` 双域 |
| 偏好/主题/语言 | `pref_preferences`、用户主题 | `pref_preferences`、Naive 主题、vue-i18n | 统一设置服务；全局偏好入 app 域；主题走 Leaf tokens/Naive themeOverrides；补全语言 key |
| 日志/通知 | `LogService` / `NotificationService` | `LogService` / `NotificationService` | Leaf 侧作为统一外观入口，Frond 通过适配器接入；不重复初始化两套系统托盘/通知 |
| 自动更新 | `AutoUpdateService` | `AutoUpdateService` | 保留 Leaf 一套，合入 Frond 配置项 |
| 窗口/托盘/菜单/协议 | `windows.ts`/`tray.ts`/`appMenu.ts`/`protocols.ts` | 同名模块 | 抽出统一窗口管理器；协议合并注册（Leaf 协议 + `plugin://`）；托盘/菜单只保留一个实例 |
| 深链 | `frond://` | `leaf://` | `leaf://` 为规范协议，Frond 路由映射到统一路由；打包配置保留兼容策略 |
| 全局快捷键 | `Alt+Space`、可配置热键系统、截图 `Alt+Shift+S` | `Ctrl+Shift+K` 搜索、`Ctrl+Shift+I` 导入、截图 `Ctrl+Shift+A` | 统一快捷键注册中心 + 冲突检测；截图默认采用可配置 `Alt+Shift+S`，迁移旧配置 |
| 截图 | 截图 + 截图索引 + 粘贴最近截图 | 截图 + 贴图窗 + 快捷键 | 单一截图服务；吸收 Frond 索引与热键配置，关闭重复注册 |
| 剪贴板 | 剪贴板历史（文件式） | 剪贴板监听（自动入库） | 两个能力共存但共享一个监听源；历史服务独立生命周期，避免重复轮询 |
| 插件 | BrowserView 启动器插件 + 市场/CLI/SDK | iframe 素材插件 + 插件中心 | 两套运行时并存并分命名空间：素材插件 / 启动器插件；插件中心分 Tab；安全边界不混用 |
| AI | BYOM 聊天/上下文动作/Agent | DeepSeek 打标/视觉/Provider/CLIP | 统一 Provider 与密钥存储；Frond 聊天/Agent 复用 Leaf 的 Provider 配置；保留 Leaf 素材 AI 与本地 CLIP |
| MCP | MCP 客户端（stdio/HTTP + 审批） | 本地 MCP 服务端（`ClipServer`） | 服务端与客户端并存；共享审批/密钥策略；IPC 命名区分 `frond.mcp.*` |
| 备份/同步 | WebDAV 加密同步 + cloudBackup | 库备份/加密/迁移 | Leaf 负责库级备份迁移；Frond WebDAV 只同步应用域；整机导出聚合两者 |
| 标签/文件夹 | 片段/截图标签 | 素材标签字典 | 分表：`frond_tag_tags` / `frond_folder_folders` 与 Leaf `tag_tags` / `photo_folders` 互不污染 |
| 文件索引/搜索 | 独立索引进程 + FTS5 | 素材 FTS、监听文件夹 | 保留 Frond 索引 utilityProcess 与独立缓存 DB；Leaf 素材检索保持 |
| 权限/安全 | 导航守卫、权限守卫、插件沙箱、SSRF 防护、DNS pinning、MCP 审批 | 密码锁、MCP token、插件 iframe 沙箱 | 统一注册到主进程安全层；不得因加窗口/协议而绕过任一守卫 |

### 3.4 渲染层与 UI 统一规则

- 禁止复制 Frond 的 `components/ui/U*.vue`；建立组件映射表并改用 Naive UI 与 Leaf 现有页面组件。
- 禁止把 Tailwind 4 写法直接带入：`@import "tailwindcss"`、`@theme`、`@utility` 等改写为 Tailwind 3 配置 + `tokens.css` 变量。
- 胶囊窗保留 Raycast 式紧凑布局与交互语义，但视觉基于 Leaf 的 tokens/明暗主题实现。
- 所有用户可见文案进入 `src/renderer/src/i18n.ts` 的 zh-CN 完整 dict，并按现有支持语言补齐或至少允许 fallback；组件只写 `t(key)`。
- Frond 路由迁入统一路由表；重窗口/悬浮窗语义通过路由 meta 或窗口注册表表达，不靠隐式命名约定。
- `window.api` 保留现有 Leaf 命名空间，Frond 能力统一挂 `window.api.frond.*`（或领域子命名空间），类型契约登记到共享 contract。

### 3.5 三平台功能对齐策略

每个系统能力按「接口 + 平台适配器 + 能力探测」实现：

| 能力 | macOS 原实现 | Windows 适配 | Linux 适配 |
| --- | --- | --- | --- |
| 日历读写 | JXA/EventKit | Windows 日历 API/Outlook COM/本地日历 Provider（Phase 0 评估） | Evolution/CalDAV/`khal` 或本地 Provider |
| 浏览器标签 | Chrome/Safari AppleScript | Chrome DevTools Protocol / 浏览器扩展桥 | Chrome/Firefox 扩展桥 / DevTools Protocol |
| 窗口切换/进程/菜单栏 | AppleScript/System Events | Win32 API（PowerShell 或原生模块） | X11 `wmctrl`/`xdotool`、Wayland D-Bus（按环境探测） |
| 文本扩展/快捷键注入 | CGEvent / AppleScript | Frond 已有 win32 分支，补齐 Linux 方式 | `ydotool`/`wtype`/xkb 探测 |
| Hyper Key | hidutil + uiohook | 注册表 Scancode Map / 键盘钩子（需评估权限与重启） | xkb 映射 / keyd 探测 |
| 专注护盾 | 应用屏蔽 | 进程级轮询/拦截（Frond 已有部分） | 窗口/进程级轮询与 wmctrl |
| 文件索引 | FSEvents + @parcel/watcher | ReadDirectoryChangesW / @parcel/watcher | inotify / @parcel/watcher |
| 截图采集 | electron-screenshots | 已验证的 Leaf 链路 | X11/Wayland 能力探测 |
| 系统命令 | 已有 macOS 分支 | 已有部分 win32 分支，补齐缺口 | 明确 Linux 命令适配与不可用项 |

要求：

- 每个能力对外暴露 `capabilities()`，UI 不静默失败；平台确实无法实现时给出明确提示，但计划中按「补齐实现」推进，不把降级当作默认完成。
- 在 Phase 0/1 优先做一次三平台能力可行性 Spike，识别不能落地的能力并回到交互确认，避免后期返工。

## 4. 分阶段实施计划

> 周期为估算人周；可并行工作流在阶段说明中标注。所有阶段均需通过「质量门禁」才允许进入下一阶段。

### Phase 0 · 技术验证 Spike（约 0.5–1 周）

目标：验证「多入口 + 应用级数据库 + Naive UI 统一栈 + Electron 44 原生模块」可行，避免大规模移植后才发现地基问题。

任务：

1. 从 `feat/naive-ui-migration` 拉出 `feat/frond-merge`，确认工作区干净，停止 dev 进程后再切分支。
2. 新增 `leaf-app.db` 与 `DatabaseManager` 最小骨架，建立 `app-migrations/0001_baseline.ts`（只建 `frond_snip_*` 最小表 + `app_pref_preferences`）。
3. 新增 `src/preload/plugin.ts` 入口与 `plugin://` 协议注册骨架；在 `electron.vite.config.ts` 增加 `launcher.html` 渲染入口和 `file-index-worker` 主进程入口。
4. 用 Naive UI 实现一个最小垂直切片：胶囊窗打开 → 搜索并展示 1 个代码片段 → 回车复制；数据读写 `leaf-app.db`。
5. 在 Electron 44 下验证 `better-sqlite3`、`@parcel/watcher`、`uiohook-napi`、`electron-screenshots` 等原生模块 rebuild/加载。
6. 记录 Spike 结论文档与 `docs/DECISIONS.md` 新决策条目（下一可用编号），确认后续依赖清单。

验收：

- `pnpm dev` 主窗口与胶囊窗均可打开，垂直切片在 Windows 实机可用；
- `pnpm typecheck`、`pnpm lint`、`pnpm build`、`pnpm test` 通过；
- `leaf-app.db` 与现有 `library.db` 互不影响，旧 `feat/naive-ui-migration` 分支可直接切回。

### Phase 1 · 基础地基（约 2–3 周）

任务：

1. **依赖统一**：合并 Frond 依赖到 Leaf `package.json`，统一版本（Electron 44、marked、tesseract.js、pinyin-pro、sanitize-html、Playwright/Vitest 等）；移除 Leaf 不再需要的重复包；更新 `pnpm-lock.yaml` 与 `THIRD_PARTY_NOTICES`。
2. **构建配置**：合并 electron-vite main/preload/renderer 入口、别名、worker、多 HTML 入口；统一 Tailwind 3 与 Naive；配置 `plugin://` 协议特权注册。
3. **数据库层**：完成 `appDatabase.ts`、应用域迁移链、`app_pref_preferences`、迁移快照/回滚机制、`DatabaseManager` 启停与库切换对接；禁止跨域 JOIN 的代码审查。
4. **设置与密钥**：统一 `SettingsService`（app/library 两个作用域、key 命名空间、兼容旧偏好读取）；统一 `SecretStore`（`safeStorage` 封装的 AI key/MCP/WebDAV/token）。
5. **窗口/系统**：统一窗口管理器（主窗、胶囊、护盾、截图/贴图、迷你番茄钟、浮动笔记、重模块独立窗）；统一托盘、应用菜单、单实例、文件/URL 协议、深链路由（`leaf://` 为规范）；处理 `leaf://` 与 `frond://` 兼容。
6. **快捷键中心**：统一注册 globalShortcut 与窗口内快捷键；吸收 Frond `hotkeys.ts`/冲突检测；迁移 Leaf `global-shortcuts.json`、`shortcuts.json`、截图快捷键配置。
7. **安全层**：合入 Frond `security/navigationGuard.ts`、权限守卫、`netGuard`/DNS pinning；配置所有新窗口的 `contextIsolation`、`sandbox`、导航白名单与权限白名单；确保 Leaf 密码锁与 MCP token 不受影响。
8. **共享服务收口**：日志、通知、自动更新、AI 设置入口确定唯一 owner 并写适配层。
9. **文档/决策**：新增 D-035（或当时下一个编号）：Frond 功能合并与双域数据架构；更新 `docs/COMPONENTS.md`、`docs/DB_SCHEMA.md` 草案、`docs/BACKLOG.md`。

验收：

- 应用可启动主窗口、胶囊、护盾窗口（占位页即可）；所有现有 Leaf e2e core 通过；
- 应用域和资源库域迁移各自可运行/回滚，旧库不被改动；
- `pnpm typecheck`、`pnpm lint`（含全部检查脚本）、`pnpm build`、`pnpm test`、`pnpm licenses:check` 全绿；
- 安全审查清单通过（窗口 open handler、协议白名单、插件桥权限）。

### Phase 2 · 启动器、命令系统与胶囊（约 3–4 周）

任务：

1. 移植 `shared/commands.ts`、`shared/search.ts`、`shared/fuzzyEngine.ts`、`commandRegistry.ts`、别名、搜索历史、Usage/Frecency，合并 Leaf 现有命令面板（`LibraryCommandPalette.vue`）到统一命令源。
2. 迁移 `src/main/frond/launcher/*`：窗口生命周期、热键、Quicklink、插件调用、链接预览、devPlugins、同步/备份边界；`plugin://` 与 `plugin.ts` 桥接按安全规范接入。
3. 胶囊窗 UI 用 Naive UI + Tailwind 3 + i18n 重做：`LauncherApp.vue`、结果列表、动作面板、详情面板、参数槽、快捷链接表单、空态/历史、外观密度/玻璃效果（按 Leaf tokens 可配置）。
4. 逐页迁移 25 个第一方内联页（`launcher/pages/*`），先做高频主干：focus、snippets、clips、files、settings、ai、notes、reminders、calendar/schedule、shot index；其余按清单补齐：
   - 第一批：`FocusPage`、`SnippetsPage`、`ClipboardPage`、`FilesPage`、`SettingsPage`、`AIChatPage`；
   - 第二批：`SchedulePage`、`NotesPage`、`ReminderPage`、`ShotsIndexPage`、`FormPage`、`PluginListPage`；
   - 第三批：`BrowserTabsPage`、`WindowSwitcherPage`、`KillProcessPage`、`MenuBarPage`、`TrashPage`、`DictionaryPage`、`EmojiPickerPage`、`SystemInfoPage`、`FocusStatsPage`、`McpCallPage` 及参数/快捷链接页。
5. 合并入口：`Alt+Space` 唤起胶囊；Leaf 原有 `Ctrl+Shift+K` 搜索入口统一到命令面板；快捷键冲突检测与设置页联动。
6. 移植 `useCommandSources`、`commandRunner`、图标体系（Remix Icon 与 Leaf 图标映射）、`useAppMenu`/Dock/Tray 命令联动。

验收：

- 胶囊窗在主界面/其它应用失焦/多显示器下行为正确；
- 命令搜索、拼音/首字母、容错、历史、固定结果与 Leaf 原有素材命令一致；
- 25 个内联页全部可打开（尚未迁移数据的页面给出空态/占位并标注所属阶段，但不能白屏/崩）；
- 新旧快捷键无重复注册，冲突有 UI 提示；
- 对应 Frond e2e 中与启动器/命令面板相关 spec 迁移通过。

### Phase 3 · 核心效率模块（约 4–5 周）

按子工作流并行推进，每个模块同时完成 main/repo/IPC/preload/UI/i18n/tests：

1. **代码片段（约 1.5 周）**
   - 表：`frond_snip_*`（app 域）；
   - 功能：多文件夹、编辑器（CodeMirror 5 接入需评估与 Naive 输入组件整合）、FTS/明文搜索、触发词扩展（macOS/Windows/Linux 平台适配）、Espanso 导入、导入导出、回收站、胶囊内搜索与复制。
2. **番茄钟与专注（约 2 周）**
   - 表：`frond_pom_*`；
   - 功能：三模式计时、多项目/任务、统计热力图、白噪音（资源许可检查）、专注护盾（`shield.html`）、迷你悬浮窗（`miniWindow.ts`）、托盘状态、系统通知/快捷键。
3. **剪贴板与笔记/提醒/日历（约 2 周）**
   - 剪贴板历史：保留文件式存储与 AES 加密，接入 OCR（统一 tesseract.js 7）、二维码、Paste-as；避免与 Leaf `ClipboardWatcherService` 双重轮询；
   - 笔记/提醒：`frond_notes` / `frond_reminders`，浮动笔记窗（`floatingNote.ts`）；
   - 日历：`CalendarService` 平台适配器（按 3.5 三平台计划）；提醒触发走统一通知服务。
4. **文件索引/文件搜索与截图索引（约 1.5 周）**
   - 迁移 `fileIndex/` utilityProcess + `file-index-worker` 入口 + FTS5/trigram 索引；文件搜索命令接入启动器；
   - `ShotIndexService` 与 `frond_shot_index` 接入统一截图服务；“粘贴最近截图”。
5. **系统工具（与 Phase 4 协同）**
   - `applications` 应用搜索/启动、窗口切换、进程管理、菜单栏、回收站、词典、Emoji、系统命令、Hyper Key、文本扩展；按平台适配器实现并接入命令源。

验收：

- 各模块单元测试迁移并补齐新增测试；
- 三平台至少完成编译 + 平台能力探测自检；Windows 实机全链路通过；
- 旧 Frond 数据导入映射在本阶段模块表上可回放验证。

### Phase 4 · AI、MCP、自动化与系统集成（约 3–4 周）

任务：

1. **AI 统一**
   - 统一 `AiProviderRegistry` 与 Frond `AIService` 的 Provider 配置、模型列表、Base URL、API Key（`SecretStore`）、用量记录；
   - 迁移 Frond 流式聊天、上下文动作（文本/文件/图片/网页/剪贴板/笔记）、Agent 工具循环、写入/删除逐次审批、`screenAwareness`/Quick AI；
   - 保留 Leaf DeepSeek 打标/视觉/批量处理/本地 CLIP 能力，不复写两套配置页。
2. **MCP**
   - Frond MCP 客户端（stdio/HTTP、工具策略、审批卡、增量确认）迁入 `src/main/frond/services/mcp`；
   - Leaf `ClipServer` MCP 服务端保持独立并继续监听 `127.0.0.1`；
   - 统一 MCP 设置页信息架构：本地服务端（Leaf）与外部客户端（Frond）分区，密钥/审批策略共享。
3. **自动化/脚本/系统**
   - `automation` 定时任务引擎、`scriptCommands`、Quicklink 参数化、Alias/搜索历史；
   - `AIService` 与 Metrics/Crash 上报开关（默认关闭，本地优先）接入 Leaf 隐私设置。
4. **平台适配补齐**
   - 按 3.5 表补齐 Windows/Linux 实现；每个适配器有单测与平台跳过策略，不允许静默空实现；
   - 与 Phase 3 系统工具合并交付。

验收：

- 同一套 Provider 配置在 Leaf AI 与 Frond 聊天/Agent 均生效；
- MCP 外部工具可被启动器搜索并触发审批；Leaf 外部客户端仍可调用本地 MCP 服务端；
- AI/系统相关 Frond e2e 与新增平台单测通过。

### Phase 5 · 启动器插件运行时与 22 个内置插件（约 3–4 周）

任务：

1. 迁移 `src/main/frond/launcher/runtime.ts`、`pluginStore.ts`、`market.ts`、`builtinPlugins.ts`、`devPlugins.ts`、`pluginAutoUpdate.ts`、`pluginSearchIndex.ts`、`pluginContextActions.ts` 等；
2. 新增 preload 插件桥与 `plugin://` 协议白名单；合并安全校验、权限、来源审计、插件 KV（`frond_launcher_docs`）；
3. 将 22 个内置插件目录迁入 `resources/frond-plugins/` 或既有插件发布资源（不放 Leaf `plugins/`，避免与素材插件清单冲突）；实现首次启动自动安装/升级；
4. 移植 CLI/SDK/Raycast 兼容层（`packages/`），评估是否保留 workspace 结构或并入 `scripts/`；
5. 插件中心合并：Leaf 素材插件 / Frond 启动器插件双 Tab；统一「打开目录、刷新、启停、卸载、更新」操作心智；
6. 复用 Leaf 插件安全策略审查（no shell injection、netGuard、下载校验）。

验收：

- 22 个内置插件全部可安装、搜索、打开、执行；声明式 List/动作回调契约通过单测与 e2e；
- 插件崩溃/非法 manifest/越权导航不会影响主应用；
- Leaf 28 个素材插件回归通过，两个插件根目录互不干扰。

### Phase 6 · 数据导入、设置整合与 UI 收尾（约 3–4 周）

任务：

1. **旧 Frond 数据导入向导**
   - 探测/选择旧 `frond.db`（含 `frond-desktop` 路径与旧品牌 userData 路径）；
   - 备份 → 只读导出 → 映射到 `frond_*` 表与应用偏好；迁移剪贴板历史文件、启动器插件目录；跳过废弃表；
   - 冲突策略（跳过/覆盖确认）、进度与结果报告、可重试与失败回滚。
2. **设置页合并**
   - Leaf 设置分类 + Frond 设置分区（启动器/热键、AI、MCP、自动化、指标、崩溃、主题/用户主题、同步/备份、插件）；
   - 统一搜索设置项；删除重复入口（例如两套快捷键配置、两套 AI 配置、两套备份配置）。
3. **UI/主题收尾**
   - 清理所有 Frond 残留 CSS/Tailwind 4 写法与自研 `U*`；
   - 核对亮/暗主题、密度、胶囊玻璃效果、悬浮窗、护盾窗、插件中心在 Leaf tokens 下显示；
   - `docs/COMPONENTS.md`、`docs/SHORTCUTS.md`、`docs/DB_SCHEMA.md`、`CHANGELOG.md` 同步。
4. **i18n 收尾**
   - Frond 全部用户可见文案迁入 `i18n.ts`；检查英文/繁体/日文缺失 key fallback 行为；不允许模板硬编码中文残留（除品牌/专有名词）。

验收：

- 老 Frond 用户库导入后片段/番茄钟/笔记/提醒/设置/插件数据完整；
- 新用户空库启动不报错；切换 Leaf 资源库不影响全局 Frond 数据；
- 视觉验收逐页通过（见第 6 节）。

### Phase 7 · 三平台对齐、全量回归与发布准备（约 2–4 周，可与 Phase 6 部分并行）

任务：

1. 三平台构建与打包验证（Windows NSIS/portable、macOS dmg/zip、Linux AppImage/deb 按现有配置）；
2. 原生模块在 Electron 44 下三平台 rebuild / asarUnpack / 签名前检查；
3. 全量单测、e2e（现有 Leaf 36 specs + 迁移后的 Frond 42 specs 合并分组）、a11y、性能基线（启动/内存/热唤）；
4. 安全复查：协议白名单、插件沙箱、MCP 审批、密钥存储、日志脱敏、导出不含明文密钥；
5. 文档/许可证：`THIRD_PARTY_NOTICES`、`licenses:check`、README、FAQ、用户手册、决策文档、CHANGELOG；
6. 发布前检查 `release:preflight` 等价流程与构建产物冷启动冒烟。

验收：

- 三平台构建通过，核心 e2e 全绿；性能不显著回退（启动/内存有对比记录）；
- 无阻断级已知问题；残余风险登记在 `docs/BACKLOG.md` 并附复现步骤。

## 5. 里程碑与时间估算

> 说明：此前 14–20 周是未包含三平台补齐的基线估算。由于确认「三平台功能对齐」，本计划按更保守口径排期。

| 里程碑 | 内容 | 预计周期（单人串行） | 可并行/提前项 |
| --- | --- | --- | --- |
| M0 | Phase 0 技术验证 Spike | 0.5–1 周 | 可与依赖兼容性验证并行 |
| M1 | Phase 1 基础地基 | 2–3 周 | 依赖合并/构建配置并行 |
| M2 | Phase 2 启动器/胶囊/命令系统 | 3–4 周 | UI 迁移与命令移植并行 |
| M3 | Phase 3 核心效率模块 | 4–5 周 | 片段/番茄钟/剪贴板可分组并行 |
| M4 | Phase 4 AI/MCP/自动化/系统集成 | 3–4 周 | 平台适配器可与 UI 并行 |
| M5 | Phase 5 插件运行时与内置插件 | 3–4 周 | 安全审查贯穿 |
| M6 | Phase 6 数据导入/设置整合/UI 收尾 | 3–4 周 | 导入器可与设置 UI 并行 |
| M7 | Phase 7 三平台对齐/回归/发布 | 2–4 周 | 与 Phase 6 后半叠跑 |
| 合计 |  | **约 21–29 周单人串行；按模块并行约 14–20 周** | 取决于人员并行度与平台适配难度 |

关键路径：Phase 0/1 地基 → 启动器/命令 → 核心模块/插件/UI 迁移 → 数据导入与三平台回归。建议每个阶段结束进行一次可运行的集成验收，而不是最后一次性合体。

## 6. 质量门禁与验收方法

### 6.1 每个阶段最低门禁（遵循 `AGENTS.md`）

```bash
pnpm typecheck
pnpm lint                 # eslint + SFC/源码/文档/IPC/preload 依赖策略检查
pnpm lint:css
pnpm test
pnpm build
```

- 动到主进程/渲染加载链：加跑 `pnpm build`；
- 动到导入/存储/删除链：加跑对应 e2e（`pnpm test:e2e:core` 及新增 Frond e2e 子集）；
- `pnpm licenses:check`：每次依赖增删后运行；
- 新增 IPC 必须登记 `ipc-contract`，否则 `check:ipc` 失败。

### 6.2 新增/迁移测试清单

- 单元测试：`appDatabase` 双域打开/迁移/回滚、表前缀映射、导入器幂等与冲突处理、偏好作用域、密钥加密、快捷键冲突检测、插件桥权限、命令搜索排序、平台能力探测。
- e2e：迁移 Frond 42 个 spec 并按新架构改写；保留 Leaf 36 个 spec；新增跨模块场景：切库后全局数据不变、`Alt+Space` 唤起胶囊、片段复制、番茄钟/护盾、插件中心双 Tab、旧 Frond 数据导入、三平台启动冒烟。
- 视觉验收：遵循既有经验 `verify-visual-pages-after-refactor`，Electron 实机逐页截图核对亮/暗主题、弹层、悬浮窗、胶囊窗、插件中心、设置页。
- 安全验收：外部 URL 仅 http(s)；导航/权限白名单拦截测试；插件恶意路径/越界导航测试；MCP 写操作审批测试；导出包不含明文密钥/日志脱敏。

### 6.3 三平台 CI

- Windows：本机实机跑 dev/build/e2e；GitHub Actions `windows-latest` 跑单测 + build + smoke。
- macOS：CI `macos-latest`（Apple Silicon）跑单测 + build + smoke；关键系统集成需真机/手动验证记录。
- Linux：CI `ubuntu-latest` + xvfb 跑单测 + build + smoke；X11/Wayland 能力差异记录在能力矩阵文档。

## 7. 分支、提交与回滚策略

1. 在 `F:\publish\leaf-library-naive-ui` 新建分支 `feat/frond-merge`；每个阶段可使用临时子分支，通过门禁后合回集成分支。
2. 不触碰主仓 `F:\publish\leaf-library`；不修改 `_archive/`、`scripts/_probes/` 等归档/探针目录的提交纪律；探针放 `scripts/_probes/` 不入库。
3. Commit 沿用 Conventional Commits 中文描述，如 `feat(frond-db): 新增应用域数据库与迁移骨架`；架构/撤功能变更必须先在 `docs/DECISIONS.md` 立条目。
4. 数据安全：任何数据库迁移前自动快照，回到旧分支可直接用旧 `library.db`；`leaf-app.db` 独立于资源库库，回滚时损坏/删除它不影响素材库；导入器只读源 `frond.db`、不改源文件。
5. 功能可回滚：每个阶段契约清晰、避免把 Frond 表和 Leaf 表混写；主进程服务通过领域接口接入，后续可替换/撤下。

## 8. 风险登记与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| UI 重写量低估（25 内联页 + 设置/番茄钟/片段 + 插件中心） | 工期拖延、样式不一致 | 组件映射表 + 逐页验收；共享弹层/表单/列表基座先做；每页纳入截图对比 |
| 三平台能力补齐难度（日历、浏览器标签、窗口管理、Hyper Key） | 无法真正三平台对齐 | Phase 0/1 先做能力可行性 Spike；为每个能力定接口/适配器/明确验收；无法实现项回到交互确认，不默默降级 |
| Electron 44 原生模块 ABI/打包问题 | 启动崩溃、打包失败 | Phase 0 立即验证 `better-sqlite3`、`@parcel/watcher`、`uiohook-napi`、`electron-screenshots`；CI 三平台执行 rebuild/冒烟 |
| 数据库/偏好键冲突造成数据损坏 | 用户数据丢失 | 双域隔离；表/键前缀；迁移快照与回滚；导入器只读备份源；写入前核对；不把 Frond 表写入每个资源库库 |
| 两套插件系统权限边界混乱 | 安全风险（越权文件/命令执行） | 双运行时隔离、独立 manifest/目录/preload 桥；导航白名单、CSP、netGuard、审批；安全测试纳入门禁 |
| 服务同名冲突（日志/通知/更新/托盘/快捷键） | 重复托盘/重复弹窗/快捷键冲突 | Phase 1 先做 owner 矩阵；单例服务统一；快捷键中心冲突检测；启动日志检查无重复注册 |
| 双监听/双索引造成 CPU/IO 上升 | 性能退化 | 剪贴板共享监听源；文件索引保持 utilityProcess；性能基线对比启动耗时/内存 |
| 文档漂移与历史死代码误导 | 方案/测试错误 | 只以代码和实测为准；迁移前冻结功能清单；更新 DB_SCHEMA/COMPONENTS/DECISIONS/CHANGELOG |
| 依赖/许可证膨胀 | 打包体积、合规失败 | 依赖合并逐项评审；`pnpm licenses:check`；移除重复版本；生成/更新 THIRD_PARTY_NOTICES |
| 旧 Frond 数据导入不可逆 | 用户数据损失 | 导入前备份原库；事务+幂等；冲突不静默覆盖；保留旧目录原样；回滚文档 |

## 9. 计划审批后的第一批动作

确认本计划后，从 Phase 0 开始：

1. 停止当前 dev 进程，检查 worktree 状态，切新分支 `feat/frond-merge`；
2. 落地最小 `leaf-app.db` + `DatabaseManager` + 首条迁移，保持 Leaf `library.db` 原样；
3. 搭建 `launcher.html` 入口与最小胶囊垂直切片（代码片段），用 Naive UI 实现；
4. 验证 Electron 44 原生模块与 `pnpm typecheck/lint/test/build` 门禁；
5. 产出 Spike 结论与决策文档，再进入 Phase 1 地基开发。