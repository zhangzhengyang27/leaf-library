# Leaf · 数据库 Schema 设计文档

> 版本：v21（2026-12-20：新增应用域数据库 `leaf-app.db` 与 19 张 `frond_*` 表，见 §11；资源库域 migration 累计到 `036_log_entries`）
> 引擎：SQLite via `better-sqlite3`
> 模式：WAL + `foreign_keys = ON` + `synchronous = NORMAL`
> 路径：`<userData>/leaf.db`（多资源库后为 `<库路径>/library.db`）

本文档是 Leaf 应用所有持久化表结构的**唯一真理来源**。修改表结构必须：①先追加新 migration，②更新本文档。

---

## 1. 设计目标

1. **单一数据库**：所有业务数据存一份 `leaf.db`，避免文件散落。
2. **零依赖内嵌**：不需要单独的服务进程；启动时自动迁移。
3. **崩溃可恢复**：WAL + NORMAL 在 SSD 上足以应付，掉电不丢数据。
4. **索引先行**：所有「最近」「按状态」类查询都有索引覆盖。
5. **软删除优先**：除了「设置」「日志」「migration meta」「使用记录」「歌单项」外，一律 `deleted_at`，避免误删。
6. **时间戳统一**：所有时间列用 `INTEGER`（unix 毫秒），绝不存字符串或 Date。

---

## 2. 命名约定

### 2.1 表前缀

每个模块独立前缀，作用域在模块内封闭。**禁止跨模块 JOIN**——如有关联，用 `tag_tags` + 中间表。

| 前缀      | 模块                            |
| --------- | ------------------------------- |
| `meta`    | 迁移跟踪（系统）                |
| `photo_`  | Photos 图片管理                 |
| `rec_`    | Recording 屏幕录制              |
| `ss_`     | Screenshot 截图                 |
| `pom_`    | Pomodoro 番茄钟                 |
| `snip_`   | Snippet 代码片段                |
| `tag_`    | Tag 全局标签                    |
| `folder_` | Folder 文件夹                   |
| `wall_`   | Wallpaper 壁纸                  |
| `pref_`   | Preference 偏好                 |
| `music_`  | Music 音乐（已随 013 下线删除） |
| `lib_`    | Library 本地文件库              |
| `usage_`  | Usage 模块使用记录              |
| `log_`    | Log 服务端日志                  |

### 2.2 主键

所有业务表主键 = `TEXT PRIMARY KEY`，值为 UUIDv4 字符串。

- 例外：`meta.version INTEGER PRIMARY KEY`、`log_entries.id INTEGER PRIMARY KEY AUTOINCREMENT`、`music_playlist_items` 是复合主键。

### 2.3 时间戳列

| 列名          | 含义              | 索引方向                |
| ------------- | ----------------- | ----------------------- |
| `created_at`  | 行首次写入时间    | 一般无需索引            |
| `updated_at`  | 行最近修改时间    | `DESC` 用于「最近编辑」 |
| `deleted_at`  | 软删除时间        | 用于过滤 `NULL`         |
| `started_at`  | 业务开始时间      | `DESC`                  |
| `taken_at`    | 拍摄时间（照片）  | `DESC`                  |
| `imported_at` | 入库时间（照片）  | `DESC`                  |
| `captured_at` | 截图捕获时间      | `DESC`                  |
| `added_at`    | 加入集合/专辑时间 | `DESC`                  |

全部用 `INTEGER`（unix ms）。

### 2.4 软删除

除了 `meta` / `pref_preferences` / `log_entries`，**所有表都有 `deleted_at INTEGER` 列**，值为 `NULL` 表示未删除。Service 层必须默认 `WHERE deleted_at IS NULL`。

### 2.5 标签关联

跨模块标签一律走 `tag_tags.id` + 中间表（如 `photo_tags`）。中间表复合主键 `(parent_id, tag_id)`，便于两向查询。

---

## 3. 全局配置

```sql
PRAGMA journal_mode = WAL;       -- 并发读写 + 崩溃恢复
PRAGMA foreign_keys = ON;        -- 启用外键约束（默认 OFF）
PRAGMA synchronous = NORMAL;     -- WAL 下 NORMAL 等价 FULL 的崩溃安全 + 显著更快
PRAGMA temp_store = MEMORY;      -- 临时表/索引放内存
```

详见 `src/main/db/database.ts`。

---

## 4. 表清单（30 张业务表 + 3 张 FTS；027 起 `photo_albums`/`photo_album_items` 两张已 DROP）

| #   | 表名                       | 行数预期               | 模块       | 引入版本                               |
| --- | -------------------------- | ---------------------- | ---------- | -------------------------------------- |
| 1   | `meta`                     | 1 行/版本              | 系统       | 001                                    |
| 2   | `photo_photos`             | 万级                   | Photos     | 001 → 014 加处理列                     |
| 3   | ~~`photo_albums`~~         | —（027 出库）          | Photos     | 001 → 027 DROP（D-027）                |
| 4   | ~~`photo_album_items`~~    | —（027 出库）          | Photos     | 001 → 027 DROP（D-027）                |
| 5   | `photo_tags`               | 数千                   | Photos     | 001 → 014 绑定字典                     |
| 30  | `photo_smart_albums`       | 数十                   | Photos     | 014 → 026 父级嵌套                     |
| 31  | `photo_bigram_content`     | 1:1 素材               | Photos     | 032（2 字检索 bigram 文本）            |
| 32  | `photo_bigram_fts`         | 同上（FTS5）           | Photos     | 032（unicode61，2 字查询）             |
| 6   | `rec_recordings`           | 数百                   | Recording  | 001                                    |
| 7   | `rec_markers`              | 数千                   | Recording  | 001                                    |
| 8   | `rec_clips`                | 数百                   | Recording  | 001                                    |
| 9   | `ss_screenshots`           | 数千                   | Screenshot | 001                                    |
| 10  | `pom_pomodoros`            | 数千                   | Pomodoro   | 001                                    |
| 11  | `pom_tasks`                | 数百                   | Pomodoro   | 001                                    |
| 12  | `snip_folders`             | 数十                   | Snippet    | 001                                    |
| 13  | `snip_tags`                | 数千                   | Snippet    | 001                                    |
| 14  | `snip_snippets`            | 数千                   | Snippet    | 001                                    |
| 15  | `snip_snippets_fts`        | 同上（FTS5）           | Snippet    | 001                                    |
| 16  | `tag_tags`                 | 数百                   | Tag        | 001 → 002 加 `deleted_at` → 028 加 `starred`/`sort_order`/`is_group` |
| 17  | `folder_folders`           | 数百                   | Folder     | 001                                    |
| 18  | `wall_collections`         | 数十                   | Wallpaper  | 001                                    |
| 19  | `wall_files`               | 数千                   | Wallpaper  | 001 → 003 加元数据列                   |
| 20  | `pref_preferences`         | 数百                   | Pref       | 001                                    |
| 21  | `music_tracks`             | 数千                   | Music      | 001                                    |
| 22  | ~~`music_playlists`~~      | —                      | Music      | 001 引入，013 删除                     |
| 23  | ~~`music_playlist_items`~~ | —                      | Music      | 001 引入，013 删除                     |
| 24  | `log_entries`              | 自动截断               | Log        | 036（历史文档误记为 001）              |
| 25  | `snip_snippet_contents`    | 1:1 with snip_snippets | Snippet    | 004（拆分 body / meta）                |
| 26  | `lib_files`                | 数千                   | Library    | 003                                    |
| 27  | `usage_modules`            | 数十                   | Usage      | 007                                    |
| 28  | `usage_history`            | 数千                   | Usage      | 007                                    |
| 29  | ~~`music_online_*`~~       | —                      | Music      | 006 引入，013 删除（在线音乐模块下线） |

---

## 5. 模块详细 schema

> 完整 SQL 按版本分布在 `src/main/db/migrations/00X_*.ts`（001_init → 007_usage）。下面只列**每个表的设计意图和关键列**，反映 **v7 累计状态**。

### 5.1 Photos

#### `photo_photos`

照片主体。`file_path` 是绝对路径（D-020 起 **入库即拷贝**：新素材落 `<库根>/images/YYMM/原名`，
`source_path` 记出处；更早以引用方式入库的行仍指向用户磁盘上的原件，用设置页「迁移引用文件入库」批量拷入）；
`hash` 存文件 md5（精确去重）；
EXIF 列（`camera_model` / `lens_model` / `iso` / `aperture` / `shutter` / `focal_length` /
`latitude` / `longitude`）由 AssetProcessingService 用 exifr 解析后回填；
`phash` 为 64 位感知哈希（对 1024 预览计算，二期以图搜图/查重用）；
`color_dominant` 为主色 `#rrggbb`；`thumb_status` 状态机（0 待处理 / 1 完成 / 2 失败，支持断点续跑）；
`thumb_error`（029）记录失败原因（源文件不存在 / 系统预览无法渲染 / 解码异常消息，截断 500 字符），
仅在 `thumb_status=2` 时有值；
`rating`（0-5）/ `description` / `source`（manual | screenshot | ...）。

索引：

- `idx_photo_photos_source_path`（025，D-020）：拷贝式入库的重复导入判定按 `source_path` 等值查，
  没索引就是每导一条全表扫一次

- `(imported_at DESC)` — 主页默认时间线
- `(taken_at DESC)` — 按拍摄时间排序
- `(hash)` — 重复检测
- `(is_favorite)` — 收藏筛选
- `(thumb_status)` — 处理管线补漏扫描

#### ~~`photo_albums` / `photo_album_items`~~（027 已出库）

手动相册随 D-027 撤销（组织维度对齐 Eagle：文件夹/智能夹/标签），迁移 027 DROP 两表。

#### `photo_tags`

照片↔标签多对多。复合主键 `(photo_id, tag_id)`。**014 起 `tag_id` 存全局字典 `tag_tags.id`**
（此前存裸字符串，迁移已把历史值转为字典行），读写经 PhotoRepository 解析为名称。

#### `photo_folders`（016）

素材库手动文件夹分组（Eagle 文件夹维度）。`parent_id` 预留层级；
删除文件夹按 Eagle `dialog.removeFolder` 口径：整棵子树连带删除，勾选「把文件夹内项目丢到回收站」
（默认勾）时子树内素材软删（`deleted_at` 非空）且 `folder_id` 置 NULL，未勾选则只置 NULL 落未分类。

#### `geo_cache`（017）

Nominatim 反地理编码缓存（六期）：key 为 2 位小数量化坐标（≈1.1km 格），命中不再请求；
负结果（无城市）也缓存。政策要求 UA + ≤1 req/s，实现在 `GeoCoder.ts`。

#### `photo_smart_albums`（014）

Eagle 式智能收藏夹：`rules_json` 存条件集（标签 id / 收藏 / 最低评分 / 格式 / 最小宽高 /
时间区间 / 关键词），查询时由 `smartAlbumRules.ts` 编译为 photo_photos 上的 WHERE。
软删除 `deleted_at`。
`parent_id`（026，D-022 M4）：父智能夹 id，NULL=根级。智能夹树形嵌套，求值语义为
**子级命中 = 子级规则 AND 全部祖先规则**（Eagle 口径；空规则父级不约束）。不加外键，
删除父夹不级联——子夹留存、按孤儿挂根级展示；环（父级=自己/自己的后代）在
SmartAlbumRepository 写路径上拒绝。

#### `photo_video_shots`（035）

视频镜头表（D-15）。一行一个镜头：`photo_id + idx` 主键、`start_ms/end_ms`、`thumb_path`
（`thumbs/video-shots/<photoId>/NNN.jpg`）。由 ffmpeg `select='gt(scene,0.3)',showinfo`
切分，最多 24 个镜头、切点间隔 ≥800ms；重跑先删后写。无外键，删除素材时在
`PhotoRepository.deleteByIds` 同事务清掉。

#### `photo_vectors`（021）

图像向量表（D-021 Chinese-CLIP 回归）。与 001 建、019 删掉的那张 `photo_embeddings`
同用途但不同形状，刻意不重用：带 `model` 列——换模型/换量化档位时旧向量能被判出来并
排除比对，不会新旧混算。`photo_id` 主键 + `model` + `dim`（512）+ `vec`（float32 BLOB）。
就绪状态不在表内——由磁盘上的 ready 标记文件承载（`ClipEmbeddingService` 的 `readyPath`）。
检索仍是「全量载入 + 暴力余弦」，万级库毫秒级。
注意 015 编号如今是回收站部分索引，不是向量表——旧文档把向量表记在 015 名下，已纠正。

### 5.2 Recording

#### `rec_recordings`

一次屏幕录制对应一行。`status ∈ {recording, paused, processing, completed, failed}`。`width/height/fps` 是录制参数快照，文件本身可能在不同设备录。

#### `rec_markers`

录制中打的标记（关键帧），按 `time_ms` 排序，用于剪辑定位。

#### `rec_clips`

从录制切片出来的视频片段。`status ∈ {pending, processing, done, failed}`，`output_path` 是 ffmpeg 输出的最终文件。

### 5.3 Screenshot

#### `ss_screenshots`

单张截图。`capture_mode ∈ {region, window, fullscreen, scrolling}`。`ocr_text` 是 OCR 完成后填入，触发条件是 `is_ocr_done = 1`。

### 5.4 Pomodoro

#### `pom_pomodoros`

一次番茄钟完成事件（focus / short_break / long_break）。`state` 决定类型。

#### `pom_tasks`

用户任务清单。`status ∈ {pending, in_progress, completed, abandoned}`，`priority` 越大越靠前。`actual_ms` 通过子表 `pom_pomodoros.task_id` 累加。

### 5.5 Snippet

#### `snip_folders`

树形文件夹，`parent_id` 指向自己。`sort_order` 同级排序。

#### `snip_snippets`

片段主体。`language` 对应 monaco-editor 的 language id。`usage_count` 用于「最常用」推荐。

#### `snip_snippets_fts`（FTS5 虚表）

全文搜索虚表，`content='snip_snippets'` 外部内容表模式。**写主表时必须同步写 FTS**（trigger 或应用层手动，001_init 没建 trigger，留给 service 层封装）。

#### `snip_tags`

片段↔标签多对多。

### 5.6 Tag

#### `tag_tags`

全局标签字典。`name UNIQUE`（应用层生成小写 slug 也行）。`parent_id` 支持两层标签树。

**028 起（标签管理 Eagle 复刻）**：`starred`（常用标签，用户手动设定）、`sort_order`
（群组展示顺序，拖拽排序落库）、`is_group`（群组标记——群组是容器不是标签，有此标记的
行按群组渲染、不进 chip 池；迁移时把历史父级标签回填为群组；收到子级时自动升位）。
`description` 列即群组描述（Eagle group-description）。

### 5.7 Folder

#### `folder_folders`

用户在应用中管理的文件夹索引（与 `snip_folders` 不同——这是磁盘文件夹）。`path` 是绝对路径，`last_scan_at` 用于增量同步。

### 5.8 Wallpaper

#### `wall_collections` / `wall_files`

壁纸集合 + 文件。`wall_files.collection_id NULL` 表示未分类。

### 5.9 Preference

#### `pref_preferences`

K-V 设置。`value` 总是 JSON 字符串，应用层解析。**没有软删除**——删除设置用 `DELETE` 即可。

### 5.10 Music（已下线）

> 音乐播放器 / 在线音乐模块已随 migration **013** 删除（`music_*` 3 表 + `om_*` 7 表）。
> 本地曲库数据原本写入共享的 `lib_files` 表，该表由 LocalFileLibrary 继续使用，未受影响。

### 5.11 Log

#### `log_entries`

服务层落地日志。`meta_json` 是额外上下文。**自动截断策略**：超过 10000 行时按 `ts ASC` 删除最老的，由 service 维护。

### 5.12 Meta

#### `meta`

migration 版本表。`version` 主键，`applied_at` 是落地时间。

---

## 6. 索引策略

### 6.1 必须有索引的场景

- 「最近」查询（任何 `ORDER BY time DESC`）
- 「按状态过滤」（如 `WHERE status = ?`）
- 「按外键连接」（中间表 `WHERE parent_id = ?`）

### 6.2 不加索引的场景

- 低基数唯一列（如 `is_favorite` 单列）——和别的列组合加
- 全表扫描更快的场景（如 FTS 搜索结果已用虚表索引）
- 行数 < 1000 的表——SQLite 索引在小表上是负优化

### 6.3 当前索引汇总

001_init 创建 **30+ 索引**，覆盖上述规则。

---

## 7. 备份策略

由 `database.ts` 的 `maybeBackup()` 实现：

- 触发条件：db 文件大小 ≥ 50 MB
- 备份目标：`<userData>/leaf.db.bak.<unix_ms>`
- 保留数量：最多 3 份，超过按时间最旧删除
- 备份时机：每次 `ensureOpen()` 打开前

> **冷备份责任**：超过 50 MB 的应用数据，自动备份能挡住 1 次误操作崩溃。**周级冷备份仍由用户/OS 负责**。

---

## 8. 迁移规范

### 8.1 如何新增 migration

1. 在 `src/main/db/migrations/` 创建 `00X_xxx.ts`
2. 导出 `m00X_xxx: Migration`
3. 在 `src/main/db/migrations/index.ts` 末尾 `import` 并 push 到数组
4. **禁止修改已发布的版本**

### 8.2 迁移幂等性

每条 SQL 都用 `IF NOT EXISTS`，重复跑不会出错。这是调试 + 回滚的安全网。

### 8.3 迁移事务

`database.ts` 把每个 migration 包在 `db.transaction()` 里，单条失败整个回滚。

### 8.4 迁移历史（独立版 001 → 036）

> 独立版从工具箱拆出时，schema 取自母项目共享链 001→017 演进后的**最终累计状态**，
> 由 `001_library_init` 一次性建齐——所以下表 001 是"结果快照"，002 起才是本仓自己的演进。
> **011 编号断档**：从未被注册，断档原因在 2026-09-22 事故后已不可考，仅存档说明。

| 版本 | 文件                              | 关键变更                                                                                             |
| ---- | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 001  | `001_library_init.ts`             | 独立版初始化：photo 全家桶 + 偏好表一次性建齐（`photo_embeddings` 也在其中，后由 019 删除）         |
| 002  | `002_photo_gaps.ts`               | `last_viewed_at`（最近查看入口）                                                                     |
| 003  | `003_file_dates.ts`               | `fs_created_at` / `fs_modified_at`（排列方式对齐 Eagle）                                             |
| 004  | `004_folder_cover_pin.ts`         | 文件夹密码、封面素材                                                                                 |
| 005  | `005_folder_view_settings.ts`     | 每文件夹独立布局/排列/显示覆盖（含 freeform 枚举位）                                                 |
| 006  | `006_photo_palette.ts`            | 检查器主色板 `palette`（3~5 色 JSON）                                                                |
| 007  | `007_folder_color.ts`             | 文件夹颜色                                                                                           |
| 008  | `008_folder_icon_auto_tags.ts`    | 文件夹 emoji 图标、自动标签                                                                          |
| 009  | `009_freeform_positions.ts`       | 自由网格画布摆放（`photo_freeform_pos`）                                                             |
| 010  | `010_storage_copy.ts`             | `source_path`（拷贝入库溯源）+ `missing_at`（断链标记）                                              |
| 012  | `012_ocr_text.ts`                 | OCR 文字检索（`ocr_text`，tesseract.js chi_sim+eng）                                                 |
| 013  | `013_file_path_index.ts`          | `file_path` 索引（导入去重与路径白名单热路径）                                                       |
| 014  | `014_photo_fts.ts`                | FTS5 trigram 全文索引（`photo_fts`，CJK 子串命中）                                                   |
| 015  | `015_deleted_at_index.ts`         | 回收站 keyset 分页部分索引                                                                           |
| 016  | `016_color_hue_ext.ts`            | 色相桶 `color_hue` 等筛选下推落库前提                                                                |
| 017  | `017_pin_sort_index.ts`           | 置顶分组的分页 ORDER BY 索引                                                                         |
| 018  | `018_doc_text.ts`                 | 文档正文抽取落库（`doc_text`，officeparser 主线）                                                    |
| 019  | `019_drop_photo_embeddings.ts`    | 丢弃 `photo_embeddings`（D-017 下线 CLIP；派生数据可重算）                                           |
| 020  | `020_normalize_ocr_text.ts`       | 回填存量 OCR 文本的汉字间空白                                                                        |
| 021  | `021_photo_vectors.ts`            | 图像向量表 `photo_vectors`（D-021 Chinese-CLIP 回归，512 维 + model 列）                             |
| 022  | `022_photo_fps.ts`                | 视频实测帧率（逐帧步进按真实 fps）                                                                   |
| 023  | `023_photo_annotations.ts`        | 标注 comments[]（Eagle 招牌差异）                                                                    |
| 024  | `024_audio_facts.ts`              | 音频波形（400B 降采样包络）+ BPM 事实列                                                              |
| 025  | `025_source_path_index.ts`        | `source_path` 索引（D-020 重复导入判定）                                                             |
| 026  | `026_smart_album_parent.ts`       | 智能夹树形嵌套：`photo_smart_albums.parent_id` + 索引（D-022 M4）                                     |
| 027  | `027_drop_manual_albums.ts`       | 撤销手动相册：DROP `photo_album_items`/`photo_albums`（D-027，维度对齐 Eagle）                        |
| 028  | `028_tag_starred_sort.ts`         | 标签 `starred` / `sort_order` / `is_group`（标签管理整页）                                            |
| 029  | `029_thumb_error.ts`              | 缩略图失败原因 `thumb_error`                                                                          |
| 030  | `030_analysis_status.ts`          | 五阶段分析状态 `analysis_status` JSON                                                                 |
| 031  | `031_taken_sort_index.ts`         | 拍摄日期排序表达式索引                                                                                |
| 032  | `032_search_bigram.ts`            | 2 字检索：`photo_bigram_content` + `photo_bigram_fts`，触发器随素材写入同步                            |
| 033  | `033_vector_encoding.ts`          | 向量编码标记 `photo_vectors.encoding`（f32/f16，H-05）                                               |
| 034  | `034_ocr_confidence.ts`          | OCR 置信度 `ocr_confidence`（0–100，D-12；旧行 NULL）                                                 |
| 035  | `035_video_shots.ts`             | 视频镜头/关键帧 `photo_video_shots`（D-15）                                                           |
| 036  | `036_log_entries.ts`             | 日志落库表 `log_entries` + ts 索引（I-13 补齐）                                                       |

> 字段细节以每个 migration 文件为准；本文档 §5 模块说明反映**最新累计**状态。
> 2026-09-25 对齐前本文档停在 v11/017，且 014–017 三行还是母项目时代的旧条目——已按实际文件重写。

---

## 9. 未来扩展

预留但未实现：

- **向量检索升级**：库到 5 万+ 时把「全量载入 + 暴力余弦」迁 sqlite-vec（`photo_vectors` 结构沿用，D-021）
- **`rec_recordings.transcript`**：录音转写
- **`tag_tags.icon`**：已有字段，等 UI 接入（color 已随素材库一期接入）
- **`usage_history` 多设备同步**：当前只本地使用，云同步时另起 migration

---

## 10. 性能基线

| 场景                 | 目标    | 实测                 |
| -------------------- | ------- | -------------------- |
| 启动迁移（首次）     | < 500ms | 待测                 |
| 启动迁移（已有库）   | < 50ms  | 待测                 |
| 单条 INSERT          | < 1ms   | 待测                 |
| 全文搜索（10k 片段） | < 50ms  | 待测                 |
| Hub 最近/收藏查询    | < 5ms   | 待测（007 加索引后） |
| 旧 Frond 导入幂等重跑 | < 50ms  | 单测 2 条（dryRun/完整导入/重跑） |

---

## 11. 应用域数据库 `leaf-app.db`（D-035）

> 路径：`<userData>/leaf-app.db`；代码：`src/main/db/appDatabase.ts`、`src/main/db/app-migrations/`。  
> 与资源库域 `library.db` 双域单连接：禁止跨域 JOIN，跨域聚合在 service 层完成。

- 模式：WAL + `foreign_keys = ON` + `synchronous = NORMAL` + `busy_timeout = 5000`。
- 迁移表：`app_meta(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)`；迁移前强制快照、失败自动回滚；版本高于代码时拒绝启动。
- 基线：`001_frond_baseline.ts`（version 1）。
- 表清单：`app_pref_preferences`（全局偏好，`app.*` / `frond.*` 键）、`frond_tag_tags`、`frond_folder_folders`、`frond_snip_snippets`、`frond_snip_snippet_contents`、`frond_snip_tags`、`frond_pom_projects`、`frond_pom_tasks`、`frond_pom_pomodoros`、`frond_note_folders`、`frond_notes`、`frond_reminders`、`frond_usage_records`、`frond_usage_favorites`、`frond_launcher_docs`、`frond_launcher_link_previews`、`frond_shot_index`、`frond_sync_state`、`frond_metrics_events`、`frond_log_entries`；另有 FTS 影子表 `frond_notes_fts` / `frond_reminders_fts`（由触发器同步，导入器不搬运）。
- 不建表：Frond 已废弃的 `rec_*`、`ss_screenshots`、`photo_*`、`wall_*`、`lib_files`、`music_*`、`om_*`、旧 `snip_snippets_fts`。
- 旧库导入：`FrondImportService` 只读源库 → 强制应用域快照 → 单事务按列交集 `INSERT OR IGNORE`；目标表非空整表跳过，偏好只补缺，支持 dryRun。
