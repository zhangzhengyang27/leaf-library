# Leaf 素材库 · 全方向审查报告（2026-12-17）

- **范围**：全仓库当前状态（HEAD `db52a49` + 工作区未提交改动），四个方向：代码质量与架构 / 安全与数据完整性 / 性能与规模 / 交互·测试·工程基线
- **方法**：基线门禁 → 静态扫描（IPC 注册形态、SQL 拼接、路径包含、定时器/监听器、`any`/禁用注释）→ 关键链路逐文件深读（IPC、备份恢复、迁移、外部工具、插件、导入导出、数据库 schema 文档）→ 修复 → 全量回归
- **基线**：typecheck 0 error；lint 0 error（ipc-contract 358/358，preload-arity 380 方法）；vitest 1327 passed / 36 skipped（223 文件）
- **统计**：新发现 12 条（P1×4、P2×4、P3×4），已全部处置；新增测试文件 4 个（12 个用例）+ 3 个既有测试补例；另记 2 条待确认项（未改）
- **口径说明**：工作区原有的在飞未提交改动（86 文件，巨型文件拆分类）保持原样；本轮修复叠加在其上，仅改动下列报告点到的文件

---

## 结论

**可合并 / 已完成全量修复并回归通过**。4 条 P1 均为「IPC 边界与外部输入」类问题，已修复并补测试；P2/P3 全部落地，新增 4 个门禁用例（ipc-contract 识别 `safeHandle`、DB_SCHEMA 版本对齐检查、参数个数源码解析、路径包含单测）。

---

## 一、阻塞（P1，4 条）

### P1-1 IPC 边界加固不统一：170+ 通道绕过统一错误脱敏与元数校验

- **位置**：`src/main/ipc/*.ts`、`src/main/modules/{deepLink,fileOpen,globalShortcuts}.ts`、`src/main/index.ts`（修复前共 176 处裸 `ipcMain.handle`，只有 photos/deepseek/notifications/screenshots 走 `registerHandlers` / `registerPrefixedHandlers`）
- **问题**：其余通道异常直接原样抛给渲染层——fs/DB 错误 message 常带完整绝对路径（含库外路径），与 `utils.ts` 里已实现的脱敏口径不一致；多余实参也不拦截。
- **修法**：
  - `src/main/ipc/utils.ts` 新增 `safeHandle(channel, handler)`：统一 `log.error` + `sanitizeError` + 形参个数兜底（`validateIpcArity`），并先 `removeHandler` 防重复注册；
  - 31 个文件全部切到 `safeHandle`（裸 `ipcMain.handle` 归零；清理仅剩 `ipcMain.on/removeHandler`）；
  - `scripts/check-ipc-contract.mjs` 识别 `safeHandle`，并跳过 `__tests__`（否则测试里的假通道被算进主进程）。
- **验证**：修复前用 AST 核对「preload invoke 实参个数 > handler 形参个数」= 0，切换 arity 校验无误伤；`ipc-contract` 仍 358/358、`unused=0`；`safeHandle.test.ts` 覆盖脱敏、实参透传、多余实参拒绝、带默认值形参不误伤。

### P1-2 `photos:importEagle` 缺目录白名单；`photos:selectEaglePack` 未登记白名单

- **位置**：`src/main/ipc/photoFileIpc.ts`（`photos:importEagle` / `photos:selectEaglePack`）
- **问题**：`importFolderTree` 有 `isScanDirAllowed(folderPath)`，同属 Eagle 导入的 `importEagle` 只判「非空字符串」——恶意渲染层可指定任意本地目录，让主进程递归读取 `.library` 并把文件拷入库（任意目录枚举 + 数据外泄）。
- **修法**：`importEagle` 增加与 `importFolderTree` 同口径的 `isScanDirAllowed(eaglePath)` 校验；`selectEaglePack` 对对话框返回的 `.eaglepack` 路径调 `grantScanDir`（`.library` 目录走 `selectFolder`，原本已登记）。
- **影响面**：`selectFolder` / `selectEaglePack` 两条合法入口均已登记；单测直接调 service（不经过 IPC），不受影响。

### P1-3 「外部 AI 编辑器」面板同步阻塞主进程（`execFileSync` ×3，无缓存）

- **位置**：`src/main/services/ExternalEditService.ts`（`whichSync` / `listExternalEditors` / `runExternalEdit`）
- **问题**：每次打开预览的「外部 AI 编辑器」子面板，`listExternalEditors()` 在主进程同步起 3 个 `where`/`which` 子进程，每个 timeout 3s；工具未安装时最坏阻塞主进程 9s，整个窗口无响应。`registerPrefixedHandlers` 本身支持 Promise 返回值，却没用上。
- **修法**：改 `spawn` 异步探测（`whichAsync`）+ 30s TTL 缓存（`whichCached`，显式路径不走缓存）；`listExternalEditors` 改 `async` 返回 Promise；`runExternalEdit` 内改 `await whichCached(...)`。新增 `clearExternalEditorCache()` 供测试使用。
- **测试**：`externalEdit.test.ts` 改为 `await`，补「同 bin 连续两次调用结果一致」缓存用例。

### P1-4 插件解包无体积/条目上限：zip bomb 可撑满磁盘

- **位置**：`src/main/services/PluginService.ts`（`extractPluginZip`）
- **问题**：下载侧有 `PLUGIN_DOWNLOAD_MAX_BYTES`，但解包侧对条目数与解压后总字节不设限；构造插件包可声明/解出超大体积，导入即写满目标盘。
- **修法**：新增 `PLUGIN_ZIP_MAX_ENTRIES = 5000`、`PLUGIN_ZIP_MAX_UNCOMPRESSED_BYTES = 200MB`；`entry` 阶段按 `entry.uncompressedSize` 累计预检，开流后再按实际流过的字节二次兜底（防清单造假）；超限整包 `abort` 并返回明确错误。
- **测试**：`PluginService.center.test.ts` 新增 deflate「声明 300MB 解压体积」夹具，断言在开流前被拒绝。

---

## 二、建议（P2，4 条）

### P2-1 资源库迁移逐文件推 IPC 进度；扫描阶段 O(n²) 统计

- **位置**：`src/main/services/LibraryMigrationService.ts`
- **问题**：`migrateLibraryTo` 每复制 1 个文件就 `onProgress` 一次（大库数万文件 → 数万条 `libraries:migrationProgress` IPC 消息，拖慢迁移并让渲染层掉帧）；`collect()` 每子目录全量 `files.reduce` 统计已扫字节。
- **修法**：新增通用 `src/main/utils/progressThrottle.ts`（`throttleProgress`，50ms 窗口合并、首条/换阶段/`force` 必达、末尾补发）；scan/copy/verify/done 全走节流，verify/done 强制送达；`collect()` 改为返回本目录累计字节（增量累加，去掉 `reduce`）。
- **测试**：`progressThrottle.test.ts` 覆盖合并、补发、阶段切换/force 取消挂起、无回调。

### P2-2 元数据清单导入逐行提交，无事务包裹

- **位置**：`src/main/ipc/photoExportIpc.ts`（`importMetadata`）
- **问题**：每行各调一次 `photoStore.updatePhotos` + `photoRepository.setTags`（各自一次事务），上千行清单要上千次提交，慢且中途失败留下半导入状态。
- **修法**：整批包进 `database.handle.transaction(...)`（内层 `setTags` 的 transaction 自动降为 SAVEPOINT），单行异常仍照旧记入 `failed` 不中断其余行。语义与原逐行处理一致。

### P2-3 遗留死代码：`EmbeddingService.ts`（420 行）+ 两个永久 `describe.skip` 测试（8 项 skipped）

- **位置**：`src/main/services/EmbeddingService.ts`、`src/main/db/__tests__/autoTagLibrary.test.ts`、`src/main/db/__tests__/photoEmbedding.test.ts`
- **问题**：D-017 已下线旧 CLIP 链，迁移 019 已 DROP `photo_embeddings`；源码无任何生产引用，两个测试文件永久 `describe.skip`，白白拉低 skipped 噪声、误导后来者以为该链路仍在用。现役语义链是 `ClipEmbeddingService + photo_vectors`（021）。
- **修法**：删除上述 3 个文件（git 历史可追溯，D-017 决策文档仍保留）。
- **结果**：skipped 36 → 28（skipped 文件 8 → 6）；单测 1327 → 1342 passed。

### P2-4 `docs/DB_SCHEMA.md` 版本头/迁移历史区间漂移（唯一真理来源自相矛盾）

- **位置**：`docs/DB_SCHEMA.md:3`（写 v19 / 累计到 032）、`§8.4` 标题（写 001 → 026）；实际已到 `036_log_entries`
- **修法**：头部改 v20 / `036_log_entries`，§8.4 改 `001 → 036`；`scripts/check-doc-consistency.mjs` 增加第 5 项检查——按 `src/main/db/migrations/` 最新 `NNN_name.ts` 校验 DB_SCHEMA 头部与 §8.4 区间，漂移即门禁失败。

---

## 三、建议（P3，4 条）

1. **`create-new-window` 路由无校验**（`src/main/index.ts`）：任意字符串经 `navigate-to-route` 进渲染层路由。新增 `src/main/utils/windowRoute.ts` 白名单 `/^\/?[A-Za-z0-9\-_/.?=&%]{1,256}$/`（覆盖现有唯一调用 `/photos?boot-view=...`），非法路由抛「无效的窗口路由」；`windowRoute.test.ts` 4 组断言。
2. **路径包含判定 7 处重复且语义不一致**：`relative(...).startsWith('..')` 写法散落在 pathPolicy / PhotoRepository / dbBackup / EagleTransfer / LibraryMigrationService / PhotoDataStore / libraryMoveRepair / librarySnapshot / wallpaperFit，有的含相等有的不含，且 `..foo` 这种同级目录名被误判越界。抽 `src/main/utils/pathContainment.ts`（`isInsideOrEqual` / `isStrictlyInside`，正确判定 `..` 段、跨盘 false），9 个文件统一替换；`pathContainment.test.ts` 覆盖自身/子路径/越界/`..foo`/Windows 跨盘。
3. **导出/元数据导入对话框绕过 `*For(win)` helper**（`photoExportIpc.ts`）：`exportSelected`/`exportFolder` 用裸 `dialog.showOpenDialog`、元数据确认框用裸 `dialog.showMessageBox`，与全仓 `showOpenDialogFor/showSaveDialogFor/showMessageBoxFor` 口径不一致，部分平台可能出现在主窗之后。统一改为 helper。
4. **`declaredMaxArgs` 用 `fn.length` 对带默认值形参少算**（`src/main/ipc/validation.ts`）：`(_e, opts = {})` 的 `length` 是 1，会把合法调用误判为多余实参。新增 `countDeclaredParams` 按函数源码顶层逗号数形参（支持默认值、单形参箭头、对象方法简写、解构；rest 仍不设限），`declaredMaxArgs` 复用之；`validation.test.ts` 补 4 类形参断言。

---

## 四、待确认（未改）

1. **巨型文件拆分剩余**：`PhotoPreview.vue` 2697 行、`PluginCenterModal.vue` 1489、`PhotoInspector.vue` 1474、`ipc/photos.ts` 1395、`PhotoGrid.vue` 1391、`FilterBar.vue` 1386、`McpHandler.ts` 1289、`SmartAlbumModal.vue` 1242、`PhotoDataStore.ts` 1179、`DeepSeekService.ts` 1104、`photos/index.vue` 1095、`LibraryPanel.vue` 1012。工作区在飞改动已拆出 7 个 composable / repo，但这些大文件仍是主要复杂度来源；是否继续拆、按什么优先级，请确认。
2. **`e2e/a11y.spec.mjs` 未纳入 `test:e2e:core` / CI**：目前仅本地 `pnpm test:a11y` 可跑。是否纳入 CI 需先在真机确认稳定通过，未擅自加门禁。

---

## 五、回归验证

| 门禁 | 基线 | 修复后 |
|---|---|---|
| `pnpm typecheck` | 0 error | 0 error |
| `pnpm lint`（eslint + SFC 完整性 + doc-consistency + ipc-contract + preload-arity + 依赖基线） | 0 error；ipc 358/358 | 0 error；ipc 358/358 unused=0；preload-arity 380 方法 OK；doc-consistency OK |
| `pnpm test` | 1327 passed / 36 skipped（223 文件） | 1342 passed / 28 skipped（225 文件） |
| `pnpm build` | 通过 | 通过（typecheck + electron-vite build） |
| 定向单测（本轮改动涉及） | — | 新增 4 个测试文件（12 个用例）+ 3 个既有测试文件补例；相关 11 个测试文件 87 passed，全绿 |
| `pnpm test:e2e:smoke`（真产物，8 项） | — | **8 passed**（启动首屏、主题切换、搜索面板、命令面板、库体检、库名菜单、首启向导） |
| 定向 e2e（import-chain / plugin-center / external-edit） | — | import-chain 1 passed；plugin-center 1 passed；external-edit 1 skipped（本机未装 rembg，按用例设计跳过） |

### 改动文件清单

- **新增**：`src/main/utils/pathContainment.ts`、`src/main/utils/windowRoute.ts`、`src/main/utils/progressThrottle.ts`、`src/main/ipc/__tests__/safeHandle.test.ts`、`src/main/utils/__tests__/{pathContainment,windowRoute,progressThrottle}.test.ts`、`docs/CODE_REVIEW_2026-12-17.md`
- **修改**：`src/main/index.ts`；`src/main/ipc/` 下 30 个文件（`safeHandle` 切换 + `utils.ts`/`validation.ts`/`photoFileIpc.ts`/`photoExportIpc.ts` 定点修复）；`src/main/modules/{deepLink,fileOpen,globalShortcuts}.ts`；`src/main/services/{ExternalEditService,PluginService,LibraryMigrationService,EagleTransfer}.ts`；`src/main/db/dbBackup.ts`、`src/main/db/repos/PhotoRepository.ts`、`src/main/stores/PhotoDataStore.ts`；`src/main/utils/{pathPolicy,libraryMoveRepair,librarySnapshot,wallpaperFit}.ts`；`src/main/ipc/__tests__/validation.test.ts`、`src/main/services/__tests__/{externalEdit,PluginService.center}.test.ts`；`scripts/{check-ipc-contract,check-doc-consistency}.mjs`；`docs/DB_SCHEMA.md`
- **删除**：`src/main/services/EmbeddingService.ts`、`src/main/db/__tests__/autoTagLibrary.test.ts`、`src/main/db/__tests__/photoEmbedding.test.ts`