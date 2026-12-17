import { randomUUID } from 'node:crypto'
import {
  photoRepository,
  type Photo,
  type PhotoProcessingResult,
  type PhotoRepository
} from '../db/repos/PhotoRepository'
import { smartAlbumRepository, type SmartAlbum } from '../db/repos/SmartAlbumRepository'
import {
  photoFolderRepository,
  type FolderDeleteSnapshot,
  type PhotoFolder
} from '../db/repos/PhotoFolderRepository'
import type { FolderDeleteImpact, FolderDeleteResult } from '@shared/types'
import type { SmartAlbumRules } from '../db/smartAlbumRules'
import { activeRoot } from '../modules/libraryRegistry'
import { stripSemanticSnapshot } from '../services/semanticRules'
import { PhotoFileStore, type ImportAddOptions, type ImportMeta } from './photoFileStore'
import { SmartAlbumReadService } from './smartAlbumReadService'

export type { Photo, SmartAlbum, SmartAlbumRules, PhotoFolder }
export type { ImportAddOptions, ImportMeta }
export type { ImportDuplicatePolicy } from '@shared/importTypes'

/**
 * PhotoDataStore — 素材库主进程数据门面：组合仓储层与文件级/智能夹读服务。
 * 文件级操作见 photoFileStore.ts，智能夹读取与计数见 smartAlbumReadService.ts。
 */
export class PhotoDataStore {
  private readonly files = new PhotoFileStore()
  private readonly smartAlbums = new SmartAlbumReadService()
  private readonly folderDeleteUndo = new Map<
    string,
    { snapshot: FolderDeleteSnapshot; expiresAt: number; libraryRoot: string }
  >()
  /** 提示条承诺 10 秒；主进程多留 2 秒，兜住渲染层排队/IPC 延迟 */
  private static readonly FOLDER_DELETE_UNDO_TTL_MS = 12_000
  private static readonly FOLDER_DELETE_UNDO_MAX = 10
  getPhotos(): Photo[] {
    return photoRepository.getPhotos()
  }

  getPhotoByPath(filePath: string): Photo | undefined {
    return photoRepository.getPhotoByPath(filePath)
  }

  /** 含回收站软删行（回收站素材预览走 image://video://rawfile:// 与 readTextFile 时用） */
  getPhotoByPathIncludingDeleted(filePath: string): Photo | undefined {
    return photoRepository.getPhotoByPathIncludingDeleted(filePath)
  }

  getPhotoById(id: string): Photo | undefined {
    return photoRepository.getPhotoById(id)
  }

  addPhoto(filePath: string, metadata?: { width?: number; height?: number }): Photo {
    return this.files.addPhoto(filePath, metadata)
  }

  addPhotos(
    filePaths: string[],
    metadataMap?: Map<string, ImportMeta>,
    options?: ImportAddOptions
  ): Photo[] {
    return this.files.addPhotos(filePaths, metadataMap, options)
  }

  isInsideLibrary(p: string): boolean {
    return this.files.isInsideLibrary(p)
  }

  copyIntoLibrary(srcPath: string, nameOverride?: string): string | null {
    return this.files.copyIntoLibrary(srcPath, nameOverride)
  }

  scanMissing(): Promise<{
    missing: number
    restored: number
    scanned: number
    /** 扫完之后**当前**断链条目总数：missing 只报本次新标记的，重复扫描时会是 0 */
    remaining: number
  }> {
    return this.files.scanMissing()
  }

  moveMissingToTrash(): number {
    return this.files.moveMissingToTrash()
  }

  relinkPhoto(id: string, newPath: string): Photo | undefined {
    return this.files.relinkPhoto(id, newPath)
  }

  relinkMissingFromFolder(root: string): Promise<{
    matched: number
    unmatched: number
    failed: number
    unmatchedNames: string[]
  }> {
    return this.files.relinkMissingFromFolder(root)
  }

  repairMovedLibrary(
    oldRoot: string,
    dryRun: boolean
  ): { missing: number; repairable: number; repaired: number } {
    return this.files.repairMovedLibrary(oldRoot, dryRun)
  }

  materializeIntoLibrary(photoId: string): string {
    return this.files.materializeIntoLibrary(photoId)
  }

  migrateIntoLibrary(opts: { dryRun: boolean }): Promise<{
    scanned: number
    candidates: number
    totalSize: number
    copied: number
    failed: number
  }> {
    return this.files.migrateIntoLibrary(opts)
  }
  updatePhoto(
    id: string,
    updates: Partial<
      Pick<Photo, 'width' | 'height' | 'isFavorite' | 'lastViewedAt' | 'sourceUrl' | 'tags'>
    >
  ): Photo | undefined {
    return photoRepository.updatePhoto(id, updates)
  }

  updatePhotos(
    ids: string[],
    updates: Partial<Pick<Photo, 'rating' | 'description' | 'isFavorite' | 'lastViewedAt'>>
  ): Photo[] {
    return photoRepository.updatePhotos(ids, updates)
  }

  /** round20：替换文件（保留元数据） */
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
      kind?: import('@shared/assetTypes').AssetKind
      durationMs?: number
    }
  ): Photo | undefined {
    return photoRepository.replaceFile(id, updates)
  }

  deletePhoto(id: string): boolean {
    return photoRepository.deletePhoto(id)
  }

  deletePhotos(ids: string[]): number {
    return photoRepository.deletePhotos(ids)
  }

  getPhotosByDateSection(): Map<string, Photo[]> {
    return photoRepository.getPhotosByDateSection()
  }

  getDateSections(): string[] {
    // 轻量 SQL 版（审查 P3-20）：旧实现全量加载 + JS 分组只为取组名列表
    return photoRepository.getDateSections()
  }

  getPhotosByIds(ids: string[]): Photo[] {
    return photoRepository.getPhotosByIds(ids)
  }

  // —— §3 L4 / §2.B 固定入口：未分类 / 最近添加 / 最近查看 ——

  getUnsortedPhotos(): Photo[] {
    return photoRepository.getUnsortedPhotos()
  }

  getRecentPhotos(limit?: number): Photo[] {
    return photoRepository.getRecentPhotos(limit)
  }

  getRecentViewedPhotos(limit?: number): Photo[] {
    return photoRepository.getRecentViewedPhotos(limit)
  }

  sidebarCounts(): { all: number; untagged: number; recentViewed: number } {
    return photoRepository.sidebarCounts()
  }

  setLastViewed(id: string): void {
    photoRepository.setLastViewed(id)
  }

  searchPhotos(query: string, opts?: { alias?: boolean }): Photo[] {
    return photoRepository.searchPhotos(query, opts)
  }

  filterPhotosByTags(tags: string[]): Photo[] {
    return photoRepository.filterPhotosByTags(tags)
  }

  getFavoritePhotos(): Photo[] {
    return photoRepository.getFavoritePhotos()
  }

  toggleFavorite(id: string): Photo | undefined {
    return photoRepository.toggleFavorite(id)
  }

  setRating(id: string, rating: number): Photo | undefined {
    return photoRepository.setRating(id, rating)
  }

  setDescription(id: string, description: string): Photo | undefined {
    return photoRepository.setDescription(id, description)
  }

  addTag(id: string, tag: string): Photo | undefined {
    return photoRepository.addTag(id, tag)
  }

  removeTag(id: string, tag: string): Photo | undefined {
    return photoRepository.removeTag(id, tag)
  }

  addTagToPhotos(ids: string[], tag: string): number {
    return photoRepository.addTagToPhotos(ids, tag)
  }

  removeTagFromPhotos(ids: string[], tag: string): number {
    return photoRepository.removeTagFromPhotos(ids, tag)
  }

  getAllTags(): string[] {
    return photoRepository.getAllTags()
  }

  getPhotoCount(): number {
    return photoRepository.getPhotoCount()
  }

  countOcrPending(): number {
    return photoRepository.countOcrPending()
  }

  /** 阶段 4.5 统计面板：扩展维度聚合 */
  getStatsDetail(): ReturnType<PhotoRepository['getStatsDetail']> {
    return photoRepository.getStatsDetail()
  }

  clearAllPhotos(): void {
    photoRepository.clearAllPhotos()
  }

  // —— 回收站 ——

  getRecycleBinPhotos(): Photo[] {
    return photoRepository.getRecycleBinPhotos()
  }

  restorePhotos(ids: string[]): number {
    return photoRepository.restorePhotos(ids)
  }

  /** 清空回收站：删行 + 删**库内**副本（只删落在库根内的普通文件） */
  clearRecycleBin(): string[] {
    return this.files.clearRecycleBin()
  }

  /** B-13：按保留期清理回收站（days<=0 = 不清理），字节删除口径与 clearRecycleBin 一致 */
  purgeRecycleBinOlderThan(days: number): string[] {
    return this.files.purgeRecycleBinOlderThan(days)
  }
  // —— 智能文件夹 ——

  listSmartAlbums(): SmartAlbum[] {
    return smartAlbumRepository.list()
  }

  createSmartAlbum(name: string, rules: SmartAlbumRules, parentId?: string | null): SmartAlbum {
    return smartAlbumRepository.create(name, stripSemanticSnapshot(rules), parentId)
  }

  updateSmartAlbum(
    id: string,
    updates: { name?: string; rules?: SmartAlbumRules; parentId?: string | null }
  ): SmartAlbum | undefined {
    if (!updates.rules) return smartAlbumRepository.update(id, updates)
    return smartAlbumRepository.update(id, {
      ...updates,
      rules: stripSemanticSnapshot(updates.rules)
    })
  }

  /** M4：移动智能夹到目标父级（null = 根级）；环防护在 repo（中文错误直出 toast） */
  moveSmartAlbum(id: string, parentId: string | null): SmartAlbum | undefined {
    return smartAlbumRepository.moveTo(id, parentId)
  }

  deleteSmartAlbum(id: string): boolean {
    return smartAlbumRepository.remove(id)
  }

  getSmartAlbumPhotos(id: string): Promise<Photo[]> {
    return this.smartAlbums.getSmartAlbumPhotos(id)
  }

  countSmartAlbums(ids: string[]): Promise<Record<string, number>> {
    return this.smartAlbums.countSmartAlbums(ids)
  }
  // —— 文件夹分组（五期） ——

  listPhotoFolders(): ReturnType<PhotoDataStore['listFoldersSafe']> {
    return this.listFoldersSafe()
  }

  createPhotoFolder(name: string, parentId?: string | null): PhotoFolder {
    return photoFolderRepository.create(name, parentId)
  }

  renamePhotoFolder(id: string, name: string): PhotoFolder | undefined {
    return photoFolderRepository.update(id, { name })
  }

  getFolderDeleteImpact(id: string): FolderDeleteImpact | null {
    return photoFolderRepository.getDeleteImpact(id)
  }

  /**
   * 删除文件夹并生成撤销快照（B-02，提示条 10 秒）。
   * 快照只在主进程内存里，密码密文不跨 IPC；撤销窗口过后自动淘汰。
   */
  deletePhotoFolder(id: string, deleteImages = false): FolderDeleteResult {
    const impact = photoFolderRepository.getDeleteImpact(id)
    if (!impact) return { ok: false }
    const snapshot = photoFolderRepository.snapshotForDelete(id)
    const ok = photoFolderRepository.remove(id, deleteImages)
    if (!ok || !snapshot) return { ok }

    this.pruneFolderDeleteUndo()
    const undoToken = randomUUID()
    this.folderDeleteUndo.set(undoToken, {
      snapshot,
      expiresAt: Date.now() + PhotoDataStore.FOLDER_DELETE_UNDO_TTL_MS,
      // 撤销 token 只在删它的那个库里有效：切库后不能把旧库结构写进新库
      libraryRoot: activeRoot()
    })
    // 只保留最近 N 个快照：批量删文件夹时不无限占内存
    while (this.folderDeleteUndo.size > PhotoDataStore.FOLDER_DELETE_UNDO_MAX) {
      const oldest = this.folderDeleteUndo.keys().next().value
      if (!oldest) break
      this.folderDeleteUndo.delete(oldest)
    }
    return { ok: true, undoToken, impact }
  }

  /** 撤销文件夹删除：快照不存在/过期/已切库/目标 id 已被占用时返回 false */
  restorePhotoFolder(undoToken: string): boolean {
    const entry = this.folderDeleteUndo.get(undoToken)
    if (!entry) return false
    this.folderDeleteUndo.delete(undoToken)
    if (entry.expiresAt < Date.now()) return false
    if (entry.libraryRoot !== activeRoot()) return false
    return photoFolderRepository.restoreDeleteSnapshot(entry.snapshot)
  }

  private pruneFolderDeleteUndo(): void {
    const ts = Date.now()
    for (const [token, entry] of this.folderDeleteUndo) {
      if (entry.expiresAt < ts) this.folderDeleteUndo.delete(token)
    }
  }

  assignPhotosToFolder(folderId: string | null, photoIds: string[]): number {
    const n = photoFolderRepository.assignPhotos(folderId, photoIds)
    // 二十四轮（Eagle 设置自动标签）：素材归入文件夹时自动补打文件夹规则内的标签
    if (folderId && n > 0) {
      for (const tag of photoFolderRepository.getAutoTags(folderId)) {
        try {
          photoRepository.addTagToPhotos(photoIds, tag)
        } catch {
          /* 单个标签失败不阻断归组 */
        }
      }
    }
    return n
  }

  /** 二十四轮：移动文件夹（改父级，null=根级；含防环校验） */
  movePhotoFolder(id: string, parentId: string | null): void {
    photoFolderRepository.move(id, parentId)
  }

  /** 二十四轮：文件夹 emoji 图标 */
  setFolderIcon(id: string, icon: string | null): void {
    photoFolderRepository.setIcon(id, icon)
  }

  /** F10：自由网格摆放读取 */
  getFreeformPositions(
    folderId: string
  ): Array<{ photoId: string; x: number; y: number; scale: number }> {
    return photoFolderRepository.getFreeformPositions(folderId)
  }

  /** F10：自由网格摆放覆盖式保存 */
  setFreeformPositions(
    folderId: string,
    items: Array<{ photoId: string; x: number; y: number; scale: number }>
  ): void {
    photoFolderRepository.setFreeformPositions(folderId, items)
  }

  /** 二十四轮：读取文件夹自动标签规则 */
  getFolderAutoTags(id: string): string[] {
    return photoFolderRepository.getAutoTags(id)
  }

  /** 二十四轮：保存自动标签规则，并立即应用到文件夹内现有素材 */
  setFolderAutoTags(id: string, tags: string[]): void {
    const cleaned = [...new Set(tags.map((t) => t.trim()).filter(Boolean))]
    photoFolderRepository.setAutoTags(id, cleaned.length > 0 ? JSON.stringify(cleaned) : null)
    if (cleaned.length === 0) return
    const ids = photoRepository
      .getAll()
      .filter((p) => p.folderId === id)
      .map((p) => p.id)
    for (const tag of cleaned) {
      try {
        photoRepository.addTagToPhotos(ids, tag)
      } catch {
        /* 单个标签失败不阻断保存 */
      }
    }
  }

  getFolderPhotos(folderId: string): Photo[] {
    return photoRepository.getAll().filter((p) => p.folderId === folderId)
  }

  /** D-013 二轮：列表不外泄加密密码体，改发 hasPassword 布尔 */
  listFoldersSafe(): Array<
    import('../db/repos/PhotoFolderRepository').PhotoFolder & { hasPassword?: boolean }
  > {
    return photoFolderRepository.list().map((f) => {
      const { password, ...rest } = f
      return password ? { ...rest, hasPassword: true } : rest
    })
  }

  // —— 批量操作（五期） ——

  renamePhotos(
    items: Array<{ id: string; pattern?: string; start?: number; name?: string }>,
    opts?: { libraryName?: string }
  ): {
    renamed: Array<{ id: string; fileName: string; filePath: string }>
    conflicts: Array<{ id: string; fileName: string }>
  } {
    return this.files.renamePhotos(items, opts)
  }

  /** 转换为 WebP：新文件落 userData/converted，入库为新素材（source='converted'），原文件不动 */
  async convertPhotosToWebP(ids: string[]): Promise<number> {
    return this.files.convertPhotosToWebP(ids)
  }

  /** 批量格式转换（F3）：webp/png/jpg/avif 互转，产物落 userData/converted 入库为新素材 */
  async convertPhotos(
    ids: string[],
    opts: {
      format: 'webp' | 'png' | 'jpg' | 'avif'
      quality?: number
      maxWidth?: number
      nameMode?: 'timestamp' | 'suffix'
    }
  ): Promise<number> {
    return this.files.convertPhotos(ids, opts)
  }

  /** M-03：从同名 XMP sidecar 回读评分/描述/关键词 */
  async applyXmpSidecars(ids: string[]): Promise<{
    updated: number
    missing: number
    failed: number
  }> {
    return this.files.applyXmpSidecars(ids)
  }

  async queryPhotosByRules(
    rules: SmartAlbumRules,
    scope?: { parentId?: string | null; excludeId?: string }
  ): Promise<Photo[]> {
    return this.smartAlbums.queryPhotosByRules(rules, scope)
  }
  // —— 以图搜图 / 相似查重（二期） ——

  findSimilarPhotos(photoId: string, threshold = 10): Array<{ photo: Photo; distance: number }> {
    return photoRepository.findSimilarPhotos(photoId, threshold)
  }

  getDuplicatePhotoGroups(
    threshold = 10,
    opts?: { mode?: 'phash' | 'hash'; photoIds?: string[] }
  ): Photo[][] {
    return photoRepository.getDuplicatePhotoGroups(threshold, opts)
  }

  // —— 处理管线（渲染层基本只读，供调试/重跑） ——

  reprocessPhoto(id: string): void {
    photoRepository.setThumbStatus(id, 0)
  }
}

export type { PhotoProcessingResult }
