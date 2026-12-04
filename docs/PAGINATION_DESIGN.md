# 素材列表分页化改造 · 前置设计

> 状态（2026-12-04）：阶段 0 主进程原语已实现；阶段 1–3 渲染层已接线
> （主视图 / 回收站 / 收藏 / 文件夹 / 搜索默认走 `getPage`，筛选下推 SQL，
> 逐视图回滚开关保留）。H-02 剩余的是**规模实测验收**与派生视图的边界说明，
> 不是“从零接分页”。
> 关联：审查报告「10 万级素材库」规模化项；DB 审查 P1-9（无分页/无 FTS）。
> FTS 部分已先行落地（m014 + `searchPhotos` 混合搜索），本文只覆盖分页。

## 1. 现状与瓶颈

```
loadPhotos() → photos:getByDateSection → getPhotosByDateSection() = getAll() 整表
            → 渲染层重建 allPhotos + photoIndex
loadUnsorted/loadRecent/loadRecycleBin/album/folder/smartAlbum → 5 个池各自全量
usePhotoFilters.displaySections → 全池 15 谓词过滤 + 排序 + 按日期分组（JS 侧）
```

10 万级库的代价：每次刷新把整表经 IPC 结构化克隆（数百 MB 级峰值）；
筛选每次变化全池 O(N×谓词数)；6 个池常驻内存。

渲染层窗口化渲染（PhotoGrid/PhotoListView）已经解决「画多少 DOM」，
但没解决「传多少数据、算多少谓词」。瓶颈必须从数据层拆掉。

## 2. 目标架构

```
渲染层视图窗口 ──getPage(cursor, limit)──▶ 主进程 SQL：WHERE(筛选下推) + ORDER BY + LIMIT
      ▲                                        │
      └──────── items + nextCursor + total ────┘
```

- **keyset 分页**（`(sort_col, rowid)` 复合游标），不用 OFFSET：
  深页码不衰减、插入/删除不漂移错页。
- 筛选与排序下推 SQL；渲染层只保留「已加载窗口」的 photoIndex（O(1) byIds
  保留，服务于选中/拖拽/键盘导航）。
- 计数走 `COUNT(*)`（同 WHERE），统计与列表彻底分离。

## 3. 游标协议

- 游标 = `base64url(JSON { p, ks: [...], r })`：`p` 为置顶分组，`ks` 为本次
  排序键值数组，`r` 为 rowid；对渲染层不透明。
- 元组比较：`(pinned, k0[, k1], rowid)` 字典序；key 表达式由主进程按本次
  sort 查表取得，渲染层不能注入 SQL 片段。
- **排序列使用非空表达式**（`COALESCE` / 派生列）；`taken_at` 等可空列暂不
  直接开放（keyset 下 NULL 比较是经典坑）。
- 非法游标 / 键值数量不匹配：降级为首页 + console.warn（不抛错，列表永不因
  游标损坏而空白）。
- 排序一致性约束：游标比较的 COLLATE 必须与 ORDER BY 完全一致
  （当前全部 BINARY，无 NOCASE 特例）。

## 4. API（已实现：PhotoRepository.getPhotosPage）

```ts
interface PhotoPage { items: Photo[]; nextCursor: string | null; total: number }

getPhotosPage(opts: {
  where: string; params?: unknown[]      // 主进程内部构造，不透出到 IPC
  sort?: PageSortCol                     // imported_at/file_name/file_size/rating/
                                         // modified/created/extension/dimensions/duration/deleted_at
  desc?: boolean                         // 默认 true
  cursor?: string | null
  limit?: number                         // 1..500，默认 100（fetch limit+1 探测 hasMore）
})
```

**IPC 契约（阶段 1 接线，请求必须是语义形状、where 由主进程构造）：**

```ts
'photos:getPage' (req: {
  view: 'all' | 'trash' | 'favorites' | 'folder' | 'search'
  folderId?: string; query?: string
  sort?: string; desc?: boolean; cursor?: string; limit?: number
  filters?: SmartAlbumRules              // 维度筛选语义 spec，不含 SQL
}) => PhotoPage
```

安全约束：IPC 只收语义参数；where/params 一律主进程拼装（与现有
`resolveAssetPath`/pathPolicy 同一信任模型——渲染层不可传 SQL 片段）。

## 5. 分阶段迁移

| 阶段 | 内容                                                                                                               | 状态 / 判定标准                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 0    | 仓储原语 + 测试；设计文档                                                                                          | 已完成；游标遍历无重无漏                                                                                           |
| 1    | IPC `photos:getPage` 接线；「全部」视图改为窗口取数（按 fetched 顺序就地分组）；回收站/收藏/文件夹/搜索暂维持全量  | 已完成；主池默认 `MAIN_PAGE_SIZE=500`，`leaf:use-paged-main=0` 回滚                                                |
| 2    | 回收站/收藏/文件夹/搜索四视图换 getPage（search 复用 FTS/筛选 where 构造器）；池缩小                               | 已完成；四个池各有独立游标与 `leaf:use-paged-<view>` 回滚开关                                                      |
| 3    | usePhotoFilters 只保留「窗口内二次过滤」（智能收藏夹等仍在主进程 queryByRules 内下推）；删除整表 getAll/loadPhotos | 已接线；维度筛选 `buildFiltersSpec → getPage.filters` 下推 SQL。回滚路径与地图/查重/相似/随机仍保留全量派生，见 §7 |

**当前实现落点（2026-12-04）：**

- 渲染层：`usePhotoData.ts`（五个池的 `load*Page` / `loadMore*`）、
  `usePhotoFilters.ts`（`canPageMain` 门控、`reloadPagedPoolForSpec`）、
  `index.vue`（滚动触底 → `onLoadMore`）。
- 主进程：`photos:getPage` 只收语义参数；`PhotoRepository.getPhotosPage`
  负责 keyset 游标、排序白名单、`fetch limit+1` 探测 hasMore。
- IPC 形状：`photosSchemas.getPage` 校验 view 枚举、limit 1..500、拒绝未知字段
  （渲染层不可注入 `where`）。
- 回滚：`leaf:use-paged-main` / `-trash` / `-favorites` / `-folder` / `-search`
  设为 `'0'` 即逐视图回退全量路径；H-01 行虚拟滚动（网格 + 自适应）
  另有 `leaf:use-virtual-grid=0` 回退到 300 张增量窗口。瀑布流/列表仍是
  增量窗口 + `content-visibility`，不在本轮真虚拟化范围内。

**H-02 尚未收口：**

- 5 万 / 10 万库的冷启动时间与内存峰值需要在真实库上实测，当前只有单测与
  类型/构建门禁，不能把“目标”写成“结论”。
- 地图 / 查重 / 相似 / 随机视图从全库派生，仍依赖 `allPhotos` 全量池；
  它们不是列表分页漏接，而是算法本身需要全库候选（后续若要压内存，
  需把这些视图改成独立的分页/采样接口）。

## 6. 不变式（阶段 1-3 必须守住）

1. **选中/拖拽/键盘导航的 O(1) 索引不消失**：photoIndex 只覆盖已加载窗口，
   byIds 对未加载 id 返回空——调用方需容忍（当前拖出/导出已按 id 走
   `getPhotosByIds` 主进程路径，不受影响）。
2. **统计数字永远来自 SQL 聚合**（getLibraryStats），不来自池长度。
3. **搜索框是服务端搜索**（FTS），渲染层 matchKeyword 只做窗口内即时高亮过滤，
   逐步退役全池 matchKeyword。
4. 回滚开关：阶段 1-2 每个视图保留 `leaf:use-paged-<view>` pref 开关，
   出问题可逐视图回退全量路径。

## 7. 已知取舍

- keyset 游标不支持「跳转到第 N 页」（Eagle 的列表本身没有页码跳转，无碍）。
- 窗口化取数后「按日期分组」需要在渲染层按 fetched 顺序就地分组（阶段 1 实现），
  不再依赖主进程 groupByDate。
- file_name 排序为 BINARY（与现库行为一致）；NOCASE 需求出现时排序列与游标
  同步加 COLLATE，协议不变。
