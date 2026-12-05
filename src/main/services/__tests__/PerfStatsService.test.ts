import { describe, expect, it, vi, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { collectPerfStats } from '../PerfStatsService'

const root = mkdtempSync(join(tmpdir(), 'leaf-perf-'))
const dbPath = join(root, 'leaf.db')
const db = new Database(dbPath)
db.exec('CREATE TABLE photo_photos (id TEXT PRIMARY KEY)')
db.prepare('INSERT INTO photo_photos (id) VALUES (?)').run('a')
db.prepare('INSERT INTO photo_photos (id) VALUES (?)').run('b')
writeFileSync(`${dbPath}-wal`, 'wal')

describe('H-11 性能面板采集', () => {
  it('返回内存/CPU/库体积/素材数，且不改库', async () => {
    Object.defineProperty(process, 'getProcessMemoryInfo', {
      configurable: true,
      value: vi.fn().mockResolvedValue({ residentSet: 2048 })
    })
    Object.defineProperty(process, 'getCPUUsage', {
      configurable: true,
      value: vi.fn().mockReturnValue({ percentCPUUsage: 12.34 })
    })
    const stats = await collectPerfStats(db, dbPath)
    expect(stats.rssBytes).toBe(2048 * 1024)
    expect(stats.cpuPercent).toBe(12.3)
    expect(stats.photoCount).toBe(2)
    expect(stats.dbBytes).toBeGreaterThan(0)
    expect(stats.walBytes).toBe(3)
    expect(stats.heapUsedBytes).toBeGreaterThan(0)
    delete (process as unknown as Record<string, unknown>).getProcessMemoryInfo
    delete (process as unknown as Record<string, unknown>).getCPUUsage
  })
})

afterAll(() => {
  db.close()
  rmSync(root, { recursive: true, force: true })
})
