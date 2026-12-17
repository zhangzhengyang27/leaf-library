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

import { existsSync, renameSync, statSync } from 'fs'
import { dirname, extname, join as joinPath } from 'path'
import { isInsideOrEqual } from '../../utils/pathContainment'
import { v4 as uuidv4 } from 'uuid'
import type Database from 'better-sqlite3'
import { database } from '../database'
import { now, chunkIds } from '../repo'
import { TagRepository } from './TagRepository'
import { buildSmartAlbumWhere, type CompiledWhere, type SmartAlbumRules } from '../smartAlbumRules'
import { extOfFileName, hueBucketOf } from '../../../shared/colorHue'
import type { PhashItem } from '../photoSimilarity'
import { kindOfExt, DOC_TEXT_QUERY_EXTENSIONS, type AssetKind } from '@shared/assetTypes'
import { evaluateRenameTokens, sanitizeFileNameBase } from '@shared/filename'
import {
  parseAnalysisStatus,
  type AnalysisStage,
  type AnalysisStageStatus,
  type AnalysisState
} from '@shared/analysis'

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

  private fromRow(row: PhotoRow, tags: string[]): Photo {
    const p: Photo = {
      id: row.id,
      filePath: row.file_path,
      fileName: row.file_name,
      fileSize: row.file_size,
      createdAt: row.taken_at ?? row.updated_at,
      importedAt: row.imported_at,
      modifiedAt: row.updated_at,
      tags,
      isFavorite: row.is_favorite === 1,
      dateSection: dateSectionOf(row.taken_at ?? row.updated_at),
      rating: row.rating ?? 0,
      source: row.source ?? 'manual',
      thumbStatus: row.thumb_status ?? 0,
      thumbError: row.thumb_error ?? null,
      kind: (row.kind as AssetKind) ?? 'image'
    }
    if (row.duration_ms !== null) p.durationMs = row.duration_ms
    if (row.fps !== null && row.fps !== undefined) p.fps = row.fps
    if (typeof row.bpm === 'number' && row.bpm > 0) p.bpm = row.bpm
    if (row.folder_id !== null) p.folderId = row.folder_id
    if (row.fs_created_at !== null && row.fs_created_at > 0) p.fsCreatedAt = row.fs_created_at
    if (row.fs_modified_at !== null && row.fs_modified_at > 0) p.fsModifiedAt = row.fs_modified_at
    if (row.pinned_at !== null && row.pinned_at > 0) p.pinnedAt = row.pinned_at
    if (row.source_url !== null && row.source_url !== undefined) p.sourceUrl = row.source_url
    if (row.taken_at !== null) p.takenAt = row.taken_at
    if (row.width !== null) p.width = row.width
    if (row.height !== null) p.height = row.height
    if (row.description !== null) p.description = row.description
    if (row.hash !== null) p.hash = row.hash
    if (row.phash !== null) p.phash = row.phash
    if (row.color_dominant !== null) p.colorDominant = row.color_dominant
    if (row.palette) {
      try {
        const parsed: unknown = JSON.parse(row.palette)
        if (Array.isArray(parsed))
          p.palette = parsed.filter((c): c is string => typeof c === 'string')
      } catch {
        /* 损坏的 palette 数据按缺失处理 */
      }
    }
    if (row.camera_model !== null) p.cameraModel = row.camera_model
    if (row.lens_model !== null) p.lensModel = row.lens_model
    if (row.iso !== null) p.iso = row.iso
    if (row.aperture !== null) p.aperture = row.aperture
    if (row.shutter !== null) p.shutter = row.shutter
    if (row.focal_length !== null) p.focalLength = row.focal_length
    if (row.latitude !== null) p.latitude = row.latitude
    if (row.longitude !== null) p.longitude = row.longitude
    if (row.last_viewed_at !== null && row.last_viewed_at !== undefined)
      p.lastViewedAt = row.last_viewed_at
    if (row.source_path) p.sourcePath = row.source_path
    if (row.missing_at !== null && row.missing_at !== undefined && row.missing_at > 0)
      p.missingAt = row.missing_at
    if (row.ocr_text) p.ocrText = row.ocr_text
    if (row.ocr_confidence !== null && row.ocr_confidence !== undefined)
      p.ocrConfidence = row.ocr_confidence
    if (row.doc_text) p.docText = row.doc_text
    const analysis = parseAnalysisStatus(row.analysis_status)
    if (Object.keys(analysis).length > 0) p.analysis = analysis
    return p
  }

  /** 读时解析单张标签名（getPhotoById / 单图场景用） */
  private getTags(photoId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT tt.name AS name
         FROM photo_tags pt
         JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
         WHERE pt.photo_id = ?
         ORDER BY tt.name COLLATE NOCASE`
      )
      .all(photoId) as Array<{ name: string }>
    return rows.map((r) => r.name)
  }

  /** 批量解析多张图的标签名（单条 IN 查询，替代逐张 N+1）；分块防参数超限 */
  private getTagsForIds(ids: string[]): Map<string, string[]> {
    const map = new Map<string, string[]>()
    if (ids.length === 0) return map
    for (const chunk of chunkIds(ids)) {
      const placeholders = chunk.map(() => '?').join(',')
      const rows = this.db
        .prepare(
          `SELECT pt.photo_id AS id, tt.name AS name
           FROM photo_tags pt
           JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
           WHERE pt.photo_id IN (${placeholders})
           ORDER BY tt.name COLLATE NOCASE`
        )
        .all(...chunk) as Array<{ id: string; name: string }>
      for (const r of rows) {
        const arr = map.get(r.id)
        if (arr) arr.push(r.name)
        else map.set(r.id, [r.name])
      }
    }
    return map
  }

  private loadPhotos(rows: PhotoRow[]): Photo[] {
    const tagMap = this.getTagsForIds(rows.map((r) => r.id))
    return rows.map((r) => this.fromRow(r, tagMap.get(r.id) ?? []))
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
    const rows = this.db
      .prepare(`${PHOTO_SELECT} WHERE id = ? AND deleted_at IS NULL`)
      .all(id) as PhotoRow[]
    return rows.length ? this.fromRow(rows[0], this.getTags(rows[0].id)) : undefined
  }

  /** 批量重命名 {parent} token 用：folder 名单查一次；文件夹不存在/未分组返回 undefined */
  private folderNameOf(folderId: string): string | undefined {
    const row = this.db.prepare('SELECT name FROM photo_folders WHERE id = ?').get(folderId) as
      { name: string } | undefined
    return row?.name
  }

  getPhotoByPath(filePath: string): Photo | undefined {
    const rows = this.db
      .prepare(`${PHOTO_SELECT} WHERE file_path = ? AND deleted_at IS NULL LIMIT 1`)
      .all(filePath) as PhotoRow[]
    return rows.length ? this.fromRow(rows[0], this.getTags(rows[0].id)) : undefined
  }

  /**
   * 路径是否已登记（含回收站软删行，且是 O(1) 索引式查询）。
   * 供 openPath/showInFolder/openWith 白名单使用：软删素材仍是用户导入过的文件，
   * 回收站右键「在访达中打开」必须继续可用（getPhotoByPath 会漏掉它们）。
   */
  hasPhotoByPath(filePath: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM photo_photos WHERE file_path = ? LIMIT 1`).get(filePath)
  }

  /**
   * 这条路径是否是某条素材的**出处**（source_path，D-020 拷贝入库时记下）。
   * 白名单需要它：检查器「在访达中显示原件」跳的是这里，而拷贝行的 file_path 已经是库内副本，
   * 只查 hasPhotoByPath 会让那颗键点了没反应。025 迁移正好给 source_path 建了索引。
   */
  hasPhotoBySourcePath(sourcePath: string): boolean {
    return !!this.db
      .prepare(`SELECT 1 FROM photo_photos WHERE source_path = ? LIMIT 1`)
      .get(sourcePath)
  }

  /** 按路径取行，含回收站软删行（回收站素材预览 image://video://rawfile:// 用） */
  getPhotoByPathIncludingDeleted(filePath: string): Photo | undefined {
    const rows = this.db
      .prepare(`${PHOTO_SELECT} WHERE file_path = ? LIMIT 1`)
      .all(filePath) as PhotoRow[]
    return rows.length ? this.fromRow(rows[0], this.getTags(rows[0].id)) : undefined
  }

  /**
   * 按「导入时的原始路径」查已入库素材，含回收站软删行。
   * 拷贝式入库的重复导入判定只能走这条：入库后 file_path 是库内那个副本路径，
   * 与用户再选一次的原路径对不上，光按 file_path 去重会拷出两份、建出两行。
   */
  getPhotoBySourcePathIncludingDeleted(sourcePath: string): Photo | undefined {
    // 同一 source_path 理论上可以有多行（先 add 成引用行、再导入、再迁移）。
    // 不写 ORDER BY 就是"命中哪行看 rowid 心情"，优先活跃行、其次最近导入的那条
    const rows = this.db
      .prepare(
        `${PHOTO_SELECT} WHERE source_path = ?
         ORDER BY (deleted_at IS NULL) DESC, imported_at DESC LIMIT 1`
      )
      .all(sourcePath) as PhotoRow[]
    return rows.length ? this.fromRow(rows[0], this.getTags(rows[0].id)) : undefined
  }

  /** 把回收站里的同路径素材恢复为活跃行（重新导入已软删路径时避免双行并存） */
  private restoreDeletedByPath(filePath: string): Photo | undefined {
    const row = this.db
      .prepare(`SELECT id FROM photo_photos WHERE file_path = ? AND deleted_at IS NOT NULL LIMIT 1`)
      .get(filePath) as { id: string } | undefined
    if (!row) return undefined
    this.db
      .prepare(`UPDATE photo_photos SET deleted_at = NULL, updated_at = ? WHERE id = ?`)
      .run(now(), row.id)
    return this.getPhotoById(row.id)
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

  /**
   * 回填一批缺失的文件系统时间（003，启动空闲时分批跑）。
   * 文件已不可达的行写 0 占位，避免每次启动重复扫描。返回本批处理数。
   */
  backfillFileDates(batchSize = 200): number {
    const rows = this.db
      .prepare(`SELECT id, file_path FROM photo_photos WHERE fs_created_at IS NULL LIMIT ?`)
      .all(batchSize) as Array<{ id: string; file_path: string }>
    if (rows.length === 0) return 0

    const update = this.db.prepare(
      `UPDATE photo_photos SET fs_created_at = ?, fs_modified_at = ? WHERE id = ?`
    )
    const tx = this.db.transaction((batch: Array<{ id: string; file_path: string }>): void => {
      for (const r of batch) {
        try {
          const st = statSync(r.file_path)
          update.run(
            Math.round(st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs),
            Math.round(st.mtimeMs),
            r.id
          )
        } catch {
          update.run(0, 0, r.id)
        }
      }
    })
    tx(rows)
    return rows.length
  }

  /**
   * 回填一批缺失的文件大小（十五轮 A1，存量行为 0 的行，启动空闲时分批跑）。
   * 文件已不可达的行写 -1 占位（避免每次启动重复扫描；展示层按 <=0 视为未知）。
   * 返回本批处理数。
   */
  backfillFileSizes(batchSize = 200): number {
    const rows = this.db
      .prepare(`SELECT id, file_path FROM photo_photos WHERE file_size = 0 LIMIT ?`)
      .all(batchSize) as Array<{ id: string; file_path: string }>
    if (rows.length === 0) return 0

    const update = this.db.prepare(`UPDATE photo_photos SET file_size = ? WHERE id = ?`)
    const tx = this.db.transaction((batch: Array<{ id: string; file_path: string }>): void => {
      for (const r of batch) {
        try {
          update.run(statSync(r.file_path).size, r.id)
        } catch {
          update.run(-1, r.id)
        }
      }
    })
    tx(rows)
    return rows.length
  }

  /** 十五轮 A2：取一批「处理已完成但宽高缺失」的图片行（供 AssetProcessingService 兜底补尺寸） */
  getDimensionBackfillPending(limit = 100): Array<{ id: string; file_path: string }> {
    return this.db
      .prepare(
        `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND thumb_status = 1 AND kind = 'image'
           AND (width IS NULL OR height IS NULL) LIMIT ?`
      )
      .all(limit) as Array<{ id: string; file_path: string }>
  }

  /** 十五轮 A2：写入回填的宽高（仅当行内仍为空，避免覆盖并行处理结果） */
  updateBackfilledDimensions(id: string, width: number, height: number): void {
    this.db
      .prepare(
        `UPDATE photo_photos SET width = COALESCE(width, ?), height = COALESCE(height, ?)
         WHERE id = ?`
      )
      .run(width, height, id)
  }

  /** 十五轮批6：取一批「处理已完成但无主色板」的行（旧数据补 5 色板） */
  getPaletteBackfillPending(limit = 100): Array<{ id: string }> {
    return this.db
      .prepare(
        `SELECT id FROM photo_photos
         WHERE deleted_at IS NULL AND thumb_status = 1 AND palette IS NULL LIMIT ?`
      )
      .all(limit) as Array<{ id: string }>
  }

  /** 十五轮批6：写入回填的主色板（JSON 数组） */
  updateBackfilledPalette(id: string, palette: string[]): void {
    this.db
      .prepare(`UPDATE photo_photos SET palette = ?, color_hue = ? WHERE id = ?`)
      .run(JSON.stringify(palette), palette.length > 0 ? hueBucketOf(palette[0]) : null, id)
  }

  /**
   * 022：取一批「已处理完但没有实测帧率」的视频（旧数据在 fps 列之前入库）。
   * 只认 thumb_status=1：待处理的行会由管线自己探，两边同时跑是白付一次 ffmpeg。
   */
  getFpsBackfillPending(limit = 100): Array<{ id: string; file_path: string }> {
    return this.db
      .prepare(
        `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND thumb_status = 1 AND kind = 'video'
           AND fps IS NULL LIMIT ?`
      )
      .all(limit) as Array<{ id: string; file_path: string }>
  }

  /** 音频事实（peaks/duration/bpm）：400 B 一条，不随列表下发，在打开音频预览时按 id 取一次 */
  getAudioFacts(
    id: string
  ): { waveform: Uint8Array | null; bpm: number | null; durationMs: number | null } | null {
    const row = this.db
      .prepare(
        `SELECT waveform, bpm, duration_ms FROM photo_photos WHERE id = ? AND deleted_at IS NULL`
      )
      .get(id) as
      { waveform: Uint8Array | null; bpm: number | null; duration_ms: number | null } | undefined
    if (!row) return null
    return {
      waveform: row.waveform ?? null,
      bpm: row.bpm ?? null,
      durationMs: row.duration_ms ?? null
    }
  }

  /** 022：写入回填的帧率（仅当行内仍为空，避免覆盖并行处理结果） */
  updateBackfilledFps(id: string, fps: number): void {
    this.db.prepare(`UPDATE photo_photos SET fps = COALESCE(fps, ?) WHERE id = ?`).run(fps, id)
  }

  /**
   * 部分更新。合同收窄（审查 P3-5）：旧签名 Partial<Photo> 会误导调用方以为
   * 任意字段都能落库，实际只有下列字段被持久化，其余静默丢弃。
   */
  updatePhoto(
    id: string,
    updates: Partial<
      Pick<Photo, 'width' | 'height' | 'isFavorite' | 'lastViewedAt' | 'sourceUrl' | 'tags'>
    >
  ): Photo | undefined {
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    const ts = now()
    const next: Photo = { ...existing, ...updates, id }

    const sets: string[] = ['width = ?', 'height = ?', 'is_favorite = ?', 'updated_at = ?']
    const args: unknown[] = [next.width ?? null, next.height ?? null, next.isFavorite ? 1 : 0, ts]
    // 仅当显式传入 lastViewedAt 时更新（避免评分/标签等更新把查看时间洗掉）
    if (updates.lastViewedAt !== undefined) {
      sets.push('last_viewed_at = ?')
      args.push(updates.lastViewedAt ?? null)
    }
    // 六轮：检查器来源链接（Eagle http:// 字段）
    if (updates.sourceUrl !== undefined) {
      sets.push('source_url = ?')
      args.push(updates.sourceUrl ?? null)
    }
    args.push(id)
    this.db
      .prepare(`UPDATE photo_photos SET ${sets.join(', ')} WHERE id = ? AND deleted_at IS NULL`)
      .run(...args)

    if (updates.tags !== undefined) {
      const tags = updates.tags
      // 整组替换包进事务；旧实现只 DELETE+重插、不维护 usage_count，
      // 导致标签统计与实际关联永久脱钩
      const tx = this.db.transaction(() => {
        const beforeRows = this.db
          .prepare(`SELECT tag_id FROM photo_tags WHERE photo_id = ?`)
          .all(id) as Array<{ tag_id: string }>
        const before = new Map<string, number>()
        for (const r of beforeRows) before.set(r.tag_id, (before.get(r.tag_id) ?? 0) + 1)

        this.db.prepare(`DELETE FROM photo_tags WHERE photo_id = ?`).run(id)
        const ins = this.db.prepare(
          `INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, created_at) VALUES (?, ?, ?)`
        )
        const after = new Set<string>()
        for (const name of tags) {
          const tagId = this.tagRepo.create(name).id
          ins.run(id, tagId, ts)
          after.add(tagId)
        }
        // 按差集回退/推进计数（与 addTag/removeTag 同口径）
        for (const [tagId, count] of before) {
          if (!after.has(tagId)) this.tagRepo.bumpUsage(tagId, -count)
        }
        for (const tagId of after) {
          if (!before.has(tagId)) this.tagRepo.bumpUsage(tagId, 1)
        }
      })
      tx()
    }

    return this.getPhotoById(id)
  }

  /**
   * round20：替换文件（保留所有元数据：标签/评分/描述/文件夹/来源等）。
   * 仅更新文件相关字段：file_path / file_name / file_size / width / height /
   * hash / phash / thumb_status / kind / duration_ms。
   */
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
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    const ts = now()
    // file_ext 一并维护（审查 P2-10）：替换可能改变扩展名，漏更会让格式筛选/
    // 排序键/016 部分索引对该行永久失真
    this.db
      .prepare(
        `UPDATE photo_photos SET
           file_path = ?, file_name = ?, file_size = ?, file_ext = ?,
           width = ?, height = ?, hash = ?, phash = ?,
           kind = ?, duration_ms = ?, thumb_status = 0, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
      )
      .run(
        updates.filePath,
        updates.fileName,
        updates.fileSize,
        extOfFileName(updates.fileName),
        updates.width ?? null,
        updates.height ?? null,
        updates.hash ?? null,
        updates.phash ?? null,
        updates.kind ?? existing.kind,
        updates.durationMs ?? null,
        ts,
        id
      )
    return this.getPhotoById(id)
  }

  // —— 软删除 / 回收站 ——

  deletePhoto(id: string): boolean {
    const ts = now()
    const r = this.db
      .prepare(
        `UPDATE photo_photos SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
      )
      .run(ts, ts, id)
    return r.changes > 0
  }

  deletePhotos(ids: string[]): number {
    if (ids.length === 0) return 0
    const ts = now()
    return this.db.transaction(() => {
      let changes = 0
      for (const chunk of chunkIds(ids)) {
        const placeholders = chunk.map(() => '?').join(',')
        const r = this.db
          .prepare(
            `UPDATE photo_photos SET deleted_at = ?, updated_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
          )
          .run(ts, ts, ...chunk)
        changes += r.changes
      }
      return changes
    })()
  }

  getRecycleBinPhotos(): Photo[] {
    return this.getBase('deleted_at IS NOT NULL', 'deleted_at DESC')
  }

  /** 从回收站恢复（软删除反向） */
  restorePhotos(ids: string[]): number {
    if (ids.length === 0) return 0
    const ts = now()
    return this.db.transaction(() => {
      let changes = 0
      for (const chunk of chunkIds(ids)) {
        const placeholders = chunk.map(() => '?').join(',')
        const r = this.db
          .prepare(
            `UPDATE photo_photos SET deleted_at = NULL, updated_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NOT NULL`
          )
          .run(ts, ...chunk)
        changes += r.changes
      }
      return changes
    })()
  }

  /**
   * 清空回收站：硬删除行 + 孤儿标签关联 + 孤儿语义向量 + 自由网格摆放孤儿行，
   * 并回退标签 usage_count，返回被清理的 photo id
   * （调用方负责清理缩略图目录）
   */
  clearRecycleBin(): string[] {
    return this.purgeRecycleBinWhere('deleted_at IS NOT NULL', [])
  }

  /** B-13：按保留期清理回收站（0 = 关闭自动清理；调用方负责清缩略图） */
  purgeRecycleBinOlderThan(days: number): string[] {
    if (!Number.isFinite(days) || days <= 0) return []
    const cutoff = now() - Math.trunc(days) * 24 * 60 * 60 * 1000
    return this.purgeRecycleBinWhere('deleted_at IS NOT NULL AND deleted_at < ?', [cutoff])
  }

  private purgeRecycleBinWhere(where: string, params: unknown[]): string[] {
    const purged = this.db
      .prepare(`SELECT id FROM photo_photos WHERE ${where}`)
      .all(...params) as Array<{ id: string }>
    if (purged.length === 0) return []
    const ids = purged.map((r) => r.id)
    const tx = this.db.transaction(() => {
      for (const chunk of chunkIds(ids)) {
        const placeholders = chunk.map(() => '?').join(',')
        // 先统计待删关联的标签引用数，删完回退 usage_count（与 addTag/removeTag 维护口径一致）
        const tagCounts = this.db
          .prepare(
            `SELECT tag_id, COUNT(*) AS n FROM photo_tags WHERE photo_id IN (${placeholders}) GROUP BY tag_id`
          )
          .all(...chunk) as Array<{ tag_id: string; n: number }>
        this.db.prepare(`DELETE FROM photo_tags WHERE photo_id IN (${placeholders})`).run(...chunk)
        // 旧实现漏了自由网格坐标这张关联表 → 坐标永久残留
        this.db
          .prepare(`DELETE FROM photo_freeform_pos WHERE photo_id IN (${placeholders})`)
          .run(...chunk)
        // 023 标注同样要跟着清：漏了就剩下一批指向不存在素材的批注，
        // 而这张表没有外键兜底（与上面两张同规则）
        this.db
          .prepare(`DELETE FROM photo_annotations WHERE photo_id IN (${placeholders})`)
          .run(...chunk)
        // 021 语义向量也是无外键的关联数据（docstring 一直声称清它，事务里此前漏了）：
        // 孤儿向量会被 ClipEmbeddingService 的全量比对当真命中，以图搜图返回幽灵 id
        this.db
          .prepare(`DELETE FROM photo_vectors WHERE photo_id IN (${placeholders})`)
          .run(...chunk)
        // D-15 视频镜头同样无外键；不干净会让重导入的新素材复用旧镜头行
        this.db
          .prepare(`DELETE FROM photo_video_shots WHERE photo_id IN (${placeholders})`)
          .run(...chunk)
        this.db.prepare(`DELETE FROM photo_photos WHERE id IN (${placeholders})`).run(...chunk)
        for (const t of tagCounts) this.tagRepo.bumpUsage(t.tag_id, -t.n)
      }
    })
    tx()
    return ids
  }

  clearAllPhotos(): void {
    const ts = now()
    this.db
      .prepare(`UPDATE photo_photos SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL`)
      .run(ts, ts)
  }

  /** 按 dateSection 分组 */
  getPhotosByDateSection(): Map<string, Photo[]> {
    const photos = this.getAll()
    const map = new Map<string, Photo[]>()
    for (const p of photos) {
      const section = p.dateSection
      if (!map.has(section)) map.set(section, [])
      map.get(section)!.push(p)
    }
    for (const list of map.values()) {
      list.sort((a, b) => b.createdAt - a.createdAt)
    }
    return map
  }

  getDateSections(): string[] {
    // 本地时区分桶（审查 P3-7）：与 dateSectionOf 的分组语义一致，
    // UTC 分桶会让 UTC+8 用户在本地午夜前后的素材挂错日期组
    const rows = this.db
      .prepare(
        `SELECT DISTINCT date(datetime(taken_at / 1000, 'unixepoch', 'localtime')) AS section
         FROM photo_photos WHERE deleted_at IS NULL`
      )
      .all() as Array<{ section: string | null }>
    return rows
      .map((r) => r.section)
      .filter((s): s is string => s !== null)
      .sort((a, b) => b.localeCompare(a))
  }

  // —— 搜索 / 筛选 ——

  /**
   * 未分类：不在任何文件夹里的素材（§3 L4 / §2.B 固定入口；D-027 起与 Eagle 同语义，
   * 不再排除手动相册——相册已撤销）。
   */
  getUnsortedPhotos(): Photo[] {
    const rows = this.db
      .prepare(
        `${PHOTO_SELECT} WHERE deleted_at IS NULL AND folder_id IS NULL
         ORDER BY imported_at DESC`
      )
      .all() as PhotoRow[]
    return this.loadPhotos(rows)
  }

  /** 最近添加（按 imported_at DESC） */
  getRecentPhotos(limit = 200): Photo[] {
    // limit 钳制（审查 P3-20）：负数在 SQLite LIMIT 语义下等于无限制
    const n = Math.min(Math.max(Math.trunc(limit) || 200, 1), 1000)
    const rows = this.db
      .prepare(`${PHOTO_SELECT} WHERE deleted_at IS NULL ORDER BY imported_at DESC LIMIT ?`)
      .all(n) as PhotoRow[]
    return this.loadPhotos(rows)
  }

  /** 最近查看（按 last_viewed_at DESC，仅已记录的） */
  getRecentViewedPhotos(limit = 200): Photo[] {
    // limit 钳制同 getRecentPhotos：渲染层可传，负数在 SQLite 语义下等于无限制
    const n = Math.min(Math.max(Math.trunc(limit) || 200, 1), 1000)
    const rows = this.db
      .prepare(
        `${PHOTO_SELECT} WHERE deleted_at IS NULL AND last_viewed_at IS NOT NULL ORDER BY last_viewed_at DESC LIMIT ?`
      )
      .all(n) as PhotoRow[]
    return this.loadPhotos(rows)
  }

  /**
   * 侧栏固定项计数（全部 / 未标签 / 最近查看）。
   *
   * 单条聚合 SQL：这三项此前由渲染层从「已加载的分页窗口」里数，500 行的窗口
   * 决定徽章最大 500、且与窗口外的真实集合无关——大库上是错的数。
   * 未标签口径与 buildSmartAlbumWhere 的 untaggedOnly 一致：看标签是否活动，
   * 不是看有没有绑定行（字典软删而绑定残留的存量数据要能回到「未标签」）。
   */
  sidebarCounts(): { all: number; untagged: number; recentViewed: number } {
    // 别名不能用 all —— 它是 SQLite 关键字（`AS all` 直接 syntax error）
    const r = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM photo_photos WHERE deleted_at IS NULL) AS all_n,
           (SELECT COUNT(*) FROM photo_photos
              WHERE deleted_at IS NULL AND last_viewed_at IS NOT NULL) AS viewed_n,
           (SELECT COUNT(*) FROM photo_photos p WHERE p.deleted_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM photo_tags pt JOIN tag_tags tt ON tt.id = pt.tag_id
                 WHERE pt.photo_id = p.id AND tt.deleted_at IS NULL)) AS untagged_n`
      )
      .get() as { all_n: number; viewed_n: number; untagged_n: number }
    return { all: r.all_n, untagged: r.untagged_n, recentViewed: r.viewed_n }
  }

  /** 标记查看（打开素材/视图时调用，驱动「最近查看」入口） */
  setLastViewed(id: string): void {
    this.db
      .prepare(
        `UPDATE photo_photos SET last_viewed_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
      )
      .run(now(), now(), id)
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

  /** F12/D-12：保存 OCR 结果与置信度（null=清除回待识别；''=已识别但无文字） */
  updateOcrText(id: string, text: string | null, confidence?: number | null): Photo | undefined {
    const conf =
      text !== null && typeof confidence === 'number' && Number.isFinite(confidence)
        ? Math.max(0, Math.min(100, Math.round(confidence)))
        : null
    this.db
      .prepare(
        `UPDATE photo_photos SET ocr_text = ?, ocr_confidence = ?, updated_at = ? WHERE id = ?`
      )
      .run(text === null ? null : text, conf, now(), id)
    return this.getPhotoById(id)
  }

  /** F12：待识别清单（图片、缩略图就绪、未识别），批上限 limit */
  listOcrPending(limit = 500): Array<{ id: string; filePath: string }> {
    return this.db
      .prepare(
        `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND kind = 'image' AND thumb_status = 1 AND ocr_text IS NULL
         LIMIT ?`
      )
      .all(limit) as Array<{ id: string; filePath: string }>
  }

  /** 待 OCR 的图片数：SQL 判 `ocr_text IS NULL`。
   *  别用映射后的 Photo.ocrText 数——空串（识别过但没文字）在映射层被丢成 undefined，
   *  会把已完成的素材算成待识别，进度条永远差一截。 */
  countOcrPending(): number {
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM photo_photos
         WHERE deleted_at IS NULL AND kind = 'image' AND thumb_status = 1 AND ocr_text IS NULL`
      )
      .get() as { n: number }
    return r.n
  }

  /**
   * E-10：写单个分析阶段状态。JSON 列整体重写，阶段数固定为 5，成本可忽略；
   * error 只在 failed 时保留，避免成功后残留旧错误误导用户。
   */
  setAnalysisStage(
    id: string,
    stage: AnalysisStage,
    state: AnalysisState,
    error?: string | null
  ): Photo | undefined {
    const row = this.db.prepare(`SELECT analysis_status FROM photo_photos WHERE id = ?`).get(id) as
      { analysis_status?: string | null } | undefined
    if (!row) return undefined
    const map = parseAnalysisStatus(row.analysis_status)
    const status: AnalysisStageStatus = {
      state,
      at: now(),
      ...(state === 'failed' && error ? { error: String(error).slice(0, 500) } : {})
    }
    map[stage] = status
    this.db
      .prepare(`UPDATE photo_photos SET analysis_status = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(map), now(), id)
    return this.getPhotoById(id)
  }

  /** E-10：库体检用——列出所有含 failed 阶段的素材（扁平到阶段级） */
  listAnalysisFailed(limit = 200): Array<{
    photoId: string
    fileName: string
    filePath: string
    stage: AnalysisStage
    error: string
    at: number
  }> {
    const rows = this.db
      .prepare(
        `SELECT id, file_name, file_path, analysis_status FROM photo_photos
          WHERE deleted_at IS NULL AND analysis_status LIKE '%"state":"failed"%'
          LIMIT ?`
      )
      .all(limit) as Array<{
      id: string
      file_name: string
      file_path: string
      analysis_status: string | null
    }>
    const out: Array<{
      photoId: string
      fileName: string
      filePath: string
      stage: AnalysisStage
      error: string
      at: number
    }> = []
    for (const row of rows) {
      const map = parseAnalysisStatus(row.analysis_status)
      for (const stage of Object.keys(map) as AnalysisStage[]) {
        const s = map[stage]
        if (s?.state !== 'failed') continue
        out.push({
          photoId: row.id,
          fileName: row.file_name,
          filePath: row.file_path,
          stage,
          error: s.error ?? '未知错误',
          at: s.at
        })
      }
    }
    return out
  }

  /** 保存文档正文抽取结果（null=清除回待抽取；''=抽过但无正文/不可恢复的失败） */
  updateDocText(id: string, text: string | null): Photo | undefined {
    this.db
      .prepare(`UPDATE photo_photos SET doc_text = ?, updated_at = ? WHERE id = ?`)
      .run(text, now(), id)
    return this.getPhotoById(id)
  }

  /**
   * 待抽取正文清单：按 file_ext 命中 DOC_TEXT_QUERY_EXTENSIONS。
   * 这份比 isDocTextFile 宽（含全部代码扩展名）：SQL 表达不了"排除 d.ts/min 产物"，
   * 那些行由 DocTextService 逐条判掉并落 ''，不会留在清单里空转。
   * 用扩展名而不是 kind 过滤——pdf 归 image、docx 归 file，kind 在这条链路上无意义。
   */
  listDocTextPending(limit = 200): Array<{ id: string; filePath: string }> {
    const exts = DOC_TEXT_QUERY_EXTENSIONS
    const placeholders = exts.map(() => `?`).join(',')
    return this.db
      .prepare(
        `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND doc_text IS NULL AND file_ext IN (${placeholders})
         LIMIT ?`
      )
      .all(...exts, limit) as Array<{ id: string; filePath: string }>
  }

  /** 待抽取正文的总数（设置页展示用，避免把整表读进内存） */
  countDocTextPending(): number {
    const exts = DOC_TEXT_QUERY_EXTENSIONS
    const placeholders = exts.map(() => `?`).join(',')
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM photo_photos
         WHERE deleted_at IS NULL AND doc_text IS NULL AND file_ext IN (${placeholders})`
      )
      .get(...exts) as { n: number }
    return row.n
  }

  /** 按 id 批量取（导出/拖出等），保持入参顺序，标签一次批量解析；分块防参数超限 */
  getPhotosByIds(ids: string[]): Photo[] {
    if (ids.length === 0) return []
    const byId = new Map<string, PhotoRow>()
    for (const chunk of chunkIds(ids)) {
      const placeholders = chunk.map(() => '?').join(',')
      const rows = this.db
        .prepare(`${PHOTO_SELECT} WHERE id IN (${placeholders})`)
        .all(chunk) as PhotoRow[]
      for (const r of rows) byId.set(r.id, r)
    }
    const tagMap = this.getTagsForIds(ids)
    return ids
      .map((id) => {
        const r = byId.get(id)
        return r ? this.fromRow(r, tagMap.get(r.id) ?? []) : undefined
      })
      .filter((p): p is Photo => !!p)
  }

  /** 按标签名筛选（全部包含）——Set 交集，避免 O(n×m) includes（审查修复） */
  filterPhotosByTags(tags: string[]): Photo[] {
    if (tags.length === 0) return this.getAll()
    let result: Set<string> | null = null
    const byTag = this.db.prepare(
      `SELECT pt.photo_id AS id
       FROM photo_tags pt
       JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
       WHERE LOWER(tt.name) = LOWER(?)`
    )
    for (const name of tags) {
      const ids = new Set((byTag.all(name) as Array<{ id: string }>).map((r) => r.id))
      if (result === null) {
        result = ids
      } else {
        const prev = result
        result = new Set([...prev].filter((id) => ids.has(id)))
      }
      if (result.size === 0) break
    }
    if (!result || result.size === 0) return []
    // 结果集分块取（防 IN 参数超限）；块内各自有序，拼接后需统一按
    // imported_at DESC 重排，否则跨块整体顺序错乱（分块拼接的常见坑）
    const resultIds = Array.from(result)
    const out: Photo[] = []
    for (const chunk of chunkIds(resultIds)) {
      const placeholders = chunk.map(() => '?').join(',')
      out.push(
        ...this.getBase(`deleted_at IS NULL AND id IN (${placeholders})`, 'imported_at DESC', chunk)
      )
    }
    out.sort((a, b) => b.importedAt - a.importedAt)
    return out
  }

  getFavoritePhotos(): Photo[] {
    return this.getBase('deleted_at IS NULL AND is_favorite = 1', 'imported_at DESC')
  }

  toggleFavorite(id: string): Photo | undefined {
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    return this.updatePhoto(id, { isFavorite: !existing.isFavorite })
  }

  // —— 批量重命名（五期）：磁盘改名 + DB 同步 ——

  /**
   * 批量重命名（磁盘改名 + DB 同步）。目标重名跳过。
   * 两种 payload：`{id, name}` = 渲染端已渲染好的最终基础名（F2 模板引擎，
   * 弹窗主路径——预览所见即提交值）；
   * `{id, pattern, start}` = 模板路径，P2 token 扩容起支持全部 RENAME_TOKENS
   * （shared evaluateRenameTokens 求值，渲染端预览与 AI 产出同一份实现）。
   * `opts.libraryName` 供 {library} token：库名在注册表里，photo 库 DB 查不到，
   * 由 IPC 层从 libraryRegistry 取好传入。
   */
  renameFiles(
    items: Array<{ id: string; pattern?: string; start?: number; name?: string }>,
    opts?: { libraryName?: string }
  ): {
    renamed: Array<{ id: string; fileName: string; filePath: string }>
    conflicts: Array<{ id: string; fileName: string }>
  } {
    const renamed: Array<{ id: string; fileName: string; filePath: string }> = []
    const conflicts: Array<{ id: string; fileName: string }> = []

    // B-21：先全量预检并生成计划，任何一条不合法/重名都只记冲突，不落盘；
    // 预检通过后逐条改名，中途 renameSync 失败则把本批已改的按逆序全部回滚。
    interface RenamePlan {
      photo: Photo
      originalPath: string
      originalName: string
      newName: string
      target: string
    }
    const plans: RenamePlan[] = []
    const plannedTargets = new Set<string>()

    for (const item of items) {
      const photo = this.getPhotoById(item.id)
      if (!photo) continue
      const ext = extname(photo.fileName)
      const dir = dirname(photo.filePath)
      let base: string
      if (typeof item.name === 'string' && item.name.trim().length > 0) {
        base = sanitizeFileNameBase(item.name.trim())
      } else {
        const seq = (item.start ?? 1) + renamed.length + conflicts.length + plans.length
        // pattern 与 name 同样消毒（审查 P1-2）：模板串来自渲染层，`../` 会逃出素材目录。
        // 序号占号语义保持：冲突跳过的条目也占一个号，避免中途改名导致后续序号回退
        const evaluated = evaluateRenameTokens(item.pattern ?? '', {
          fileName: photo.fileName,
          importedAt: photo.importedAt,
          index: seq,
          folderName: photo.folderId ? this.folderNameOf(photo.folderId) : undefined,
          fsCreatedAt: photo.fsCreatedAt,
          fsModifiedAt: photo.fsModifiedAt,
          takenAt: photo.takenAt,
          fileSize: photo.fileSize,
          rating: photo.rating,
          durationMs: photo.durationMs,
          width: photo.width,
          height: photo.height,
          id: photo.id,
          tags: photo.tags,
          libraryName: opts?.libraryName
        })
        base = sanitizeFileNameBase(evaluated)
      }
      const newName = `${base || extname(photo.fileName).slice(1) || photo.fileName}${ext}`
      const target = joinPath(dir, newName)
      // 双保险：解析后的目标必须仍在素材原目录内
      if (!isInsideOrEqual(target, dir)) {
        conflicts.push({ id: photo.id, fileName: newName })
        continue
      }
      // 目标已存在 = 冲突；同批次内两个条目算到同一目标也拒绝，避免后写覆盖先写。
      const targetKey = target.normalize('NFC').toLowerCase()
      if (existsSync(target) || plannedTargets.has(targetKey)) {
        conflicts.push({ id: photo.id, fileName: newName })
        continue
      }
      plannedTargets.add(targetKey)
      plans.push({
        photo,
        originalPath: photo.filePath,
        originalName: photo.fileName,
        newName,
        target
      })
    }

    const applied: RenamePlan[] = []
    const applyPlan = (plan: RenamePlan): void => {
      renameSync(plan.originalPath, plan.target)
      this.db
        .prepare(
          `UPDATE photo_photos SET file_path = ?, file_name = ?, updated_at = ? WHERE id = ?`
        )
        .run(plan.target, plan.newName, now(), plan.photo.id)
      applied.push(plan)
      renamed.push({ id: plan.photo.id, fileName: plan.newName, filePath: plan.target })
    }

    for (const plan of plans) {
      try {
        applyPlan(plan)
      } catch (err) {
        console.error(
          '[PhotoRepository] rename failed, rolling back batch:',
          plan.originalPath,
          err
        )
        // 逆序回滚：只回滚本次已成功改过的条目，未执行的计划保持原样。
        for (const done of [...applied].reverse()) {
          try {
            renameSync(done.target, done.originalPath)
            this.db
              .prepare(
                `UPDATE photo_photos SET file_path = ?, file_name = ?, updated_at = ? WHERE id = ?`
              )
              .run(done.originalPath, done.originalName, now(), done.photo.id)
          } catch (rollbackErr) {
            console.error('[PhotoRepository] rename rollback failed:', done.target, rollbackErr)
          }
        }
        // 失败项 + 未执行项逐条列出，调用方据此提示“整批已回滚”。
        for (const pending of plans) {
          conflicts.push({ id: pending.photo.id, fileName: pending.newName })
        }
        renamed.length = 0
        return { renamed, conflicts }
      }
    }
    return { renamed, conflicts }
  }

  // —— 评分 / 描述 ——

  setRating(id: string, rating: number): Photo | undefined {
    const clamped = Math.max(0, Math.min(5, Math.round(rating)))
    this.db
      .prepare(
        `UPDATE photo_photos SET rating = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
      )
      .run(clamped, now(), id)
    return this.getPhotoById(id)
  }

  setDescription(id: string, description: string): Photo | undefined {
    this.db
      .prepare(
        `UPDATE photo_photos SET description = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
      )
      .run(description, now(), id)
    return this.getPhotoById(id)
  }

  /** 批量更新（评分/描述/收藏等）：单事务一次 UPDATE ... WHERE id IN，替代逐张 IPC */
  updatePhotos(
    ids: string[],
    updates: Partial<Pick<Photo, 'rating' | 'description' | 'isFavorite' | 'lastViewedAt'>>
  ): Photo[] {
    if (ids.length === 0) return []
    const ts = now()
    const sets: string[] = ['updated_at = ?']
    const args: unknown[] = [ts]
    if (updates.rating !== undefined) {
      sets.push('rating = ?')
      args.push(Math.max(0, Math.min(5, Math.round(updates.rating))))
    }
    if (updates.description !== undefined) {
      sets.push('description = ?')
      args.push(updates.description)
    }
    if (updates.isFavorite !== undefined) {
      sets.push('is_favorite = ?')
      args.push(updates.isFavorite ? 1 : 0)
    }
    if (updates.lastViewedAt !== undefined) {
      sets.push('last_viewed_at = ?')
      args.push(updates.lastViewedAt)
    }
    const sqlBase = `UPDATE photo_photos SET ${sets.join(', ')} WHERE id IN (`
    this.db.transaction(() => {
      // id 分块：一条 UPDATE 绑定几万个 id 会超 SQLite 参数上限
      for (const chunk of chunkIds(ids)) {
        const placeholders = chunk.map(() => '?').join(',')
        this.db.prepare(`${sqlBase}${placeholders}) AND deleted_at IS NULL`).run(...args, ...chunk)
      }
    })()
    // 回读更新后的照片（保持入参顺序）；标签不在此次批量范围故直接复用
    const byId = new Map(this.getPhotosByIds(ids).map((p) => [p.id, p]))
    return ids.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
  }

  // —— 标签（字典化写入） ——

  private linkTag(photoId: string, tagName: string): void {
    const tag = this.tagRepo.create(tagName) // 同名（不区分大小写）复用已有行
    this.db
      .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, created_at) VALUES (?, ?, ?)`)
      .run(photoId, tag.id, now())
    this.tagRepo.bumpUsage(tag.id, 1)
  }

  addTag(id: string, tag: string): Photo | undefined {
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    if (existing.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return existing
    this.linkTag(id, tag)
    return this.getPhotoById(id)
  }

  removeTag(id: string, tagName: string): Photo | undefined {
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    const row = this.db
      .prepare(
        `SELECT pt.tag_id AS tagId FROM photo_tags pt
         LEFT JOIN tag_tags tt ON tt.id = pt.tag_id
         WHERE pt.photo_id = ? AND (tt.name = ? COLLATE NOCASE OR pt.tag_id = ?)`
      )
      .get(id, tagName, tagName) as { tagId: string } | undefined
    if (!row) return existing
    this.db.prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?`).run(id, row.tagId)
    this.tagRepo.bumpUsage(row.tagId, -1)
    return this.getPhotoById(id)
  }

  addTagToPhotos(ids: string[], tag: string): number {
    const tx = this.db.transaction((idList: string[]) => {
      let count = 0
      // 批量集合 SQL（审查 P3-4）：旧实现逐张 getPhotoById（2 条 SQL）+ linkTag，
      // 500 张选择 ≈ 2500 条语句；改为两条集合语句
      const tagName = tag.trim().toLowerCase()
      const existingTag = this.db
        .prepare(`SELECT id FROM tag_tags WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL`)
        .get(tagName) as { id: string } | undefined
      let tagId = existingTag?.id
      if (!tagId) {
        tagId = this.tagRepo.create(tag.trim())?.id // 同名（不区分大小写）复用已有行
        if (!tagId) return 0
      }
      for (const id of idList) {
        const photoExists = this.db
          .prepare(`SELECT 1 FROM photo_photos WHERE id = ? AND deleted_at IS NULL`)
          .get(id)
        if (!photoExists) continue
        const inserted = this.db
          .prepare(
            `INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, created_at) VALUES (?, ?, ?)`
          )
          .run(id, tagId, Date.now())
        if (inserted.changes > 0) count += 1
      }
      this.tagRepo.bumpUsage(tagId, count)
      return count
    })
    return tx(ids)
  }

  /**
   * M-04：把一张素材的标签集合设为给定值（导入元数据清单用）。
   * 按不区分大小写比较，保留库内已有标签的原始大小写；多余的移除、缺的补上。
   */
  setTags(id: string, tagNames: string[]): Photo | undefined {
    const existing = this.getPhotoById(id)
    if (!existing) return undefined
    const desired: string[] = []
    const desiredKeys = new Set<string>()
    for (const raw of tagNames) {
      const name = raw.trim().slice(0, 50)
      if (!name) continue
      const key = name.toLowerCase()
      if (desiredKeys.has(key)) continue
      desiredKeys.add(key)
      desired.push(name)
      if (desired.length >= 50) break
    }
    const currentKeys = new Set((existing.tags ?? []).map((t) => t.toLowerCase()))
    const toRemove = (existing.tags ?? []).filter((t) => !desiredKeys.has(t.toLowerCase()))
    const toAdd = desired.filter((t) => !currentKeys.has(t.toLowerCase()))
    if (toRemove.length === 0 && toAdd.length === 0) return existing
    this.db.transaction(() => {
      for (const name of toRemove) this.removeTag(id, name)
      for (const name of toAdd) this.linkTag(id, name)
    })()
    return this.getPhotoById(id)
  }

  removeTagFromPhotos(ids: string[], tagName: string): number {
    const tx = this.db.transaction((idList: string[]) => {
      let count = 0
      // 批量集合 SQL（审查 P3-4）：一次找出标签，逐项 DELETE 收集受影响行
      const row = this.db
        .prepare(`SELECT id FROM tag_tags WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL`)
        .get(tagName) as { id: string } | undefined
      if (!row) return 0
      const deleteStmt = this.db.prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?`)
      for (const id of idList) {
        const res = deleteStmt.run(id, row.id)
        if (res.changes > 0) count += 1
      }
      this.tagRepo.bumpUsage(row.id, -count)
      return count
    })
    return tx(ids)
  }

  /** 图库在用的标签名（去重排序） */
  getAllTags(): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT tt.name AS name
         FROM photo_tags pt
         JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL`
      )
      .all() as Array<{ name: string }>
    return Array.from(new Set(rows.map((r) => r.name))).sort()
  }

  getPhotoCount(): number {
    const r = this.db
      .prepare(`SELECT COUNT(*) AS n FROM photo_photos WHERE deleted_at IS NULL`)
      .get() as { n: number }
    return r.n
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

  // —— 处理管线（AssetProcessingService 回填） ——

  /** 回填 EXIF/缩略图/哈希/主色，并置 thumb_status = done */
  updateProcessingResult(id: string, result: PhotoProcessingResult): void {
    this.db
      .prepare(
        `UPDATE photo_photos SET
           taken_at = COALESCE(?, taken_at),
           width = COALESCE(?, width),
           height = COALESCE(?, height),
           duration_ms = ?,
           fps = COALESCE(?, fps),
           waveform = COALESCE(?, waveform),
           bpm = COALESCE(?, bpm),
           hash = COALESCE(?, hash),
           phash = ?,
           color_dominant = ?,
           color_hue = ?,
           palette = ?,
           camera_model = COALESCE(?, camera_model),
           lens_model = COALESCE(?, lens_model),
           iso = COALESCE(?, iso),
           aperture = COALESCE(?, aperture),
           shutter = COALESCE(?, shutter),
           focal_length = COALESCE(?, focal_length),
           latitude = COALESCE(?, latitude),
           longitude = COALESCE(?, longitude),
           thumb_status = 1,
           updated_at = ?
         WHERE id = ?`
      )
      .run(
        result.takenAt ?? null,
        result.width ?? null,
        result.height ?? null,
        result.durationMs ?? null,
        result.fps ?? null,
        // 峰值是 Uint8Array，better-sqlite3 直接当 BLOB 绑定
        result.waveform ?? null,
        result.bpm ?? null,
        result.hash ?? null,
        result.phash ?? null,
        result.colorDominant ?? null,
        result.colorDominant ? hueBucketOf(result.colorDominant) : null,
        result.palette ? JSON.stringify(result.palette) : null,
        result.cameraModel ?? null,
        result.lensModel ?? null,
        result.iso ?? null,
        result.aperture ?? null,
        result.shutter ?? null,
        result.focalLength ?? null,
        result.latitude ?? null,
        result.longitude ?? null,
        now(),
        id
      )
  }

  /**
   * 就地编辑后回写"文件事实"：尺寸与大小。
   *
   * 为什么不能等处理管线来填：图片分支的 updateProcessingResult 压根不传 width/height
   * （只有 video/pdf 传），而那条 SQL 又是 `width = COALESCE(?, width)`——
   * 于是转一次 90°，文件已经是竖的、库里还记着横的，颜色/尺寸筛选与壁纸适配全按旧值算。
   * 单靠"重新入队"补不回来，必须由改文件的人当场写。
   */
  updateFileFacts(
    id: string,
    facts: { size: number; width: number | null; height: number | null }
  ): void {
    this.db
      .prepare(
        `UPDATE photo_photos SET file_size = ?, width = ?, height = ?, updated_at = ? WHERE id = ?`
      )
      .run(facts.size, facts.width, facts.height, now(), id)
  }

  setThumbStatus(id: string, status: 0 | 1 | 2, error?: string | null): void {
    this.db
      .prepare(`UPDATE photo_photos SET thumb_status = ?, thumb_error = ? WHERE id = ?`)
      .run(status, status === 2 ? (error ?? null) : null, id)
    // E-10：thumb_status 是既有热路径字段，分析面板从它派生同一份状态，避免两套真相
    this.setAnalysisStage(
      id,
      'thumb',
      status === 1 ? 'done' : status === 2 ? 'failed' : 'pending',
      status === 2 ? (error ?? '缩略图生成失败') : undefined
    )
  }

  /**
   * 待处理的图片（按导入时间正序，旧图优先）。
   * statusOnly=false（默认）只取 0=未处理；启动恢复用，避免永久失败的图每次启动反复重试。
   * statusOnly=true 额外包含 2=失败（手动「重新处理」场景）。
   */
  getProcessingPending(limit?: number, statusOnly = false): Photo[] {
    const cond = statusOnly ? 'thumb_status != 1' : 'thumb_status = 0'
    const sql = `${PHOTO_SELECT} WHERE deleted_at IS NULL AND ${cond} ORDER BY imported_at ASC${limit ? ' LIMIT ?' : ''}`
    const rows = (
      limit ? this.db.prepare(sql).all(limit) : this.db.prepare(sql).all()
    ) as PhotoRow[]
    return this.loadPhotos(rows)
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

function basename(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return idx >= 0 ? p.slice(idx + 1) : p
}

function dateSectionOf(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** LIKE 通配符转义（% _ \） */
export const photoRepository = new PhotoRepository()
