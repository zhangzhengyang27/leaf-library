/**
 * H-11：本地性能面板的数据采集（内存 / CPU / 库体积 / 素材数）。
 *
 * 只读当前进程与 DB，不改任何状态；渲染层点「刷新」才调用，避免常驻采样。
 */
import { statSync, existsSync } from 'node:fs'
import type Database from 'better-sqlite3'

export interface PerfStats {
  generatedAt: number
  rssBytes: number
  heapUsedBytes: number
  heapTotalBytes: number
  externalBytes: number
  /** 进程启动以来的平均 CPU 占用（0–100，单核口径） */
  cpuPercent: number
  dbBytes: number
  walBytes: number
  photoCount: number
}

export async function collectPerfStats(
  db: Database.Database,
  dbPath: string
): Promise<PerfStats> {
  const mem = await process.getProcessMemoryInfo()
  const heap = process.memoryUsage()
  const cpu = process.getCPUUsage()
  const size = (p: string): number => {
    try {
      return existsSync(p) ? statSync(p).size : 0
    } catch {
      return 0
    }
  }
  const row = db.prepare('SELECT COUNT(*) AS c FROM photo_photos').get() as { c: number }
  return {
    generatedAt: Date.now(),
    rssBytes: mem.residentSet * 1024,
    heapUsedBytes: heap.heapUsed,
    heapTotalBytes: heap.heapTotal,
    externalBytes: heap.external,
    cpuPercent: Math.round(cpu.percentCPUUsage * 10) / 10,
    dbBytes: size(dbPath),
    walBytes: size(`${dbPath}-wal`),
    photoCount: row.c
  }
}
