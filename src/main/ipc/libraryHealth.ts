/**
 * A-05 / A-06：库体检与存储分析（只读聚合，不修改任何素材）。
 *
 * 数据来源全部是已有表/服务：
 * - photo_photos：总数、占用、断链标记、缩略图状态、重复哈希、按类型/扩展名/文件夹/年份
 * - photo_vectors：已建向量数
 * - ThumbnailService.cacheStats：缩略图缓存占用 + 孤儿目录
 * - BackupSchedulerService.getConfig + backups 目录：备份状态/占用
 * - database.path()：主库 + WAL/SHM 体积
 */
import { existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { ipcMain } from 'electron'
import { database } from '../db/database'
import { getActiveLibrary, activeRoot } from '../modules/libraryRegistry'
import { getThumbnailService } from '../services/ThumbnailService'
import { backupSchedulerService } from '../services/BackupSchedulerService'
import { databaseHealthService } from '../services/DatabaseHealthService'
import { thumbnailCacheService } from '../services/ThumbnailCacheService'
import { photoRepository } from '../db/repos'
import type { SmartAlbumRules } from '@shared/smartAlbumRules'

import { safeHandle } from '../ipc/utils'
type HealthIssueView = Pick<
  SmartAlbumRules,
  'missing' | 'thumbFailed' | 'thumbPending' | 'vectorMissing' | 'analysisFailed'
>

export interface HealthIssue {
  key:
    | 'missing'
    | 'thumbFailed'
    | 'thumbPending'
    | 'duplicates'
    | 'vectorPending'
    | 'orphanThumbs'
    | 'analysisFailed'
  label: string
  count: number
  hint: string
  /** 可一键处理的动作；没有入口的项只展示 */
  action?: 'rescanMissing' | 'openDuplicates' | 'pruneOrphans'
  /** A-05：一键定位到只读临时智能夹（不落库，不生成永久收藏夹） */
  view?: HealthIssueView
}

export interface StorageBucket {
  label: string
  count: number
  bytes: number
}

export interface TopFile {
  id: string
  fileName: string
  filePath: string
  size: number
}

export interface LibraryHealthReport {
  generatedAt: number
  libraryName: string
  root: string
  totals: {
    photos: number
    bytes: number
    trashPhotos: number
    trashBytes: number
    dbBytes: number
    backupBytes: number
  }
  issues: HealthIssue[]
  /** E-10：分析失败明细（最多 50 条，供体检面板直接定位） */
  analysisFailures: Array<{
    photoId: string
    fileName: string
    filePath: string
    stage: string
    error: string
    at: number
  }>
  storage: {
    byKind: StorageBucket[]
    byExt: StorageBucket[]
    byFolder: StorageBucket[]
    byYear: StorageBucket[]
    topFiles: TopFile[]
    thumbBytes: number
    thumbFiles: number
    orphanThumbBytes: number
    orphanThumbDirs: number
  }
  backup: {
    enabled: boolean
    lastAt: number | null
    intervalDays: number
    keep: number
    count: number
  }
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function dirBytes(dir: string): { bytes: number; count: number } {
  let bytes = 0
  let count = 0
  try {
    for (const name of readdirSync(dir)) {
      try {
        const st = statSync(join(dir, name))
        if (st.isFile()) {
          bytes += st.size
          count += 1
        }
      } catch {
        /* 扫描期间删除：忽略 */
      }
    }
  } catch {
    /* 目录不存在 */
  }
  return { bytes, count }
}

export function registerLibraryHealthIpcHandlers(): void {
  ipcMain.removeHandler('libraryHealth:getReport')
  safeHandle('libraryHealth:getReport', async (): Promise<LibraryHealthReport> => {
    const db = database.handle
    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(file_size), 0) AS bytes
           FROM photo_photos WHERE deleted_at IS NULL`
      )
      .get() as { n: number; bytes: number }
    const trashRow = db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(file_size), 0) AS bytes
           FROM photo_photos WHERE deleted_at IS NOT NULL`
      )
      .get() as { n: number; bytes: number }
    const missing = num(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM photo_photos
              WHERE deleted_at IS NULL AND missing_at IS NOT NULL`
          )
          .get() as { n: number }
      ).n
    )
    const thumbFailed = num(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM photo_photos WHERE deleted_at IS NULL AND thumb_status = 2`
          )
          .get() as { n: number }
      ).n
    )
    const thumbPending = num(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM photo_photos WHERE deleted_at IS NULL AND thumb_status = 0`
          )
          .get() as { n: number }
      ).n
    )
    const duplicates = num(
      (
        db
          .prepare(
            `SELECT COALESCE(SUM(n - 1), 0) AS n FROM (
               SELECT COUNT(*) AS n FROM photo_photos
                WHERE deleted_at IS NULL AND hash IS NOT NULL AND hash <> ''
                GROUP BY hash HAVING n > 1
             )`
          )
          .get() as { n: number }
      ).n
    )
    const vectorAnalyzed = num(
      (db.prepare(`SELECT COUNT(*) AS n FROM photo_vectors`).get() as { n: number }).n
    )
    const totalPhotos = num(totalRow.n)
    const vectorPending = Math.max(0, totalPhotos - vectorAnalyzed)

    const byKind = db
      .prepare(
        `SELECT COALESCE(NULLIF(kind, ''), 'other') AS label, COUNT(*) AS count,
                COALESCE(SUM(file_size), 0) AS bytes
           FROM photo_photos WHERE deleted_at IS NULL
          GROUP BY label ORDER BY bytes DESC`
      )
      .all() as StorageBucket[]
    const byExt = db
      .prepare(
        `SELECT COALESCE(NULLIF(LOWER(file_ext), ''), '其他') AS label, COUNT(*) AS count,
                COALESCE(SUM(file_size), 0) AS bytes
           FROM photo_photos WHERE deleted_at IS NULL
          GROUP BY label ORDER BY bytes DESC LIMIT 12`
      )
      .all() as StorageBucket[]
    const byFolder = db
      .prepare(
        `SELECT COALESCE(f.name, '未归类') AS label, COUNT(*) AS count,
                COALESCE(SUM(p.file_size), 0) AS bytes
           FROM photo_photos p
           LEFT JOIN photo_folders f ON f.id = p.folder_id
          WHERE p.deleted_at IS NULL
          GROUP BY p.folder_id ORDER BY bytes DESC LIMIT 8`
      )
      .all() as StorageBucket[]
    const yearRows = db
      .prepare(`SELECT imported_at, file_size FROM photo_photos WHERE deleted_at IS NULL`)
      .all() as Array<{ imported_at: number | null; file_size: number | null }>
    const yearMap = new Map<string, { count: number; bytes: number }>()
    for (const r of yearRows) {
      const y = r.imported_at ? new Date(r.imported_at).getFullYear().toString() : '未知'
      const cur = yearMap.get(y) ?? { count: 0, bytes: 0 }
      cur.count += 1
      cur.bytes += num(r.file_size)
      yearMap.set(y, cur)
    }
    const byYear: StorageBucket[] = [...yearMap.entries()]
      .map(([label, v]) => ({ label, ...v }))
      .sort((a, b) => {
        if (a.label === '未知') return 1
        if (b.label === '未知') return -1
        return Number(b.label) - Number(a.label)
      })

    const topFiles = db
      .prepare(
        `SELECT id, file_name AS fileName, file_path AS filePath, file_size AS size
           FROM photo_photos WHERE deleted_at IS NULL
          ORDER BY file_size DESC LIMIT 20`
      )
      .all() as TopFile[]

    const thumbSvc = getThumbnailService()
    const validIds = new Set(
      (db.prepare(`SELECT id FROM photo_photos`).all() as Array<{ id: string }>).map((r) => r.id)
    )
    const thumbStats = thumbSvc
      ? await thumbSvc.cacheStats(validIds)
      : { bytes: 0, files: 0, orphanBytes: 0, orphanDirs: 0 }

    const dbPath = database.path()
    let dbBytes = 0
    for (const p of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      try {
        if (existsSync(p)) dbBytes += statSync(p).size
      } catch {
        /* ignore */
      }
    }
    const backupCfg = backupSchedulerService.getConfig()
    const backupDirStats = dirBytes(backupCfg.dir)

    const analysisFailed = num(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM photo_photos
              WHERE deleted_at IS NULL AND analysis_status LIKE '%"state":"failed"%'`
          )
          .get() as { n: number }
      ).n
    )
    const analysisFailures = photoRepository.listAnalysisFailed(50)

    const issueList: HealthIssue[] = [
      {
        key: 'missing',
        label: '断链素材',
        count: missing,
        hint: '原文件已不在原路径；可右键重新定位，或对文件夹批量重定位',
        action: 'rescanMissing' as const,
        view: { missing: true }
      },
      {
        key: 'thumbFailed',
        label: '缩略图失败',
        count: thumbFailed,
        hint: '损坏/无法解码的文件；可定位到临时筛选后处理',
        view: { thumbFailed: true }
      },
      {
        key: 'thumbPending',
        label: '待生成缩略图',
        count: thumbPending,
        hint: '后台队列还没处理到；大库首次导入后会逐步消化',
        view: { thumbPending: true }
      },
      {
        key: 'duplicates',
        label: '疑似重复',
        count: duplicates,
        hint: '按内容哈希统计的多余副本数；可在查重面板逐组确认',
        action: 'openDuplicates' as const
      },
      {
        key: 'vectorPending',
        label: '未建向量',
        count: vectorPending,
        hint: '不影响基础搜索；启用语义搜索/以图找图前建议先建索引',
        view: { vectorMissing: true }
      },
      {
        key: 'orphanThumbs',
        label: '孤儿缩略图',
        count: thumbStats.orphanDirs,
        hint: '素材记录已删除但缓存目录还在；只占空间，不影响使用',
        action: 'pruneOrphans' as const
      },
      {
        key: 'analysisFailed',
        label: '分析失败',
        count: analysisFailed,
        hint: 'OCR/文档正文/向量/视觉打标失败；可定位后逐项重试或忽略',
        view: { analysisFailed: true }
      }
    ]
    const issues = issueList.filter((i) => i.count > 0)

    const active = getActiveLibrary()
    return {
      generatedAt: Date.now(),
      libraryName: active.name,
      root: activeRoot() ?? '',
      totals: {
        photos: totalPhotos,
        bytes: num(totalRow.bytes),
        trashPhotos: num(trashRow.n),
        trashBytes: num(trashRow.bytes),
        dbBytes,
        backupBytes: backupDirStats.bytes
      },
      issues,
      analysisFailures,
      storage: {
        byKind,
        byExt,
        byFolder,
        byYear,
        topFiles,
        thumbBytes: thumbStats.bytes,
        thumbFiles: thumbStats.files,
        orphanThumbBytes: thumbStats.orphanBytes,
        orphanThumbDirs: thumbStats.orphanDirs
      },
      backup: {
        enabled: backupCfg.enabled,
        lastAt: backupCfg.lastAt,
        intervalDays: backupCfg.intervalDays,
        keep: backupCfg.keep,
        count: backupDirStats.count
      }
    }
  })

  // H-10：数据库完整性体检 / 整理。只读检查可随时跑；optimize 会在关库时也自动跑一次。
  safeHandle('libraryHealth:checkDb', () => {
    const db = database.handle
    const started = Date.now()
    const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>
    const foreignKeys = db.pragma('foreign_key_check') as Array<{
      table: string
      rowid: number
      parent: string
      fkid: number
    }>
    const quick = db.pragma('quick_check') as Array<{ quick_check: string }>
    const pageCount = num((db.pragma('page_count', { simple: true }) as number) ?? 0)
    const freelist = num((db.pragma('freelist_count', { simple: true }) as number) ?? 0)
    const pageSize = num((db.pragma('page_size', { simple: true }) as number) ?? 0)
    return {
      ok:
        integrity.every((r) => r.integrity_check === 'ok') &&
        foreignKeys.length === 0 &&
        quick.every((r) => r.quick_check === 'ok'),
      integrity: integrity.map((r) => r.integrity_check),
      quickCheck: quick.map((r) => r.quick_check),
      foreignKeyViolations: foreignKeys.slice(0, 20),
      pageCount,
      freelistPages: freelist,
      pageSize,
      reclaimableBytes: freelist * pageSize,
      elapsedMs: Date.now() - started
    }
  })

  // H-10：月度自动体检状态 / 手动立即体检（quick_check，不阻塞到 integrity 全扫）
  safeHandle('libraryHealth:getAutoCheck', () => databaseHealthService.getStatus())
  safeHandle('libraryHealth:runAutoCheck', () => databaseHealthService.runCheck())

  // H-10：VACUUM 阈值策略——空闲页占比 ≥20% 且可回收 ≥20MB 才允许，避免每次小删都重写整库
  safeHandle('libraryHealth:vacuumDb', () => {
    const db = database.handle
    const pageCount = num((db.pragma('page_count', { simple: true }) as number) ?? 0)
    const freelist = num((db.pragma('freelist_count', { simple: true }) as number) ?? 0)
    const pageSize = num((db.pragma('page_size', { simple: true }) as number) ?? 0)
    const reclaimableBytes = freelist * pageSize
    const ratio = pageCount > 0 ? freelist / pageCount : 0
    const minBytes = 20 * 1024 * 1024
    if (pageCount === 0 || reclaimableBytes < minBytes || ratio < 0.2) {
      return {
        ok: false,
        skipped: true,
        reason:
          reclaimableBytes < minBytes
            ? '可回收空间不足 20MB，暂不需要 VACUUM'
            : '空闲页占比不足 20%，收益低于整库重写成本',
        pageCount,
        freelistPages: freelist,
        reclaimableBytes,
        ratio
      }
    }
    const started = Date.now()
    db.pragma('wal_checkpoint(TRUNCATE)')
    db.exec('VACUUM')
    db.pragma('wal_checkpoint(TRUNCATE)')
    return {
      ok: true,
      skipped: false,
      elapsedMs: Date.now() - started,
      pageCountBefore: pageCount,
      reclaimableBytesBefore: reclaimableBytes
    }
  })

  safeHandle('libraryHealth:optimizeDb', () => {
    const db = database.handle
    const started = Date.now()
    db.pragma('optimize')
    const checkpoint = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{
      busy: number
      log: number
      checkpointed: number
    }>
    return {
      ok: true,
      elapsedMs: Date.now() - started,
      checkpoint: checkpoint[0] ?? null
    }
  })

  // H-06：缩略图缓存治理。先清孤儿；给了 maxBytes 再按 mtime 做 LRU。
  safeHandle('libraryHealth:pruneThumbs', async (_e, opts?: { maxBytes?: number }) => {
    const svc = getThumbnailService()
    if (!svc) throw new Error('缩略图服务未就绪')
    const maxBytes =
      typeof opts?.maxBytes === 'number' && Number.isFinite(opts.maxBytes) && opts.maxBytes > 0
        ? Math.floor(opts.maxBytes)
        : undefined
    const rows = database.handle.prepare(`SELECT id FROM photo_photos`).all() as Array<{
      id: string
    }>
    const ids = new Set(rows.map((r) => r.id))
    return svc.prune(ids, maxBytes)
  })

  // H-06：容量上限可配 + 缺失缩略图重建
  ipcMain.removeHandler('libraryHealth:getThumbCacheConfig')
  safeHandle('libraryHealth:getThumbCacheConfig', () => ({
    limitMb: thumbnailCacheService.getLimitMb(),
    lastAutoPruneAt: thumbnailCacheService.getLastAutoPruneAt()
  }))
  ipcMain.removeHandler('libraryHealth:setThumbCacheLimit')
  safeHandle('libraryHealth:setThumbCacheLimit', async (_e, mb: number) => {
    const limitMb = thumbnailCacheService.setLimitMb(mb)
    const result = await thumbnailCacheService.run(false)
    return { limitMb, result }
  })
  ipcMain.removeHandler('libraryHealth:rebuildThumbs')
  safeHandle('libraryHealth:rebuildThumbs', async (_e, limit?: number) =>
    thumbnailCacheService.rebuildMissing(limit)
  )

  // 自动整理：启动 90 秒后首次，之后每 6 小时检查，24 小时内最多跑一次
  thumbnailCacheService.start()
}
