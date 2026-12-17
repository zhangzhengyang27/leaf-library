/**
 * Leaf · PhotoRepository
 *
 * Schema: photo_photos / photo_tags（027 起手动相册表已出库，D-027）
 * 014 起标签绑定全局字典 tag_tags（photo_tags.tag_id 存 tag_tags.id），
 * Photo.tags 对外仍暴露「名称数组」（读时 JOIN 解析，兼容旧渲染端契约）。
 *
 * 业务接口：
 * - getPhotos / getPhotoById / getPhotoByPath / addPhoto / addPhotos
 * - updatePhoto / deletePhoto / deletePhotos / clearAllPhotos
 * - restorePhotos / getRecycleBinPhotos / clearRecycleBin
 * - getPhotosByDateSection / getDateSections
 * - searchPhotos / filterPhotosByTags / getFavoritePhotos / getAllTags
 * - toggleFavorite / setRating / setDescription
 * - addTag / removeTag / addTagToPhotos / removeTagFromPhotos
 * - updateProcessingResult / setThumbStatus / getProcessingPending
 * - queryByRules（智能收藏夹）
 */

import { statSync } from 'fs'
import { v4 as uuidv4 } from 'uuid'
import type Database from 'better-sqlite3'
import { database } from '../database'
import { now, chunkIds } from '../repo'
import { TagRepository } from './TagRepository'
import { buildSmartAlbumWhere, type CompiledWhere, type SmartAlbumRules } from '../smartAlbumRules'
import { extOfFileName, hueBucketOf } from '../../../shared/colorHue'
import type { PhashItem } from '../photoSimilarity'
import { kindOfExt, type AssetKind } from '@shared/assetTypes'

import {
  PHOTO_SELECT,
  type PhotoAddMetadata,
  type Photo,
  type PhotoProcessingResult,
  type PhotoRow,
  type PhotoPage
} from './photoTypes'
import { searchPhotosQuery, getSearchPageRankedQuery } from './photoSearch'
import { getPhotosPageQuery, type PageSortCol } from './photoPaging'
import { getLibraryStatsRows, getPhotoStatsDetail } from './photoStats'
import {
  getAllPhashItemsQuery,
  findSimilarPhotosQuery,
  getDuplicatePhotoGroupsQuery
} from './photoSimilarityRepo'
import {
  listAllForStorageScanQuery,
  setMissingFlag,
  relinkPhotoQuery,
  listMissingQuery,
  listMissingDetailsQuery,
  listMissingIdsQuery,
  relinkBatchQuery,
  updateMigrationBatchQuery
} from './photoMissing'
import { basename, getPhotoByIdFromDb, loadPhotos } from './photoRowMapper'
import {
  backfillFileDates,
  backfillFileSizes,
  getAudioFacts,
  getDimensionBackfillPending,
  getFpsBackfillPending,
  getPaletteBackfillPending,
  updateBackfilledDimensions,
  updateBackfilledFps,
  updateBackfilledPalette
} from './photoBackfillRepo'
import {
  clearAllPhotos,
  clearRecycleBin,
  deletePhoto,
  deletePhotos,
  purgeRecycleBinOlderThan,
  restorePhotos
} from './photoRecycleRepo'
import {
  countDocTextPending,
  countOcrPending,
  getProcessingPending,
  listAnalysisFailed,
  listDocTextPending,
  listOcrPending,
  setAnalysisStage,
  setThumbStatus,
  updateDocText,
  updateFileFacts,
  updateOcrText,
  updateProcessingResult
} from './photoAnalysisRepo'
import {
  addTag,
  addTagToPhotos,
  getAllTags,
  removeTag,
  removeTagFromPhotos,
  setTags
} from './photoTagOps'
import { renameFiles } from './photoRenameOps'
import {
  getPhotoByPath,
  getPhotoByPathIncludingDeleted,
  getPhotoBySourcePathIncludingDeleted,
  hasPhotoByPath,
  hasPhotoBySourcePath,
  restoreDeletedByPath
} from './photoPathRepo'
import { replaceFile, updatePhoto } from './photoUpdateRepo'
import {
  getDateSections,
  getPhotoCount,
  getPhotosByDateSection,
  getRecentPhotos,
  getRecentViewedPhotos,
  getUnsortedPhotos,
  setLastViewed,
  sidebarCounts
} from './photoListRepo'
import {
  filterPhotosByTags,
  getFavoritePhotos,
  getPhotosByIds,
  toggleFavorite
} from './photoIdQueryRepo'
import { setDescription, setRating, updatePhotos } from './photoMutationsRepo'
import type { AnalysisStage, AnalysisState } from '@shared/analysis'

export type { PhotoAddMetadata, Photo, PhotoProcessingResult, PhotoRow, PhotoPage, PageSortCol }
export { escapeLike } from './photoSearch'

export class PhotoRepository {
  /** 与本仓库绑定同一 db 的标签字典（避免依赖全局单例，测试可注入） */
  private readonly tagRepo: TagRepository

  constructor(private readonly _db?: Database.Database) {
    this.tagRepo = new TagRepository(_db)
  }

  private get db(): Database.Database {
    return this._db ?? database.handle
  }

  private loadPhotos(rows: PhotoRow[]): Photo[] {
    return loadPhotos(this.db, rows)
  }

  private getBase(where: string, order: string, params: unknown[] = []): Photo[] {
    const rows = this.db
      .prepare(`${PHOTO_SELECT} WHERE ${where} ORDER BY ${order}`)
      .all(...params) as PhotoRow[]
    return this.loadPhotos(rows)
  }

  /** 只取 id（不 JOIN 标签、不映射 Photo）：排名搜索的候选集只需要 id */
  private getBaseIds(where: string, order: string, params: unknown[] = []): string[] {
    const rows = this.db
      .prepare(`SELECT id FROM photo_photos WHERE ${where} ORDER BY ${order}`)
      .all(...params) as Array<{ id: string }>
    return rows.map((r) => r.id)
  }

  /** 全部（按 imported_at DESC） */
  getAll(): Photo[] {
    return this.getBase('deleted_at IS NULL', 'imported_at DESC')
  }

  /** 兼容 PhotoDataStore.getPhotos() */
  getPhotos(): Photo[] {
    return this.getAll()
  }

  getPhotoById(id: string): Photo | undefined {
    return getPhotoByIdFromDb(this.db, id)
  }

  /** 批量重命名 {parent} token 用：folder 名单查一次；文件夹不存在/未分组返回 undefined */
  private folderNameOf(folderId: string): string | undefined {
    const row = this.db.prepare('SELECT name FROM photo_folders WHERE id = ?').get(folderId) as
      { name: string } | undefined
    return row?.name
  }

  getPhotoByPath(filePath: string): Photo | undefined {
    return getPhotoByPath(this.db, filePath)
  }

  hasPhotoByPath(filePath: string): boolean {
    return hasPhotoByPath(this.db, filePath)
  }

  hasPhotoBySourcePath(sourcePath: string): boolean {
    return hasPhotoBySourcePath(this.db, sourcePath)
  }

  getPhotoByPathIncludingDeleted(filePath: string): Photo | undefined {
    return getPhotoByPathIncludingDeleted(this.db, filePath)
  }

  getPhotoBySourcePathIncludingDeleted(sourcePath: string): Photo | undefined {
    return getPhotoBySourcePathIncludingDeleted(this.db, sourcePath)
  }

  private restoreDeletedByPath(filePath: string): Photo | undefined {
    return restoreDeletedByPath(this.db, (id) => this.getPhotoById(id), filePath)
  }

  /** 新建（按 file_path 唯一），返回 Photo；重复路径返回已存在 */
  addPhoto(filePath: string, metadata?: PhotoAddMetadata): Photo {
    const existing = this.getPhotoByPath(filePath)
    if (existing) return existing
    // 同路径素材在回收站（软删）时重新导入 = 恢复：file_path 无 UNIQUE 约束，
    // 直接 INSERT 会造成软删行 + 新活跃行并存。
    // 「必须是普通文件」的校验在 PhotoDataStore 入口层（repository 保持纯数据层）。
    const restored = this.restoreDeletedByPath(filePath)
    if (restored) return restored

    const ts = now()
    const id = uuidv4()
    const fileName = basename(filePath)
    const takenAt = metadata?.createdAt ?? ts
    const kind = metadata?.kind ?? kindOfExt(fileName)

    // 003：文件系统时间在导入时落库（取不到留给回填任务重试）
    // 十五轮 A1：同一 stat 顺带取文件大小（Eagle 卡片/检查器/统计显示真实大小）
    // D-020：copy 模式入库的文件是副本，它的 birthtime 是"这一刻"——原文件的出生时间
    // 由调用方经 metadata.fsCreatedAt 带进来，否则「创建日期」排序整库塌到导入日
    let fsCreatedAt: number | null = metadata?.fsCreatedAt ?? null
    let fsModifiedAt: number | null = null
    let statSize: number | null = null
    try {
      const st = statSync(filePath)
      if (fsCreatedAt == null) {
        fsCreatedAt = Math.round(st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs)
      }
      fsModifiedAt = Math.round(st.mtimeMs)
      statSize = st.size
    } catch {
      /* 文件暂不可达 */
    }
    const fileSize = metadata?.fileSize ?? statSize ?? 0

    this.db
      .prepare(
        `INSERT INTO photo_photos (id, file_path, file_name, file_ext, file_size, width, height, mime_type,
                                   taken_at, imported_at, updated_at, hash, is_favorite, deleted_at,
                                   thumb_status, source, kind, source_url, description, last_viewed_at,
                                   fs_created_at, fs_modified_at, source_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, 0, NULL, 0, ?, ?, ?, ?, NULL, ?, ?, ?)`
      )
      .run(
        id,
        filePath,
        fileName,
        extOfFileName(fileName),
        fileSize,
        metadata?.width ?? null,
        metadata?.height ?? null,
        takenAt,
        ts,
        metadata?.modifiedAt ?? ts,
        metadata?.source ?? 'manual',
        kind,
        metadata?.sourceUrl ?? null,
        metadata?.description ?? null,
        fsCreatedAt,
        fsModifiedAt,
        metadata?.sourcePath ?? null
      )

    return this.getPhotoById(id)!
  }

  /** 批量添加（返回 newPhotos[]）。整批包在单事务里：
   *  旧实现逐条 autocommit，导入 1 万文件 = 1 万次隐式事务同步阻塞主进程，
   *  且中途失败已插入的行不回滚（入库一半的状态） */
  addPhotos(filePaths: string[], metadataMap?: Map<string, PhotoAddMetadata>): Photo[] {
    const out: Photo[] = []
    // 分批事务（200/批）：整批单事务在误选大目录的超大导入下会撑爆
    // SQLite 内存直至 SIGTRAP（实测 33 万行提交时崩溃）；
    // 200/批保持「批内原子 + 有界内存」，导入比逐条 autocommit 快两个数量级
    const BATCH = 200
    for (const batch of chunkIds(filePaths, BATCH)) {
      const tx = this.db.transaction(() => {
        for (const p of batch) {
          const m = metadataMap?.get(p)
          const before = this.getPhotoByPath(p)
          const photo = this.addPhoto(p, m)
          if (!before) out.push(photo)
        }
      })
      tx()
    }
    return out
  }

  /** 置顶/取消置顶（004，视图内置顶项优先展示） */
  setPinned(id: string, pinned: boolean): Photo | undefined {
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    this.db
      .prepare(`UPDATE photo_photos SET pinned_at = ? WHERE id = ?`)
      .run(pinned ? Date.now() : null, id)
    return this.getPhotoById(id)
  }

  // —— 存量回填（实现见 photoBackfillRepo.ts） ——

  backfillFileDates(batchSize = 200): number {
    return backfillFileDates(this.db, batchSize)
  }

  backfillFileSizes(batchSize = 200): number {
    return backfillFileSizes(this.db, batchSize)
  }

  getDimensionBackfillPending(limit = 100): Array<{ id: string; file_path: string }> {
    return getDimensionBackfillPending(this.db, limit)
  }

  updateBackfilledDimensions(id: string, width: number, height: number): void {
    updateBackfilledDimensions(this.db, id, width, height)
  }

  getPaletteBackfillPending(limit = 100): Array<{ id: string }> {
    return getPaletteBackfillPending(this.db, limit)
  }

  updateBackfilledPalette(id: string, palette: string[]): void {
    updateBackfilledPalette(this.db, id, palette)
  }

  getFpsBackfillPending(limit = 100): Array<{ id: string; file_path: string }> {
    return getFpsBackfillPending(this.db, limit)
  }

  getAudioFacts(
    id: string
  ): { waveform: Uint8Array | null; bpm: number | null; durationMs: number | null } | null {
    return getAudioFacts(this.db, id)
  }

  updateBackfilledFps(id: string, fps: number): void {
    updateBackfilledFps(this.db, id, fps)
  }

  /**
   * 部分更新（字段白名单见 photoUpdateRepo.ts）。
   */
  updatePhoto(
    id: string,
    updates: Partial<
      Pick<Photo, 'width' | 'height' | 'isFavorite' | 'lastViewedAt' | 'sourceUrl' | 'tags'>
    >
  ): Photo | undefined {
    return updatePhoto(this.db, this.tagRepo, (pid) => this.getPhotoById(pid), id, updates)
  }

  /** round20：替换文件（保留全部元数据，实现见 photoUpdateRepo.ts） */
  replaceFile(
    id: string,
    updates: {
      filePath: string
      fileName: string
      fileSize: number
      width?: number
      height?: number
      hash?: string
      phash?: string
      kind?: AssetKind
      durationMs?: number
    }
  ): Photo | undefined {
    return replaceFile(this.db, (pid) => this.getPhotoById(pid), id, updates)
  }

  // —— 软删除 / 回收站 ——

  deletePhoto(id: string): boolean {
    return deletePhoto(this.db, id)
  }

  deletePhotos(ids: string[]): number {
    return deletePhotos(this.db, ids)
  }

  getRecycleBinPhotos(): Photo[] {
    return this.getBase('deleted_at IS NOT NULL', 'deleted_at DESC')
  }

  /** 从回收站恢复（软删除反向） */
  restorePhotos(ids: string[]): number {
    return restorePhotos(this.db, ids)
  }

  /**
   * 清空回收站：硬删除行 + 孤儿标签关联 + 孤儿语义向量 + 自由网格摆放孤儿行，
   * 并回退标签 usage_count，返回被清理的 photo id
   * （调用方负责清理缩略图目录）
   */
  clearRecycleBin(): string[] {
    return clearRecycleBin(this.db, this.tagRepo)
  }

  /** B-13：按保留期清理回收站（0 = 关闭自动清理；调用方负责清缩略图） */
  purgeRecycleBinOlderThan(days: number): string[] {
    return purgeRecycleBinOlderThan(this.db, this.tagRepo, days)
  }

  clearAllPhotos(): void {
    clearAllPhotos(this.db)
  }

  /** 按 dateSection 分组 */
  getPhotosByDateSection(): Map<string, Photo[]> {
    return getPhotosByDateSection(() => this.getAll())
  }

  getDateSections(): string[] {
    return getDateSections(this.db)
  }

  // —— 搜索 / 筛选 / 侧栏入口（实现见 photoListRepo.ts） ——

  /** 未分类：不在任何文件夹里的素材 */
  getUnsortedPhotos(): Photo[] {
    return getUnsortedPhotos(this.db, (rows) => this.loadPhotos(rows))
  }

  /** 最近添加（按 imported_at DESC） */
  getRecentPhotos(limit = 200): Photo[] {
    return getRecentPhotos(this.db, (rows) => this.loadPhotos(rows), limit)
  }

  /** 最近查看（按 last_viewed_at DESC，仅已记录的） */
  getRecentViewedPhotos(limit = 200): Photo[] {
    return getRecentViewedPhotos(this.db, (rows) => this.loadPhotos(rows), limit)
  }

  sidebarCounts(): { all: number; untagged: number; recentViewed: number } {
    return sidebarCounts(this.db)
  }

  /** 标记查看（打开素材/视图时调用，驱动「最近查看」入口） */
  setLastViewed(id: string): void {
    setLastViewed(this.db, id)
  }

  searchPhotos(query: string, opts?: { alias?: boolean }): Photo[] {
    return searchPhotosQuery(this.db, (w, o, p) => this.getBase(w, o, p), query, opts)
  }

  getSearchPageRanked(opts: {
    where: string
    params?: unknown[]
    query: string
    limit?: number
    alias?: boolean
    cursor?: string | null
  }): PhotoPage {
    return getSearchPageRankedQuery(
      this.db,
      (w, o, p) => this.getBaseIds(w, o, p),
      (rows) => this.loadPhotos(rows),
      opts
    )
  }

  getPhotosPage(opts: {
    where: string
    params?: unknown[]
    sort?: PageSortCol
    desc?: boolean
    cursor?: string | null
    limit?: number
  }): PhotoPage {
    return getPhotosPageQuery(this.db, (rows) => this.loadPhotos(rows), opts)
  }

  // —— OCR / 分析阶段 / 文档正文（实现见 photoAnalysisRepo.ts） ——

  /** F12/D-12：保存 OCR 结果与置信度（null=清除回待识别；''=已识别但无文字） */
  updateOcrText(id: string, text: string | null, confidence?: number | null): Photo | undefined {
    return updateOcrText(this.db, (pid) => this.getPhotoById(pid), id, text, confidence)
  }

  /** F12：待识别清单（图片、缩略图就绪、未识别），批上限 limit */
  listOcrPending(limit = 500): Array<{ id: string; filePath: string }> {
    return listOcrPending(this.db, limit)
  }

  countOcrPending(): number {
    return countOcrPending(this.db)
  }

  setAnalysisStage(
    id: string,
    stage: AnalysisStage,
    state: AnalysisState,
    error?: string | null
  ): Photo | undefined {
    return setAnalysisStage(this.db, (pid) => this.getPhotoById(pid), id, stage, state, error)
  }

  listAnalysisFailed(limit = 200): Array<{
    photoId: string
    fileName: string
    filePath: string
    stage: AnalysisStage
    error: string
    at: number
  }> {
    return listAnalysisFailed(this.db, limit)
  }

  updateDocText(id: string, text: string | null): Photo | undefined {
    return updateDocText(this.db, (pid) => this.getPhotoById(pid), id, text)
  }

  listDocTextPending(limit = 200): Array<{ id: string; filePath: string }> {
    return listDocTextPending(this.db, limit)
  }

  countDocTextPending(): number {
    return countDocTextPending(this.db)
  }

  // —— 批量取 / 标签筛选 / 收藏（实现见 photoIdQueryRepo.ts） ——

  /** 按 id 批量取（导出/拖出等），保持入参顺序，标签一次批量解析；分块防参数超限 */
  getPhotosByIds(ids: string[]): Photo[] {
    return getPhotosByIds(this.db, ids)
  }

  /** 按标签名筛选（全部包含） */
  filterPhotosByTags(tags: string[]): Photo[] {
    return filterPhotosByTags(
      this.db,
      () => this.getAll(),
      (w, o, p) => this.getBase(w, o ?? 'imported_at DESC', p),
      tags
    )
  }

  getFavoritePhotos(): Photo[] {
    return getFavoritePhotos((w, o, p) => this.getBase(w, o ?? 'imported_at DESC', p))
  }

  toggleFavorite(id: string): Photo | undefined {
    return toggleFavorite(
      (pid) => this.getPhotoById(pid),
      (pid, u) => this.updatePhoto(pid, u),
      id
    )
  }

  // —— 批量重命名（五期，实现见 photoRenameOps.ts）：磁盘改名 + DB 同步 ——

  renameFiles(
    items: Array<{ id: string; pattern?: string; start?: number; name?: string }>,
    opts?: { libraryName?: string }
  ): {
    renamed: Array<{ id: string; fileName: string; filePath: string }>
    conflicts: Array<{ id: string; fileName: string }>
  } {
    return renameFiles(
      this.db,
      (id) => this.getPhotoById(id),
      (folderId) => this.folderNameOf(folderId),
      items,
      opts
    )
  }

  // —— 评分 / 描述（实现见 photoMutationsRepo.ts） ——

  setRating(id: string, rating: number): Photo | undefined {
    return setRating(this.db, (pid) => this.getPhotoById(pid), id, rating)
  }

  setDescription(id: string, description: string): Photo | undefined {
    return setDescription(this.db, (pid) => this.getPhotoById(pid), id, description)
  }

  /** 批量更新（评分/描述/收藏等）：单事务一次 UPDATE ... WHERE id IN，替代逐张 IPC */
  updatePhotos(
    ids: string[],
    updates: Partial<Pick<Photo, 'rating' | 'description' | 'isFavorite' | 'lastViewedAt'>>
  ): Photo[] {
    return updatePhotos(this.db, (idList) => this.getPhotosByIds(idList), ids, updates)
  }

  // —— 标签（字典化写入，实现见 photoTagOps.ts） ——

  addTag(id: string, tag: string): Photo | undefined {
    return addTag(this.db, this.tagRepo, (pid) => this.getPhotoById(pid), id, tag)
  }

  removeTag(id: string, tagName: string): Photo | undefined {
    return removeTag(this.db, this.tagRepo, (pid) => this.getPhotoById(pid), id, tagName)
  }

  addTagToPhotos(ids: string[], tag: string): number {
    return addTagToPhotos(this.db, this.tagRepo, ids, tag)
  }

  setTags(id: string, tagNames: string[]): Photo | undefined {
    return setTags(this.db, this.tagRepo, (pid) => this.getPhotoById(pid), id, tagNames)
  }

  removeTagFromPhotos(ids: string[], tagName: string): number {
    return removeTagFromPhotos(this.db, this.tagRepo, ids, tagName)
  }

  /** 图库在用的标签名（去重排序） */
  getAllTags(): string[] {
    return getAllTags(this.db)
  }

  getPhotoCount(): number {
    return getPhotoCount(this.db)
  }

  /** 库统计（六期 MCP 用，审查改 SQL 聚合：全量 getPhotos 在大库只为计数太重） */
  getLibraryStats(): {
    total: number
    byKind: Record<string, number>
    favorites: number
    firstImportedAt: number | null
    lastImportedAt: number | null
  } {
    return getLibraryStatsRows(this.db)
  }

  /** 库统计扩展维度（阶段 4.5 统计面板：类型/格式/大小/导入趋势/评分分布） */
  getStatsDetail(): {
    total: number
    favorites: number
    totalSize: number
    totalDuration: number
    byKind: Record<string, number>
    byFormat: Array<{ format: string; count: number }>
    bySize: Array<{ label: string; count: number }>
    importTrend: Array<{ month: string; count: number }>
    ratingDist: Array<{ rating: number; count: number }>
  } {
    return getPhotoStatsDetail(this.db)
  }

  // —— 处理管线（AssetProcessingService 回填，实现见 photoAnalysisRepo.ts） ——

  updateProcessingResult(id: string, result: PhotoProcessingResult): void {
    updateProcessingResult(this.db, id, result)
  }

  updateFileFacts(
    id: string,
    facts: { size: number; width: number | null; height: number | null }
  ): void {
    updateFileFacts(this.db, id, facts)
  }

  setThumbStatus(id: string, status: 0 | 1 | 2, error?: string | null): void {
    setThumbStatus(this.db, (pid) => this.getPhotoById(pid), id, status, error)
  }

  getProcessingPending(limit?: number, statusOnly = false): Photo[] {
    return getProcessingPending(this.db, (rows) => this.loadPhotos(rows), limit, statusOnly)
  }

  // —— 智能收藏夹 ——

  /**
   * 智能夹取数。M4（D-022）起支持嵌套：ancestorWheres 是祖先链各夹独立编译出的
   * WHERE 片段（buildSmartAlbumWhere 产物），按 AND 求交——Eagle 口径「子级命中 =
   * 子级规则 AND 全部祖先规则」。片段各自独立编译（各自带参数），拼回时占位符
   * 顺序 = params 拼接顺序，绑定参数不会串位；祖先里空规则编译为 1=1，天然不约束。
   */
  queryByRules(rules: SmartAlbumRules, ancestorWheres: CompiledWhere[] = []): Photo[] {
    const { whereSql, params } = buildSmartAlbumWhere(rules)
    const allParams = [...params, ...ancestorWheres.flatMap((w) => w.params)]
    const conds = [
      'deleted_at IS NULL',
      `(${whereSql})`,
      ...ancestorWheres.map((w) => `(${w.whereSql})`)
    ]
    let photos = this.getBase(conds.join(' AND '), 'imported_at DESC', allParams)
    // 色相桶需在 JS 侧按主色计算过滤（SQLite 不便计算色相）；
    // 祖先维的颜色约束已由各自的 SQL 谓词（color_hue = ?）下推，无需重复
    if (rules.colorHue) {
      photos = photos.filter((p) => hueBucketOf(p.colorDominant) === rules.colorHue)
    }
    return photos
  }

  /** B-08：连接级写入代数。任何 INSERT/UPDATE/DELETE 都会让 total_changes 增长，
   *  智能夹计数缓存据此失效，不需要在每个写路径手工清缓存。 */
  dataVersion(): number {
    const row = this.db.prepare('SELECT total_changes() AS v').get() as { v: number }
    return row.v
  }

  /**
   * B-08：智能夹计数。只走 COUNT(*) 不取行；色相桶仍需 JS 过滤（极少见），
   * 此时退回 queryByRules 再取长度，避免两套色相判定漂移。
   */
  countByRules(rules: SmartAlbumRules, ancestorWheres: CompiledWhere[] = []): number {
    if (rules.colorHue) return this.queryByRules(rules, ancestorWheres).length
    const { whereSql, params } = buildSmartAlbumWhere(rules)
    const allParams = [...params, ...ancestorWheres.flatMap((w) => w.params)]
    const conds = [
      'deleted_at IS NULL',
      `(${whereSql})`,
      ...ancestorWheres.map((w) => `(${w.whereSql})`)
    ]
    const row = this.db
      .prepare(`SELECT COUNT(*) AS c FROM photo_photos WHERE ${conds.join(' AND ')}`)
      .get(...allParams) as { c: number }
    return row.c
  }

  // —— 以图搜图 / 相似查重（二期） ——

  /** 全库已算好 phash 的图片（相似度计算的输入） */
  getAllPhashItems(): PhashItem[] {
    return getAllPhashItemsQuery(this.db)
  }

  /** 以图搜图：与指定图片相似（汉明距离 ≤ threshold），按距离升序 */
  findSimilarPhotos(photoId: string, threshold = 10): Array<{ photo: Photo; distance: number }> {
    return findSimilarPhotosQuery(this.db, (id) => this.getPhotoById(id), photoId, threshold)
  }

  getDuplicatePhotoGroups(
    threshold = 10,
    opts?: { mode?: 'phash' | 'hash'; photoIds?: string[] }
  ): Photo[][] {
    return getDuplicatePhotoGroupsQuery(this.db, (id) => this.getPhotoById(id), threshold, opts)
  }

  // —— F11：库拷贝式存储 / 断链 ——

  /** 全库（未删除）路径清单：断链扫描 / 迁移器的输入 */
  listAllForStorageScan(): Array<{ id: string; filePath: string; missingAt: number | null }> {
    return listAllForStorageScanQuery(this.db)
  }

  /** 断链标记（missingAt=null 恢复正常） */
  setMissing(id: string, missingAt: number | null): void {
    setMissingFlag(this.db, id, missingAt)
  }

  /** 重新定位：换绑到新路径并清除断链标记（元数据保留）。file_ext 同步维护（审查 P2-10） */
  relinkPhoto(id: string, newPath: string, sourcePath?: string): Photo | undefined {
    return relinkPhotoQuery(this.db, (pid) => this.getPhotoById(pid), id, newPath, sourcePath)
  }

  /** F17：断链素材清单（库目录移动修复的输入） */
  listMissing(): Array<{ id: string; filePath: string }> {
    return listMissingQuery(this.db)
  }

  /** B-15：批量重定位按文件名/大小/哈希匹配，需要断链条目的名称、大小与内容哈希 */
  listMissingDetails(): Array<{
    id: string
    fileName: string
    fileSize: number | null
    hash: string | null
  }> {
    return listMissingDetailsQuery(this.db)
  }

  listMissingIds(): string[] {
    return listMissingIdsQuery(this.db)
  }

  /** F17：批量换绑（事务；newPath 换绑 + 清 missing_at）。file_ext 同步维护（审查 P2-10） */
  relinkBatch(batch: Array<{ id: string; newPath: string }>): number {
    return relinkBatchQuery(this.db, batch)
  }

  /** 迁移器批量换绑（copy 入库后）：事务更新 file_path/file_name/source_path */
  updateMigrationBatch(
    batch: Array<{ id: string; filePath: string; fileName: string; sourcePath: string }>
  ): void {
    updateMigrationBatchQuery(this.db, batch)
  }
}

/** LIKE 通配符转义（% _ \） */
export const photoRepository = new PhotoRepository()
