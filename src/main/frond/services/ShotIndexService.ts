/**
 * Leaf × Frond · 截图索引服务
 *
 * - 扫描 Leaf 当前资源库的 screenshots/ 目录（以及系统图片目录下的 Leaf Screenshots），
 *   把真实存在的图片登记进 frond_shot_index（不复制文件）
 * - 新截图落盘时由 ScreenshotService 主动调用 indexFile() 立即登记
 * - OCR 回填目前留待后续 tesseract.js 接入：新条目状态为 pending
 */
import { app, shell } from 'electron'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { getActiveLibrary } from '../../modules/libraryRegistry'
import { shotIndexRepository, type ShotOcrStatus } from '../db/repos/ShotIndexRepository'
import type { ShotIndexEntry, ShotIndexSummary } from '@shared/frond/wire/shots'

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const MAX_SCAN_FILES = 5000

function candidateDirs(): string[] {
  const dirs: string[] = []
  try {
    dirs.push(join(getActiveLibrary().path, 'screenshots'))
  } catch {
    /* no active library */
  }
  try {
    dirs.push(join(app.getPath('pictures'), 'Leaf Screenshots'))
  } catch {
    /* ignore */
  }
  return [...new Set(dirs)]
}

class ShotIndexService {
  private statsFromSummary(indexed: number, dirs: string[]): ShotIndexSummary {
    const stats = shotIndexRepository.stats()
    return {
      indexed,
      total: stats.total,
      pending: stats.pending,
      done: stats.done,
      failed: stats.failed,
      dirs
    }
  }

  /** 扫描候选目录并登记/更新条目；返回索引摘要 */
  sync(): ShotIndexSummary {
    const dirs = candidateDirs()
    const scanned: string[] = []
    const rows: Array<{
      filePath: string
      fileName: string
      fileSize: number
      mtime: number
      capturedAt: number
    }> = []
    for (const dir of dirs) {
      if (!existsSync(dir)) continue
      scanned.push(dir)
      let count = 0
      try {
        const entries = readdirSync(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (count >= MAX_SCAN_FILES) break
          if (!entry.isFile()) continue
          const ext = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase()
          if (!IMAGE_EXT.has(ext)) continue
          const filePath = join(dir, entry.name)
          try {
            const st = statSync(filePath)
            rows.push({
              filePath,
              fileName: basename(filePath),
              fileSize: st.size,
              mtime: Math.floor(st.mtimeMs),
              capturedAt: Math.floor(st.mtimeMs)
            })
            count += 1
          } catch {
            /* 文件在扫描期间消失，跳过 */
          }
        }
      } catch {
        /* 目录不可读，跳过 */
      }
    }
    if (rows.length > 0) shotIndexRepository.upsert(rows)
    return this.statsFromSummary(rows.length, scanned)
  }

  /** 单张新截图落盘后立即登记 */
  indexFile(filePath: string, size?: number): void {
    try {
      const st = statSync(filePath)
      const now = Date.now()
      shotIndexRepository.upsert([
        {
          filePath,
          fileName: basename(filePath),
          fileSize: typeof size === 'number' ? size : st.size,
          mtime: Math.floor(st.mtimeMs),
          capturedAt: now
        }
      ])
    } catch {
      /* 文件不可读时忽略，后续 sync 会再发现 */
    }
  }

  search(query: string, limit = 20): ShotIndexEntry[] {
    const q = query.trim()
    const rows = shotIndexRepository.search(q ? { q } : {}, Math.max(1, Math.min(limit, 100)))
    return rows.map((r) => ({ ...r, ocrStatus: r.ocrStatus as ShotOcrStatus }))
  }

  latest(): ShotIndexEntry | null {
    const row = shotIndexRepository.latest()
    return row ? { ...row, ocrStatus: row.ocrStatus as ShotOcrStatus } : null
  }

  stats(): ShotIndexSummary {
    return this.statsFromSummary(0, [])
  }

  async open(filePath: string): Promise<boolean> {
    if (!shotIndexRepository.hasPath(filePath)) return false
    const error = await shell.openPath(filePath)
    return error === ''
  }

  reveal(filePath: string): boolean {
    if (!shotIndexRepository.hasPath(filePath)) return false
    shell.showItemInFolder(filePath)
    return true
  }
}

export const shotIndexService = new ShotIndexService()