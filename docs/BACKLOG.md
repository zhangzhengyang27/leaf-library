# Leaf 素材库 · 前瞻 Backlog

> 建于 2026-09-25（治理评审之后），**09-26 按「对照 HEAD 逐条核验 + Eagle 4.0.0 实包清点」重排**；
> **2026-12-22 再对账**：按《全面整改登记册-2026-12》与 HEAD 复核，已落地项回勾，仅保留真实未完成/待拍板项。
> 本文件接管「接下来做什么」：每项带优先级与状态，完成即勾掉并可择要移入 CHANGELOG；
> 轮次式过程记录留在《素材库待办清单.md》，决策依据进 `docs/DECISIONS.md`（D-0xx）。
> 三个大件各带实施计划：`docs/plans/`（标注消费端 / 智能夹形状 / AI 看图工作流）。
> Eagle 侧清点的一手材料已归档本地 `references/eagle/`（2026-09-27 起不入库，D-026；解包方法见记忆库）。

## P1 · 大件（各带实施计划，开工前先立决策条目）

- [x] **Frond 全功能合并（D-035）** — 已落地：Phase 0/1 地基 + 核心效率模块（应用域 `leaf-app.db`、片段/番茄钟/笔记/提醒、胶囊启动器 `Alt+Space`、旧 Frond 数据导入、设置「效率模块」页签、专注护盾占位窗 `shield.html`）；Phase 2 部分（启动器 25 个内联页注册表与统一内联页容器：系统信息/片段/笔记/提醒/专注统计/插件清单可用，其余带阶段标注不白屏；启动器 `>` 模块搜索接入子序列 + 中文全拼/首字母模糊匹配）。Phase 3 部分：剪贴板历史（文件式 AES 加密存储 + 搜索/置顶/去重，启动器「剪贴板历史」页可用；暂不新增轮询器避免与 Leaf ClipboardWatcher 双监听）与本地文件索引（目录递归 + 跳过噪音目录 + 包含/子序列打分，启动器「文件搜索」页可选择目录、搜索并打开文件；十万级目录后续换 utilityProcess + FTS5）。Phase 5 起步：启动器插件运行时（`resources/frond-plugins` 22 个内置插件、`PluginRegistryService` 注册表与启停/偏好/KV、`PluginWindowManager` 沙箱窗口、`plugin://` 协议 + CSP、`src/preload/plugin.ts` 注入 `window.launcherApi`、声明式列表/搜索框/复制与 `frond:plugapi:*` 权限校验；启动器「插件」内联页读取真实清单并打开插件）。Phase 3 起步：片段导入导出（`SnippetTransferService` JSON 导出/幂等导入 + `EspansoImportService` Espanso match YAML 解析与变量映射，依赖 `yaml` ^2.9.1；IPC `frond:snippets:exportAll/importFile/importEspanso`；代码片段页三个导入导出按钮）、启动器空态「最近片段」面板（`↓` 展开、点击复制）与浮动笔记窗（`note.html` + `FloatingNoteWindowManager`，每个笔记一个无边框置顶小窗，编辑防抖自动保存，`Esc` 关闭，主窗口笔记页「浮动窗」入口）。启动器第二批内联页：Emoji 选择（`src/shared/frond/emojiData.ts` 203 条中英文关键词数据集，点击复制）、日程（提醒列表时间排序 + 过期/今天/即将 + 一键完成）、快捷链接（默认 6 个搜索模板 + `frond.quicklinks` 自定义；新增 `frond:launcher:openExternal` 仅允许 http/https）；同时修正 `findMainAppWindow` 定位逻辑，排除 launcher/shield/note/plugin 窗口，避免辅助窗被误当作主窗。旧 Frond 导入增强：候选目录补充 `frond-desktop`/`Frond-Desktop`/`frond-desktop-app`；新增剪贴板历史文件迁移（源目录 `.frond-key` 解密 → `ClipboardHistoryStore.importEntries` 按当前密钥重加密、去重、保留置顶与时间；报告新增 `clipboardEntries`/`warnings`）。剪贴板历史自动捕获：`ClipboardWatcherService` 增加可注入 `ClipboardHistorySink` 与 `refresh()`，与素材自动导入共用同一轮询器；`clipboardWatch.ts` 注入历史接收器，默认开启（偏好 `frond.clipboardHistory.enabled`）；新增 IPC `frond:clipboard:getCaptureEnabled/setCaptureEnabled` 与设置页开关；仅捕获文本/链接，素材导入仍受原 `clipboard:watch` 开关控制。截图索引接入：`ShotIndexService` 扫描资源库 `screenshots/` 与系统 `Leaf Screenshots` 目录登记 `frond_shot_index`（不复制文件）；`ScreenshotService` 在截图入库与贴图保存时调用 `indexFile()` 即时登记；IPC `frond:shots:{sync,search,latest,stats,open,reveal}`（open/reveal 仅允许已索引路径）；启动器「截图索引」内联页转 ready。OCR 回填已接入：`src/main/frond/services/OcrService.ts` 复用 Leaf `ocrService.recognizeImageBuffer`（tesseract.js 离线引擎）批量回填 `frond_shot_index` 待识别条目（每批最多 20，文本截断 20000 字，失败标记 failed），IPC `frond:shots:ocrPending`，「截图索引」内联页提供「回填 OCR」动作。AI 统一服务：`src/main/frond/services/AIService.ts` 直接复用 Leaf `getTextProviderConfig` + `deepseekClient.chat`（不新建第二套 Provider/Key），`frond:ai:status/ask` IPC，启动器「AI 对话」内联页转 ready 支持单轮问答/复制/未配置引导。词典/搜索历史：`DictionaryService`（dictionaryapi.dev 免费英文释义，8 秒超时、只回传精简字段；macOS `dict://`、其它平台在线词典页）与 IPC `frond:dictionary:{query,open}`；搜索历史存应用域偏好 `frond.searchHistory`（最多 20 条，去重提前），IPC `frond:searchHistory:{get,add,clear}`；命令面板空输入置顶最近 5 条、任意文本提供「搜索素材」兜底项，执行搜索时写入历史；启动器「词典」内联页转 ready。Phase 4 部分：MCP 外部客户端迁入（`src/main/frond/services/mcp`：stdio/HTTP、`mcp.servers` 配置清洗、连接差分确认、工具清单缓存；IPC `mcp:overview/setServers/connect/stop/callTool/toolCommands/runTool`；设置 › MCP 工具页签；启动器「MCP 工具调用」内联页支持参数 `name=value` 执行并回显；退出时停止全部 MCP 子进程）。插件中心双 Tab 与插件命令根搜索：`PluginCenterModal` 新增「素材插件 / 启动器插件」切换（默认素材插件；启动器 Tab 支持搜索、全部/已启用/已停用筛选、启停、打开、详情与命令清单逐命令打开、刷新清单、打开插件目录；停用活动插件时关闭其实例窗口）；`pluginCenterModel.ts` 抽出 `filterLauncherPlugins` / `describeLauncherPermissions`；IPC 新增 `frond:plugins:openDir`、`frond:plugins:list` 支持 force；`src/shared/frond/pluginCommands.ts` 投影已启用插件命令，启动器普通搜索与 `>` 模式均合并模糊匹配并直接打开对应命令。启动器命令别名与常用排序：`AliasService`（应用域偏好 `aliases`，单命令最多 8 个别名）与 IPC `frond:aliases:{getAll,set,remove}`；`UsageRepository` 接入 IPC `frond:usage:{stats,record,recent}`；`launcherRanking.ts` 实现别名精确/模糊命中 + 频次×新近 frecency 加权（对齐 Frond `useUsageBoost`）；启动器普通搜索合并模块/内联页/插件命令并记录使用，设置 › 效率模块新增「命令别名」管理区块。截图索引增强：`parseShotQuery` 支持 `name:`/`text:`/`date:today|yesterday|"last week"` 查询语法并接入 `ShotIndexService.search`；新增 `frond:shots:copyLatest`（最新截图转 PNG 写入系统剪贴板），启动器模块、命令面板与截图索引内联页均可触发「复制最近截图」。MCP 工具审批策略：`resolveMcpToolPolicy`（显式工具 > 默认 > annotations；破坏性工具强制 ask）接入 `mcpToolCommands` 与 `runMcpTool`，`ask` 走系统模态确认、`disable` 隐藏并拒绝；设置 › MCP 工具支持每个服务器编辑「工具策略 JSON」。启动器动作/详情面板与快捷链接管理：`LauncherActionPanel.vue` / `LauncherDetailPanel.vue`（`Tab` 动作面板：执行/复制片段、查看详情、复制标题、复制标识；`Shift+Enter` 详情面板展示模块命令/内联页/插件/片段的元数据与片段预览；`Esc` 返回）；启动器空态合并最近搜索（`frond.searchHistory`）并在执行搜索行时记录；`src/shared/frond/quicklinks.ts` 抽离 `parseQuickLinks` / `addQuickLink`（含单测），设置 › 效率模块新增「快捷链接」增删管理，启动器快捷链接页复用同一解析。MCP 工具进启动器根搜索：`src/shared/frond/mcpCommands.ts`（key/搜索文本/副标题/参数摘要/必填校验/值清洗 + 单测），启动器普通搜索与 `>` 模式合并已缓存 MCP 工具（ASCII 工具名前缀命中置顶），`LauncherMcpToolPanel.vue` 按 schema 渲染参数表单、必填校验、审批提示（`ask` 显示「执行前需系统确认」与「确认并执行」）、执行结果回显与复制；`Shift+Enter` 详情展示服务器/参数/审批策略。番茄钟迷你悬浮窗/托盘状态/护盾完整策略：`PomodoroRuntimeService` 接收渲染层快照并在主进程独立倒计时（`frond:pomodoro:{runtimeSnapshot,syncRuntime,runtimeReady,runtimeUnready,runtimeCommand,focusMain}` 与排队命令）；`MiniTimerWindowManager` + `mini-timer.html` / `MiniTimerApp.vue`（256×150 透明置顶可拖动小窗，圆环进度/倒计时/暂停继续/跳过/关闭，`miniShow/miniHide/miniToggle/miniIsVisible`）；托盘展示运行态两行与开始/暂停、跳过、重置、打开番茄钟、迷你窗与护盾开关，`findMainAppWindow` 排除 `mini-timer.html`；护盾：`focusShield.ts` 纯逻辑 + `FocusShieldService`（应用域偏好 `frond.focusShield.config`、2s 轮询、Windows 缓存 DLL 取前台进程、macOS 网站 URL 与 hide/quit 真拦截、放行 60 秒）与 `ShieldWindowManager`/`ShieldApp.vue` 命中详情遮罩，番茄钟设置新增专注护盾区块；新增单测 `pomodoroRuntime.test.ts` / `focusShield.test.ts` 与真机探针 `frond-pomodoro-shield-probe.mjs`；④a 日历已落地：`frond_calendar_events` 迁移 + `CalendarEventRepository` + `CalendarService`（本地 Provider 跨平台 + macOS EventKit JXA 查询/写入，会议链接提取与自动入会 watcher）+ `frond:calendar:*` IPC/preload + `/calendar` 月视图页（创建/编辑/删除/详情/自动入会开关/系统日历授权）+ 启动器「日程」内联页合并日历事件与提醒，新增单测 `calendar.test.ts` / `CalendarService.test.ts` 与真机探针 `frond-calendar-probe.mjs`。④b 自动化/脚本已落地：`src/shared/frond/{cron,automation,automationRules,scriptCommands}.ts`、`AutomationService`（应用域偏好持久化、30s 心跳调度、ai/aiDigest/copyText/openUrl/app/system/plugin 动作）、`ScriptCommandsService`（`userData/scripts` 下 `.sh/.ps1` 扫描、路径校验与 30s 超时运行、输出截断 8KB）、`src/main/frond/services/automation/digest.ts` 本地/AI 简报、IPC `frond:automation:*` 与 `frond:scripts:*`、设置 › 效率模块「定时任务 + 脚本命令」面板，以及启动器普通搜索/`>` 模式脚本命令回车运行；新增单测 `automation.test.ts` / `ScriptCommandsService.test.ts` 与真机探针 `frond-automation-probe.mjs`。④c 完整插件运行时已落地：插件安装根迁到 `userData/launcher-plugins`（首次播种 22 个内置插件、更新覆盖保留状态、卸载不复活、`.installed.json` 元数据与 `audit.jsonl`）、`pluginProtocol` 声明式列表/表单/搜索/偏好/上下文动作清洗、`ZipExtract` 安全解包、`PluginMarketService`（内置 + 可选 HTTPS 远程索引、SHA-256 校验、更新检查与新增权限拦截、自动检查）、`PluginDevService`（开发目录登记与文件监听热重载）、`PluginWindowManager`（无界面 action 命令、开发服务器白名单导航）、`frond:plugins:{market,dev}/*` 与 `frond:plugapi:*` 扩展、`PluginCenterModal` 导入/更新/卸载/开发按钮、`LauncherApp` 插件可搜索条目根搜索，以及真机探针 `frond-plugin-runtime-probe.mjs`（含 currency React 视图、导入目录/zip、偏好、定时、后台命令、市场、开发热重载、插件中心与卸载）。⑤ 导入向导增强与三平台打包回归已落地：`FrondImportService` 支持跳过/覆盖同名冲突策略、进度回调与 dryRun 不备份、备份失败 fail-closed、旧品牌目录（`leaf-desktop`/`Leaf`）探测与旧 `launcher-plugins` 目录迁移（保留启停、跳过内置、warnings 不中断）；`SettingsFrondTab` 增加冲突策略单选、进度条、报告剪贴板/插件/备份路径/警告与覆盖二次确认；单测覆盖覆盖导入/备份失败/旧插件迁移，真机探针 `frond-import-probe.mjs` 走通设置页试运行→跳过导入→覆盖导入。打包回归：`src/main/index.ts` 冷启动即调用 `pluginRegistryService.list(true)` 播种内置插件（修复打包版首启未播种），Windows NSIS/portable 在干净 userData 实测 22 插件/index/audit 生成，Linux `electron-builder --linux --dir --x64` 产物与 asar 断言通过；`ci.yml` 打包检查新增 `out/main/index.js` 与 extraResources 断言，`release.yml` 新增 `linux-x64` 发布任务并拆分 macOS 条件，`docs/RELEASE_SIGNING.md` 同步。⑥ 三平台系统工具内联页已落地：`src/shared/frond/systemTools.ts` 提供窗口 id/occurrence、进程解析与保护判定、菜单栏解析与 AppleScript 构造、CDP 目标与 tabId 校验、Linux `.trashinfo` 解析等纯逻辑；主进程 `services/system/*` 实现 `BrowserTabsService`（macOS AppleScript + Windows/Linux CDP 自动发现/回退端口与明确未开启提示）、`WindowSwitcherService`（Windows `win32Tools` 辅助 exe / macOS System Events / Linux wmctrl）、`ProcessService`（两平台解析、二次确认所需 protected 标记与 fail-closed kill）、`MenuBarService`（macOS 菜单遍历 + Windows 经典 Win32 菜单 `WM_COMMAND` + 前台快照 `ForegroundTracker`、Linux 明确提示）、`TrashService`（三平台列出/恢复/删除/清空/打开）；IPC `frond:system:*` 与 preload `api.frond.system` 接线，启动器五个内联页由占位升为可用。单测 `systemTools.test.ts` 11 例；真机探针 `frond-system-tools-probe.mjs` 通过（假 CDP 标签读取与激活、无 CDP 提示、拉起记事本枚举/激活/前台快照/菜单 22 项/触发查找、进程列表与结束自建子进程、pid 4 拒绝、临时文件回收→恢复→删除、五个启动器页 UI 渲染与截图）。⑦ 启动器内联页收尾已落地：`src/shared/frond/calendarGrid.ts`（42 格月视图/本地日聚合/月切换）与 `inlineForm.ts`（5 类表单草稿校验、本地日期时间解析拒绝溢出日期）及 `launcherRoutes.ts`（白名单路径 + 可选 query，拒绝路径穿越/协议相对地址），单测 `inlineHelpers.test.ts` 13 例；新增 `src/renderer/src/launcher/inline/{QuickSettingsInline,CapsuleSettingsInline,CalendarInline,FormInline}.vue` 并由 `LauncherInlinePage.vue` 分发（`openPage` 事件 + `:key` 切页重置）：偏好设置（主题循环、剪贴板自动记录、失焦收起与设置深链）、胶囊外观（尺寸说明、失焦收起/托盘开关、启动器快捷键与快捷键设置深链）、日历（42 格月视图、提醒与本地/系统日程、完成切换、＋新建进表单）、表单（片段/提醒/笔记/日程/快捷链接创建、校验回显、Ctrl/⌘+Enter 提交）；`frond:launcher:openRoute` 改用共享白名单，修复 `/settings?tab=*` 深链被拒与失败时提前收起页面；真机探针 `frond-inline-pages-probe.mjs` 通过（路由、主题/剪贴板/失焦开关往返、快捷键深链、日历切月与提醒完成恢复、五类表单落库与校验报错）并截图。⑧ 应用搜索/启动与系统命令已落地：`src/shared/frond/applications.ts`（启动扩展名校验、Windows 噪声过滤、Linux `.desktop` 解析、条目去重与 IPC 脏数据清洗）与 `systemCommands.ts`（16 条命令元数据、音量档位白名单、三平台 id、媒体键 data1 编码）及单测 `applicationsCommands.test.ts` 12 例；`ApplicationsService` 三平台扫描（Windows 开始菜单+Program Files、macOS 应用目录+Info.plist 显示名、Linux `.desktop`）+ 24px 图标 + `applications-cache-v1.json` 24h 缓存与 `launchApplicationPath` 安全校验；`SystemCommandsService` 三平台执行 16 条系统命令（锁屏/睡眠/屏保/重启/关机/清空回收站/静音切换/显示桌面/媒体控制/音量五档），Linux 缺失工具给出明确提示，全部 `execFile` 参数数组无 shell；IPC `frond:applications:{list,refresh,launch}`、`frond:systemCommands:{ids,run}` 与 preload/类型接入；启动器根搜索与 `>` 模式新增「应用」「系统」结果行；真机探针 `frond-apps-syscmd-probe.mjs` 通过（126 应用缓存与刷新、启动路径校验与临时 exe 实启、16 命令 id/非法 id、显示桌面恢复、根搜索与命令模式）并截图。⑨ 剪贴板增强已落地（图片条目落盘/去重/缩略图与清理、HTML/RTF Paste-as 加密存储与回写、Tesseract 离线 OCR 队列与搜索、jsQR 二维码解码、`ClipboardInline.vue` 专用内联页、三平台粘贴直达，真机探针 `frond-clipboard-probe.mjs` 通过）；⑩ 番茄钟统计与声景白噪音已落地（`PomodoroStatsPanel.vue` 接入最近 7 天趋势 / 项目分布 / 7×24 热力图，`pomodoroStats.ts` 纯函数 + 3 例单测，`useSoundscapes.ts` WebAudio 零资源合成 5 种声景 + 音量/停止，真机探针 `frond-pomodoro-stats-probe.mjs` 通过并截图）；⑪ 代码片段 CodeMirror 5 编辑器已落地（`SnippetCodeEditor.vue` + `snippetEditorLanguage.ts` 多语言模式/行号/括号匹配/自动闭合与亮暗主题 token 配色，富文本块保留文本框，`codemirror@^5.65.21` 依赖与许可证清单已更新，单测 3 例 + 探针 `frond-snippet-editor-probe.mjs` 通过）。⑫ 文件索引升级 utilityProcess + FTS5 trigram 已落地（`src/main/frond/fileIndex/{engine,protocol}.ts` + `workers/fileIndexWorker.ts` 独立 utilityProcess，`<userData>/frond-file-index.sqlite` 主表 + FTS5 trigram 外部内容表并迁移旧 `frond-file-index.json`，上限 20 万项/深度 12，短查询与子序列全表兜底；`FileIndexService` 改为主进程 RPC 客户端 5 次退避重启降级，多入口构建与 `asarUnpack` 已配；单测 7 例 + 探针 `frond-file-index-probe.mjs` 通过）。⑬ 文本扩展与 Hyper Key 已落地（`uiohook-napi@^1.5.5` 惰性全局按键钩子仅在启用且存在触发词时订阅，触发词+分隔符展开片段并支持日期/时间/剪贴板/光标/动态参数模板与三平台直敲/剪贴板粘贴注入；Hyper Key 仅 macOS 支持 hidutil Caps Lock→F18 重映射与快按行为；设置页效率模块新增两区块，IPC/preload 接线，`asarUnpack` 解包原生模块，12 例单测 + `frond-expansion-probe.mjs`（含打包版）通过）。⑭ AI 主窗口 `/ai` 对话与 Agent 工具审批已落地（`src/shared/frond/aiChat.ts` + `AiChatService`/`AiAgentService` + `services/ai/{client,tools}.ts` + `utils/screenAwareness.ts`：复用 Leaf 现有文本 Provider 配置/Key/预算/仅本地开关，`frond:aiChat:*` IPC 与独立事件通道；多轮流式聊天、会话本地持久化、停止生成、5 个快捷动作、剪贴板/笔记/前台窗口上下文、Agent 7 个本地工具只读自动执行与写操作/读剪贴板逐次审批（允许一次/拒绝、2 分钟超时拒绝）、非 macOS 明确 unsupported；21 例单测 + `frond-ai-chat-probe.mjs` 真机全链路通过）。⑮ 插件开发 CLI/SDK 与 Raycast 兼容层已落地（`packages/` workspace 三包迁入、`pnpm plugin` / `pnpm build:packages`、Vitest 全局 setup 自动构建并纳入 51 例单测、`docs/PLUGIN_DEVELOPMENT.md` 兼容契约、CLI 冒烟通过）。⑯ Phase 4/6/7 收尾已落地：MCP 设置双分区（本地服务端 `SettingsMcpLocalSection` + 外部客户端）与剪藏页去重、上报/诊断入口收口到隐私与数据页、设置项级全页搜索索引（24 条）、i18n 缺失回退简中测试、本轮安全复查文档 `docs/安全复查-2026-12-Frond合并.md`、`e2e/frond-merge.spec.mjs` 3 例；外部 MCP `env/headers` 改 `safeStorage` 加密落盘（`enc:v1:`，兼容旧明文）。门禁实测：`lint` / `lint:css` / `typecheck` / `test`（279 files、1719 passed）/ `build` / `test:e2e:smoke`（8 例）/ `test:a11y`（2 例）/ `frond-merge.spec.mjs`（3 例）/ `licenses:check` / `check:docs` / `check:ipc` / `check:deps` / `check:light` / `check:sfc` / `check:source` / `check:worktree` 全通过。残余项：macOS/Linux 真机回归、无密钥环环境降级明文、插件权限运行时逐项强制、插件市场官方远程索引 URL 未定；多语言 i18n 迁移已由 D-040 明确不做。2026-12-22 补测：全量 `pnpm test:e2e` 69 passed / 12 skipped；性能基线与 Windows 发布前复验分别见 `docs/性能基线-2026-12-Frond合并.md`、`docs/发布前复验-2026-12-Frond合并.md`（本机签名证书未配置，产物 `NotSigned`）。

- [x] **标注消费端全链** — ✅ 2026-09-26 四期落地（`b7e94e8`/`ebe9cd5`/`f8efd59`）：预览框选圈注、
  音视频时间点笔记、卡片徽标（「标注数」开关）、有/无标注筛选维下推 SQL。留白进计划文档：
  检查器↔overlay 选中联动、标注文本进 FTS（评估缓做，独立 `photo_annotations_fts` 方案留档）、
  全链 e2e 验收。计划：`docs/plans/标注消费端-实施计划.md`。
- [x] **AI 看图工作流** — 计划：`docs/plans/AI看图工作流-实施计划.md`。定性（09-26 Eagle 实包核验）：
  **Eagle 也没有内置看图**——官方路径是 MCP 插件把库交给外部 AI 客户端。Leaf 的 MCP 已补
  `leaf_get_image`（原图/缩略图 image content，D-024/E-09）；内置视觉打标 M3 已落地（`efb2105`，
  OpenAI 兼容 + DeepSeek 预设）；语义搜索轴 Leaf 已追平。真模型手测需用户 Key（不计入代码未完成）。
- [x] **智能夹形状升级** — 计划：`docs/plans/智能夹形状-实施计划.md`。D-022 已立项；M1+M2 ✅ 2026-09-26
  （`1305666`：嵌套条件组 + 组级取反，深度≤8/节点≤300 双闸，v1 逐字节兼容，编辑器组容器 UI）；
  M3 ✅ 2026-09-26（D-023 裁决正则走 UDF 下推 + 补齐 12 缺口算子含编辑器）；剩可选 M4（嵌套夹，
  D-022 明确缓做，不阻塞验收）。
- [ ] **发布前真机人工验收**：无法自动化/当前会话受限的矩阵项——Windows 干净环境 NSIS 安装/卸载、
  macOS dmg 与 Linux 真机回归、多屏/混合 DPI/HDR 截图（C-11）、拖出到微信/Figma/资源管理器（B-24）、
  外部 AI 工具真实模型手测、真实多显示器/硬件样本；其余既有自动化项见整改登记册与 e2e 电池。
- [x] **真库 5,001 条断链最终处置** — ✅ 2026-09-27：用户拍板；逐条复核后软删进回收站（可还原），
  活跃素材 5,188 → 187；DB 备份 leaf.db-backup-20260927-104001；如需彻底清除再清空回收站。
- [ ] **打包态全链路验证**：Windows 已于 2026-12-22 完成 `pnpm build:win`（NSIS/portable/校验和/未签名口径）、
  打包产物冷启动、preload IPC、`uiohook-napi` 与文件索引探针（`docs/发布前复验-2026-12-Frond合并.md`）；
  **剩余**：干净环境真装 NSIS/卸载与 `leaf://` 协议联动、macOS dmg 真机、正式签名凭据产物（当前 `NotSigned`）。

## 下一批 · 边界项收口（2026-12-22 排期）

> 用户 2026-12-22 拍板将四项剩余边界排入下一批。建议顺序：**N1 Meshopt → N2 CAD（先决策）→ N3 macOS 真机 → N4 Linux 桌面真机**；N3/N4 依赖对应平台真机或带图形会话的 CI，当前 Windows 会话只能先备检查表/探针。N2 动依赖/格式白名单前必须先立新决策；所有代码项按 `AGENTS.md` 过门禁后提交。

- [ ] **N1 · Meshopt 压缩 glb 解码与探针**（Windows 可完成，无外部依赖）
  - 范围：`Model3DPreview.vue` 的 glb/gltf 分支动态 import `three/examples/jsm/libs/meshopt_decoder.module.js` 的 `MeshoptDecoder`，在现有 `DRACOLoader` 之外调用 `loader.setMeshoptDecoder(MeshoptDecoder)`，支持 `EXT_meshopt_compression`，与 Draco 可并存；decoder 随 three 懒加载分包输出，不新增协议，不引入新 npm 包（已确认 `node_modules/three/examples/jsm/libs/meshopt_decoder.module.js` 存在）。
  - 验证：用 `@gltf-transform/cli optimize --compress meshopt` 或 `gltfpack` 生成小样本（沿用 4 顶点/2 三角面/棋盘贴图），加入 `scripts/_probes/t51b-samples.mjs` 与 `t51b-model3d-probe.mjs`，断言 stats、`data-textured="true"`、`consoleErrors=[]`；打包版 `t51c-packaged-model3d-probe.mjs` 复跑确认 asar 内 decoder 资源可加载。
  - 文档：更新本文件 3D 条目、`docs/DECISIONS.md` D-043 风险约束、`CHANGELOG.md`（用户可感知）；核对 `THIRD_PARTY_NOTICES.md`（three 自带 decoder，MIT）。
  - 验收：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿；探针日志/截图留存；提交。

- [ ] **N2 · CAD 格式预览：选型决策 + 最小 PoC**（**先决策后开工**）
  - 背景：D-043 现明确不内置 OCCT/Rhino3dm/IFC 等重型 CAD 内核，`docs/ROADMAP.md` 与竞品分析也将 3D/CAD 内核列为不做；本项排入下一批不等于直接引入，需先立 **Decision-044** 修订 D-043 的格式边界并确认许可证/包体取舍。
  - 候选评估（先做限于 `scripts/_probes/` 的 spike，不合主干）：
    - STEP / IGES / BREP：`occt-import-js`（OpenCascade WASM；官方 `kovacsv/occt-import-js@0.0.23` 或维护版 `@sunbox/occt-import-js@0.0.28`，LGPL-2.1 + OCCT exception，需评估 LGPL 合规、源码/声明提供方式；WASM 约 7–10MB，必须按需懒加载）。
    - DXF：轻量 JS 解析器（MIT 的 `dxf-parser` / `three-dxf` 一类方案），只读 2D/3D 线框与基础实体。
    - DWG：不内置（无合规开源内核，依赖 ODA 商业许可），保持外部应用打开并在 UI 明示。
    - IFC / SKP / RVT：本批不纳入，按需另立。
  - PoC 验收：真实 STEP、IGES、DXF 小样本解析为三角网格，走 `Model3DPreview` 统一渲染/统计/错误卡；记录 WASM 体积、首次加载/解析耗时、内存与大文件上限（沿用 200MB 并评估 Worker 隔离/解析超时，避免卡渲染进程）；无 shell/网络访问，失败清晰降级到「用系统应用打开」。
  - **需用户拍板**：① 首发格式范围（推荐 STEP+IGES+DXF；DWG 不做）；② 是否接受 LGPL-2.1 WASM 依赖及声明方式（或不做内核、仅外部打开）；③ 是否接受 WASM 懒加载资源增量（估算 +8～15MB，不进首屏）。决策前不改现有 3D 格式白名单。
  - 验收（决策通过后）：D-044 落档；`src/shared/model3d.ts` 白名单/标签/提示、`Model3DPreview.vue` 懒加载解析、单测与探针、`THIRD_PARTY_NOTICES.md`/`docs/第三方依赖许可证.md`、`pnpm licenses:check`、`pnpm build` 全通过；不支持格式保持明确提示。

- [ ] **N3 · macOS 钥匙串 / Touch ID 真机回归**（需 macOS + Touch ID 真机；当前 Windows 无法执行）
  - 范围：
    - Keychain（`safeStorage`）：干净 userData 确认 `isEncryptionAvailable()===true`；AI Provider Key、剪藏/MCP token、外部 MCP `env`/`headers`（`enc:v1:`）与自动备份 `.leafbak` 加密落盘，重启后解密可用；验证 Keychain 拒绝/损坏密文 fail-safe 与无密钥环降级提示（口径与安全复查一致）。
    - Touch ID：密码锁 + 开启 Touch ID 的 Mac 上验证锁屏指纹按钮、`systemPreferences.promptTouchID` 成功仅解锁会话（不存/不回读明文密码）、取消/失败/合盖/无硬件时结构化错误并回退密码、设/改/移除密码自动清开关；检查打包签名、Info.plist 权限描述与 macOS dmg 冷启动。
  - 交付：macOS 真机探针（`scripts/_probes/` 新增或 `docs/真机回归-macOS.md` 检查表）+ 截图/日志；修复缺陷并提交；更新 `docs/安全复查-2026-12-Frond合并.md`、本文件、`CHANGELOG.md`。
  - 验收：以上两项全部通过并记录 macOS 版本/芯片/签名方式；现有 Windows 降级契约单测/探针不回归；`pnpm lint`/`typecheck`/`test` 绿。
  - 前置：可访问一台带 Touch ID 的 Mac（Apple Silicon/Intel 均可）与可运行的 macOS 构建；暂无设备时保持阻塞，仅先补检查表/探针脚本。

- [ ] **N4 · Linux 桌面工具真机回归与补齐**（需 Linux 图形桌面；当前 Windows 无法执行）
  - 范围：在 Ubuntu 22.04/24.04 桌面（X11 为主，Wayland GNOME 作补充矩阵）运行 Linux 打包产物，逐项验证：应用扫描/启动（`.desktop`）、窗口切换（`wmctrl` 与缺失提示）、进程管理（`ps`/保护进程拒绝）、浏览器标签（CDP）、回收站（freedesktop `.trashinfo` 列表/恢复/删除/清空）、系统命令（`pactl`/`playerctl`/`xdotool` 及缺失工具提示）、剪贴板粘贴直达/OCR、文本扩展（`uiohook-napi` + `xdotool`）、专注护盾、文件索引、`safeStorage`（`gnome-libsecret`/`kwallet` 可用与不可用降级）、托盘/迷你番茄钟/全局快捷键。
  - 已知缺口：`MenuBarService` 在 Linux 当前明确返回不支持（依赖 AT-SPI/桌面全局菜单）；`ForegroundTracker` 依赖 `xdotool`，Wayland 下静默跳过；Wayland 对 `wmctrl`/`xdotool` 的限制需在 UI/文档明确提示。是否实现 Linux 菜单栏（AT-SPI/DBus）或继续标注不支持，待真机 PoC 后拍板（若扩展实现另立决策）。
  - 交付：Linux 真机检查表/探针（`docs/真机回归-Linux.md` + `scripts/_probes/`）；修复 Linux 专项缺陷（命令参数、路径、权限、工具缺失提示）；更新安全复查与本文件；打包产物冒烟记录。
  - 验收：X11 桌面核心工具链路通过并有截图/日志；Wayland 下明确记录支持/降级边界；`pnpm lint`/`typecheck`/`test` 绿；打包产物可启动。
  - 前置：可访问 Linux 图形桌面环境（虚拟机/真机/带桌面会话的 runner，可安装 `wmctrl`、`xdotool`、`pulseaudio-utils`/`playerctl`、`gnome-keyring`/`kwallet` 等）。

## P2 · 排期但别丢

- [x] **图标/插画去 Eagle 化（开源收尾）**：已按 D-026 以 Lucide 183 枚开源图标替换并恢复入库；Eagle
  素材归档 `references/eagle/` 仅本地不入库，fresh clone 不再依赖；插件中心空态插画与状态点为原创 SVG。

- [x] **Dockerfile 无点文件名不命中格式预览**：已改为 `previewFormatExtOf`（`assetTypes.ts`）
  按 basename 白名单归一：`Dockerfile`/`Dockerfile.dev`/`*.dockerfile`/`Containerfile` → `dockerfile`；
  `.env`/`.env.*` → `env`；`Makefile`/`Justfile`/`Gemfile` 等 → 同名小写；`PhotoPreview.fileExt` 改用该函数。
  4 例单测（`previewFormat.test.ts`）。（2026-12-22 修复）
- [x] 子文件夹卡片 v1 边界收尾：框选/多选/连选与卡片选中进检查器已由 B-11/B-12/G-11 收口；2026-12-22 补齐
  共享状态（`folderSharedState.ts`：快速访问 / 排列方式 / 会话解锁记录侧栏与卡片同源）、卡片顺序跟随
  侧栏「排列」、右键菜单补「快速访问 / 移动文件夹 / 密码保护 / 排列 / 文件夹图标」并修复卡片 `contextmenu`
  未阻止冒泡导致被网格菜单覆盖；新增 8 条单测 + `folder-cards.spec.mjs` 第 7 步真机断言。

- [x] **视频播放深度二档**：AB 循环、≤30s 自动循环、mpv 式时间轴笔记标记与 Shift+←/→ ±10 帧步进
  均已落地（F-07 / 标注消费端 M2）；普通 ←/→ 维持翻素材语义，不改 QuickLook 习惯。
- [x] **图片裁切 / 自定义缩略图** — 2026-12-05 已落地：整图封面（`custom.jpg`）+ 自由裁切框（`cropRect` 归一化、`CropThumbnailService` 非破坏裁切写 sidecar、预览弹窗框选），`thumb://` 优先自定义图；`cropRect` 4 单测、`crop-thumbnail` e2e 2 passed。见登记册 F-12。
- [x] **修复缩略图/缩略图背景**：缩略图背景四档（棋盘/白/深/跟随主题）、右键「刷新缩略图」、素材库体检
  「重建缺失缩略图」与 H-06 缓存治理均已落地。
- [x] **字体安装态**：2026-12-22 收尾——在既有「已安装/未安装」徽标与字体元数据解析（F-05）基础上，
  筛选维度池新增「字体状态」列（已安装 / 未安装 / 不限），与缩略图共用 `fontInstallStatus` 会话缓存；
  字体安装态属客户端筛选，激活时主池/收藏/文件夹/搜索自动回退全量匹配（不依赖 SQL 下推）；
  智能文件夹不支持保存该维度时会明确提示。
- [x] **拼音搜索与繁简互转** — ✅ D-04：`searchAlias.ts` 查询侧扩展拼音全拼/首字母、常见繁简与同义词/纠错，
  `searchAlias.test.ts` 覆盖。
- [x] **语义阈值大库复验** — ✅ D-05：扩展基准复验并回填阈值结论（`semanticThreshold.test.ts` /
  `semanticScaleReport.test.ts`）。
- [x] **RAW / Office / CAD QuickLook 通路样本验证** — F-02/F-03/F-04 已用真实样本与兜底链路落地
  （macOS QuickLook / 外部二进制边界见《整改范围裁定-2026-12》）。
- [x] **jxl / hdr / dds 解码**：2026-12-22 落地——jxl 走 `@jsquash/jxl`（libjxl wasm），
  hdr 走 `hdrify`（Radiance RGBE 解析 + Reinhard 色调映射），dds 并入 ffmpeg 兜底档；
  缩略图/预览回退/原始尺寸探测/格式归类/单测夹具全链路接入。
- [x] **Electron 38 → 44 升级** — ✅ 实际依赖已是 Electron 44.4.5（2026-12-04 按 `package.json` 核验），本条为过期条目，回勾；后续升级另立新条。
- [x] **OcrService / PdfRasterizer 等剩余零单测服务的测试补齐** — ✅ D-12/F-10：`OcrService.test.ts`、
  `pdfMatrix.test.ts`、`ocrQuality.bench.test.ts`、`pdfResourceRender.test.ts` 等已补；破坏性路径
  PhotoRepository 删除分支与 BackupScheduler 亦已补测。
- [x] **CI lint 存量清零并转必过**：2026-12-22 完成——ESLint 初始 1230 条 warning 全量清零
  （`eslint --fix` 自动修复 822 条格式化/属性顺序类问题，其余逐文件清理未使用解构/导入、补充
  组合式与工厂函数返回类型说明、`v-html` 标注 DOMPurify 清洗依据）；`package.json` 的 `lint`
  改为 `eslint --cache --max-warnings 0 .`，任何新增 warning 直接红灯；Stylelint 全量门禁已为
  `--max-warnings 0`，CI 移除在干净检出工作树上恒空转的 `lint:css:changed` 步骤（仅保留本地增量
  快检）；`lint` / `lint:css` / `typecheck` / `test` / `build` 全绿。

## P3 · 有空再看

- [x] 测试去偶发：`SmartAlbumModal.groups.test.ts` 实时计数用例偶挂 — 2026-12-22 修复：10 处挂载
  未卸载，300ms debounce 定时器泄漏到后续用例；改用 `enableAutoUnmount(afterEach)` 在卸载钩子里
  `clearTimeout`，单文件连跑 3 次与全量单测均通过。

- [x] 大库性能：真 JS 虚拟滚动、排序下推已落地（H-01/H-02/H-03：四布局虚拟滚动 + keyset 分页 +
  表达式索引/NULLS LAST）；10 万合成库基准见 H-11。
- [x] `preload/index.d.ts` 死类型清理 — J-07 已完成契约对齐与残留清理；`libraryTabs.ts` 的
  `aiSearchMode` 死字段亦已清掉。
- [x] 检查器区块排序 — G-12：6 个可折叠区块支持拖拽排序、折叠记忆、localStorage 持久化与一键重置。
- [x] 书签可交互预览 — C-04：`bookmark://` 归档页 iframe 预览 + 前进/后退 + 离线阅读 + 阅读模式。
- [x] 旧自研截图骨架收口（2026-12-22）：J-08 已将零引用的 6 个旧截图 UI 组件与 `core/snapshot.ts` 删除（当前截图交互统一走 `electron-screenshots`，`capture` 入口只保留贴图窗 `PinWindow`）；同步删除 `tsconfig.web.json` 中针对已删文件的过期排除段，`capture.html` 入口与 `screenshot.*` IPC 保持接线。
- [x] 遥测 remote 档已明确不做并移除（D-041）：仅保留 off/local 两档，设置页与类型中的 remote 选项已删除。
- [x] 完整性门报出的 5 个「零引用」文件逐一判生死 — J-08 已完成清零；旧 capture 截图骨架随之移除（现由 `electron-screenshots` 承担），不再保留待接线项。
- [x] **3D 预览（D-043，three.js 按需懒加载）** — 已接入预览弹窗：支持 glb/gltf（单文件/内嵌 data URI，外部 .bin/贴图不加载并提示）、obj、stl、ply、3mf、3ds；渲染层经 `rawfile://` 取库内模型原文件（≤200MB），动态 import three.js + 官方加载器分包，不拖慢首屏；glb/gltf 接入 `DRACOLoader`（decoder 资源由 Vite 随懒加载分包输出，支持 KHR_draco_mesh_compression）；OrbitControls 拖拽旋转/缩放/平移、自动旋转开关、重置视角、网格与统计（网格数/顶点/三角面）。探针 `t51-model3d-probe.mjs` 与 `t51b-model3d-probe.mjs` 在 Windows 真机通过 STL/OBJ/内嵌 glTF/带 PNG 贴图 GLB/Draco+贴图 GLB/PLY/3MF/3DS/损坏 glb 错误卡与 ESC 关闭，截图 `scripts/_probes/shots-t51/`。**边界**：STEP/IGES/DWG/DXF/IFC/SKP/RVT 等仍不内置（无 CAD 内核，用系统应用打开）；Meshopt 压缩 glb 未接解码器；macOS/Linux 的 WebGL 渲染未真机回归。以上三项已排入下一批：Meshopt → N1，CAD 格式选型 PoC → N2，macOS/Linux 真机回归 → N3/N4。

## 对标决策项（Eagle 独有——要不要追需逐项拍板，不默认补课）

09-26 对 Eagle 4.0.0 实包清点出的独有能力，Leaf 侧均无。建议裁决顺序：EaglePack 与网站批量收藏器
是收集面真需求，Actions 宏服务整理重度用户，其余边缘。

- [x] **EaglePack**（.eaglepack 打包导入/导出，含重复项策略）— M-01/M-02 已落地：`.eaglepack` 导出/读回、
  整库导入与元数据往返（`EagleTransfer.test.ts`）。
- [x] **网站批量收藏器**（Pinterest/花瓣网/ArtStation，按域名/格式/尺寸筛选）— C-02 已落地：书签弹窗
  批量收藏页，逐条结果与失败重试（`BookmarkService`）。
- [x] **Actions 宏（MVP）** — ✅ 已有自研 MVP：`useAssetMacros.ts` + `ActionsModal.vue`（有序步骤、对当前选中批量执行、localStorage 持久化）；与 Eagle 完整版的差距是「无录制器、无全局快捷键绑定」，不再写成「无」。
- [x] **内置 mini 浏览器** — 2026-12-22 落地：独立小窗（本地工具栏路由 `/mini-browser` + `WebContentsView` 加载远程页，`persist:leaf-mini-browser` 独立会话分区），地址栏支持 http(s)/域名补全/localhost/Bing 搜索与非法协议拒绝，前进/后退/停止/刷新、收藏当前页入库、右键把网页图片「另存图片到素材库」或复制图片链接、外链到系统浏览器；入口在「文件」菜单与命令面板「工具：迷你浏览器」；入库来源 `browser`，主窗口经 `miniBrowser:imported` 刷新素材池。单测 5 例 + 真机探针 `t41-mini-color-probe.mjs` 验证本地页导航、地址栏归一化、收藏、另存图片入库与刷新事件。
- [x] **色彩管理** — 2026-12-22 落地：对齐 Eagle 三档「未管理 / sRGB / Display P3」，默认未管理；偏好落盘 `userData/display.json`，启动时按档位向 Chromium 注入 `--force-color-profile`（未管理不注入）；入口在设置 › 常用 › 外观与「显示」菜单，切换后原生对话框/设置页提示重启，支持立即重启。单测 7 例 + 真机探针 `t41-mini-color-probe.mjs` 验证 UI 切换、重启提示与无需重启回切。
- [x] **IPTC 关键字转标签** — 2026-12-22 落地：导入图片时读取 IPTC `Keywords` / `SupplementalCategories`、XMP `dc:subject` 与 Windows `XPKeywords`，经 UTF-8 乱码修复、NFC/空白折叠、50 字截断与不区分大小写去重后合并为素材标签（保留已有标签，单素材上限 50）；设置 › 自动导入新增「读取元数据关键字为标签」开关（偏好 `import:metadataKeywordsAsTags`，默认开启）。单测 5 例 + 真机探针 `t46-iptc-ui-probe.mjs` 验证开关渲染、IPC 往返与持久化。
- [x] **悬停放大** — 2026-12-22 落地（Eagle 对齐）：鼠标停在卡片右下角放大镜按钮约 350ms 弹出 1024 缩略放大浮层，离开自动关闭；按住 `Z` 悬停任意图片/视频卡片立即放大、松开即关；放大位置按视口自适应（右侧→左侧→居中）。设置 › 操控新增「悬停放大：开启/关闭」（localStorage `leaf.pref.hover-enlarge`，默认开启）。单测 9 例 + 真机探针 `t49-hover-enlarge-probe.mjs` 验证放大镜悬停、Z 键、关闭开关与浮层位置。
- [x] **通知音效 4 事件** — 2026-12-22 落地（Eagle 对齐）：设置 › 通知新增「通知音效」总开关 + 4 个事件开关（删除素材 / 删除文件夹 / 屏幕截图完成 / 浏览器扩展收藏图片），每项附「试听」；使用 Web Audio 合成 4 组可区分音型，零音频资源。删除、截图入库与扩展采集（`ClipServer` 新增 `photos:extension-imported` 事件，同时刷新主窗口素材池）均已接线。单测 5 例 + 真机探针 `t50-notification-sound-probe.mjs` 验证默认开启、事件静音、持久化与合成音符数量。
- [x] **欢迎引导 onboarding** — 2026-12-22 落地（对齐 Eagle 4 首次使用引导）：首启 6 步向导「欢迎/主题 → 导入素材 → 整理方式（智能文件夹）→ 浏览器扩展 → AI 增强 → 准备就绪」，欢迎页支持主题即时切换，扩展步骤可直达设置 › 剪藏；设置 › 常用 › 外观新增「重新播放欢迎引导」（重置 `onboarding:completed` 并刷新）。步骤状态机 `onboardingSteps.ts` 单测 3 例 + 真机探针 `t44-onboarding-probe.mjs` 验证首启弹出、深色切换、六步流转、完成持久化、刷新不再弹出与设置页重播。
- [x] **Touch ID 解锁（仅 macOS）** — 已落地（代码 + 8 例单测 + Windows 降级真机探针）：素材库密码锁启用后可主动开启 Touch ID 解锁，锁屏出现指纹解锁按钮；主进程经 Electron `systemPreferences.promptTouchID` 验证成功只放行会话解锁态，不存储/找回明文密码；非 macOS、无 Touch ID 硬件/合盖不可用、验证失败/取消均返回结构化错误并降级回密码解锁；设/改密码或移除密码锁自动清除 Touch ID 开关。**真机边界**：本机为 Windows，仅验证了降级契约（status 恒不支持、开关禁用并提示仅 macOS、锁屏无指纹按钮、密码解锁正常）；配备 Touch ID 的 macOS 真机指纹弹窗与成功/取消链路仍需真机回归。代理设置已落地（设置 › 常用 › 网络代理，应用级 `proxy.json`，保存后即时应用到默认会话与内置迷你浏览器；Node 侧直接下载/更新探测不经过该代理，属已登记边界）；131 组可改快捷键已落地（`src/shared/shortcut.ts` 131 项定义、`useShortcutDispatcher` 渲染层热分发、快捷键页支持筛选与保存，保存前克隆解决响应式对象无法过 IPC 的老问题）。

## 已完成（近期批次）

### 2026-12-04 文档回勾（J-10）
- [x] 按 `package.json` 核验：Electron 已是 44.4.5，删除「Electron 38 → 44 待升」过期条。
- [x] 按源码核验：动作宏 MVP 已存在（`useAssetMacros.ts` / `ActionsModal.vue`），不再写成「Actions 宏无」。
- [x] 新增 `scripts/check-doc-consistency.mjs` 并接进 `pnpm lint`：Electron 大版本、动作宏、`leaf://` 安装器声明、发布校验和四处漂移会直接红灯。

### 2026-09-26 批量重命名 token 扩容（P2 清偿）
- [x] **批量重命名 token 扩容**：6 → 19 种，token 词表与求值统一进 `@shared/filename.ts`
  （`RenameContext` + `evaluateRenameTokens`，渲染端预览 / 主进程 renameFiles pattern 路径 /
  AI 产出闸口三端同一份实现）。对标 Eagle 4.0.0 实包（batch-rename-modal.js，22 种 % 形态）：
  可行子集全部落地（`{add date}`/`{today}`/`{create date}`/`{modified date}`/`{taken date}`/
  `{size}`/`{rating}`/`{duration}`/`{width}`/`{height}`/`{id}`/`{tags}`/`{library}`），
  日期格式跟 Eagle（%D 家族连字符、%B/%M 家族下划线）；HM/HMS 时分秒变体与 %NNNNN+ 更长补零
  留待需要时加。作用域天然全类型（token 求值不挑 kind）。

### 2026-09-26 小件批次（11 条真差距的一次性清偿）
- [x] 反向图搜：卡片右键五引擎子菜单（Lens/Bing/Yandex/SauceNAO/TinEye），位图进剪贴板 + 打开引擎页；
  取代原单引擎「以图找图（谷歌）」
- [x] 卡片右键「复制素材链接」（`leaf://item/<id>`，补齐 folder 侧之后的最后一处）
- [x] FilterBar `aiSemantic` 死分支接入维度注册表（chip 与 TitleBar 语义开关同源联动，顺带清掉
  `aiSearchMode` 死字段）
- [x] 智能夹编辑器补三处残留控件（排除文件夹 / 评分包含 / 评分排除，ratings 两键不再念英文键名）
- [x] 视频 Shift+←/→ ±10 帧步进（复用实测 fps 链路；顺带修 ±1 也中招的 NaN clamp bug）
- [x] 二十九轮差距分析勘误块 + 本文件按核验结果全面重排

### 2026-09-25 治理闭环
- [x] 仓库清创：恢复产物出库、`_archive/` 与 `scripts/_probes/` 归档、.gitignore 补全
- [x] CI 触发分支修复（master/main 双认）+ e2e-smoke 转必过
- [x] D-021 决策补记 + DB_SCHEMA/CHANGELOG/README 口径对齐
- [x] LICENSE（MIT）补齐；coverage 基线（只出报告不设阈值）
- [x] 破坏性数据路径单测（PhotoRepository 删除分支、BackupScheduler 可测部分；钓出幽灵向量 bug 并修）
- [x] 事故复盘成文 + AGENTS.md 多会话写盘纪律
- [x] NotificationCenter 挂载——09-22 事故恢复轮（f0253fd）已接回 TitleBar，非待办（09-25 核验更正）
- [x] 接远端备份 —— **待用户执行**（唯一未闭环，见复盘行动项 #1）


