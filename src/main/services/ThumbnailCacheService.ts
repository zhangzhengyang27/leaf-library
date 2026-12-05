/**
 * H-06：缩略图缓存治理的自动执行器。
 *
 * 手动入口（库体检「清理孤儿 / 按 2GB 上限整理」）已有；这里补三件事：
 * - 按库可配置容量上限（默认 2GB，128MB–10GB）；
 * - 启动 90 秒后与每 6 小时检查一次，24 小时内最多真正整理一次；
 * - 缺失缩略图重建（只处理图片，单次上限 200，失败逐条计数，不阻塞调用方）。
 *
 * 缩略图是可重建缓存，删除安全；不碰原图。扫描/整理都在主进程异步执行。
 */
import type { PrefRepository } from '../db/repos/PrefRepository'
import { prefRepository } from '../db/repos/PrefRepository'
import { database } from '../db/database'
import { photoRepository } from '../db/repos/PhotoRepository'
import { getThumbnailService, type ThumbnailService } from './ThumbnailService'

const LIMIT_KEY = 'thumb:cacheLimitMb'
const LAST_KEY = 'thumb:lastAutoPruneAt'
const DEFAULT_LIMIT_MB = 2048
const MIN_LIMIT_MB = 128
const MAX_LIMIT_MB = 10 * 1024
const AUTO_INTERVAL_MS = 6 * 60 * 60 * 1000
const AUTO_MIN_GAP_MS = 24 * 60 * 60 * 1000
const START_DELAY_MS = 90 * 1000
const REBUILD_LIMIT = 200

export interface ThumbCachePruneResult {
  removedOrphanDirs: number
  removedFiles: number
  freedBytes: number
  totalBytes: number
}

export class ThumbnailCacheService {
  private timer: ReturnType<typeof setInterval> | null = null
  private startTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly prefs: Pick<PrefRepository, 'get' | 'set'> = prefRepository,
    private readonly thumbs: () => ThumbnailService = getThumbnailService,
    private readonly validIds: () => string[] = () =>
      (database.handle.prepare(`SELECT id FROM photo_photos`).all() as Array<{ id: string }>).map(
        (r) => r.id
      ),
    private readonly imagePhotos: () => Array<{ id: string; filePath: string }> = () =>
      photoRepository
        .getAll()
        .filter((p) => p.kind === 'image')
        .map((p) => ({ id: p.id, filePath: p.filePath })),
    private readonly now: () => number = Date.now
  ) {}

  getLimitMb(): number {
    const raw = Number(this.prefs.get(LIMIT_KEY) ?? DEFAULT_LIMIT_MB)
    return Number.isFinite(raw) && raw >= MIN_LIMIT_MB && raw <= MAX_LIMIT_MB
      ? Math.floor(raw)
      : DEFAULT_LIMIT_MB
  }

  setLimitMb(mb: number): number {
    const next = Math.min(MAX_LIMIT_MB, Math.max(MIN_LIMIT_MB, Math.floor(Number(mb) || 0)))
    this.prefs.set(LIMIT_KEY, String(next))
    return next
  }

  getLastAutoPruneAt(): number {
    return Number(this.prefs.get(LAST_KEY) ?? 0) || 0
  }

  /** 手动/自动共用；auto=true 时 24 小时内跳过 */
  async run(auto = false): Promise<ThumbCachePruneResult | null> {
    const now = this.now()
    if (auto && now - this.getLastAutoPruneAt() < AUTO_MIN_GAP_MS) return null
    const svc = this.thumbs()
    const result = await svc.prune(new Set(this.validIds()), this.getLimitMb() * 1024 * 1024)
    this.prefs.set(LAST_KEY, String(now))
    return result
  }

  /** 重建缺失的 256 缩略图；只做图片，最多 200 张，失败不抛出 */
  async rebuildMissing(limit = REBUILD_LIMIT): Promise<{
    scanned: number
    rebuilt: number
    failed: number
    skipped: number
  }> {
    const svc = this.thumbs()
    const max = Math.min(REBUILD_LIMIT, Math.max(1, Math.floor(limit) || REBUILD_LIMIT))
    const all = this.imagePhotos()
    let scanned = 0
    let rebuilt = 0
    let failed = 0
    let skipped = 0
    let cursor = 0

    const worker = async (): Promise<void> => {
      while (cursor < all.length && rebuilt + failed < max) {
        const photo = all[cursor++]
        scanned += 1
        if (!photo || svc.has(photo.id, 256)) {
          skipped += 1
          continue
        }
        try {
          await svc.generate(photo.id, photo.filePath, 256)
          rebuilt += 1
        } catch {
          failed += 1
        }
      }
    }

    await Promise.all([worker(), worker()])
    return { scanned, rebuilt, failed, skipped }
  }

  start(): void {
    if (this.timer || this.startTimer) return
    this.startTimer = setTimeout(() => {
      this.startTimer = null
      void this.run(true)
    }, START_DELAY_MS)
    this.startTimer.unref?.()
    this.timer = setInterval(() => void this.run(true), AUTO_INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.startTimer) clearTimeout(this.startTimer)
    if (this.timer) clearInterval(this.timer)
    this.startTimer = null
    this.timer = null
  }
}

export const thumbnailCacheService = new ThumbnailCacheService()
