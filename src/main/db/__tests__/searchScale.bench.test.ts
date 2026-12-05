/**
 * D-17：搜索性能基准（默认跳过；CI 的 bench job 会跑 10 万条）。
 * H-11：同一合成库顺带测网格分页（getPhotosPage）的 p95。
 *
 * 覆盖：1k / 1万 / 5万 / 10万 合成库；固定查询集；记录 p50/p95、插入吞吐、
 * 索引体积与 2 字中文 FTS 计数耗时。阈值按 10 万条设上限，防止回归悄悄变慢。
 *
 * 本地：
 *   $env:SEARCH_BENCH='1'; $env:SEARCH_BENCH_N='10000'
 *   pnpm exec vitest run src/main/db/__tests__/searchScale.bench.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'

const suite = process.env.SEARCH_BENCH === '1' ? describe : describe.skip
const N = Math.max(1000, Number(process.env.SEARCH_BENCH_N ?? 100_000))

function pct(samples: number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0
}

suite(`D-17 搜索性能基准（${N.toLocaleString()} 条）`, () => {
  let db: Database.Database
  let photos: PhotoRepository
  let insertMs = 0
  let indexBytes = 0

  beforeAll(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
    const t0 = performance.now()
    const insert = db.transaction(() => {
      for (let i = 0; i < N; i += 1) {
        const p = photos.addPhoto(`/素材-城市${String(i).padStart(6, '0')}-夜景.png`)
        if (i % 1000 === 0) photos.setDescription(p.id, `海边日落 sunset 编号${i}`)
      }
    })
    insert()
    insertMs = performance.now() - t0
    indexBytes =
      (db.pragma('page_count', { simple: true }) as number) *
      (db.pragma('page_size', { simple: true }) as number)
    console.info(
      `[D-17] N=${N} 插入 ${insertMs.toFixed(0)}ms（${(N / (insertMs / 1000)).toFixed(0)} 条/s），` +
        `库文件 ${(indexBytes / 1024 / 1024).toFixed(1)}MB`
    )
  }, 600_000)

  afterAll(() => closeTestDb(db))

  it('固定查询集 p50/p95 与阈值', () => {
    const queries = ['素材-城市000123', '000123', 'chengshi000123', 'sunset', '海边日落']
    const all: number[] = []
    const memBefore = process.memoryUsage().heapUsed
    for (const q of queries) {
      const samples: number[] = []
      let hits = 0
      for (let i = 0; i < 15; i += 1) {
        const t0 = performance.now()
        hits = photos.searchPhotos(q).length
        samples.push(performance.now() - t0)
      }
      all.push(...samples)
      console.info(
        `[D-17] "${q}" hits=${hits} p50=${pct(samples, 0.5).toFixed(2)}ms p95=${pct(samples, 0.95).toFixed(2)}ms`
      )
      expect(hits).toBeGreaterThan(0)
    }
    const p95 = pct(all, 0.95)
    const heapDeltaMb = (process.memoryUsage().heapUsed - memBefore) / 1024 / 1024
    console.info(
      `[D-17] 汇总 p50=${pct(all, 0.5).toFixed(2)}ms p95=${p95.toFixed(2)}ms ` +
        `heapΔ=${heapDeltaMb.toFixed(1)}MB`
    )
    // 10 万条下选择性查询应在数十毫秒级；留出 CI 慢盘余量。
    expect(p95).toBeLessThan(N >= 100_000 ? 300 : 150)
    // 查询结果按页加载，不应把整库物化进堆；1GB 是明显的泄漏信号。
    expect(heapDeltaMb).toBeLessThan(1024)
    // 插入吞吐兜底：10 万条不应慢到分钟级。
    expect(insertMs).toBeLessThan(600_000)
  }, 120_000)

  it('2 字中文 bigram 计数 p95 < 200ms', () => {
    const stmt = db.prepare(
      `SELECT COUNT(*) AS n FROM photo_photos
       WHERE deleted_at IS NULL
         AND rowid IN (SELECT rowid FROM photo_bigram_fts WHERE photo_bigram_fts MATCH ?)`
    )
    const samples: number[] = []
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now()
      stmt.get('"城市"')
      samples.push(performance.now() - t0)
    }
    const p95 = pct(samples, 0.95)
    console.info(`[D-17] 2 字「城市」计数 p95=${p95.toFixed(2)}ms`)
    expect(p95).toBeLessThan(200)
  }, 60_000)

  it('H-11 网格分页 p95 < 300ms', () => {
    const samples: number[] = []
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now()
      photos.getPhotosPage({
        where: 'deleted_at IS NULL',
        sort: 'imported_at',
        desc: true,
        limit: 200
      })
      samples.push(performance.now() - t0)
    }
    const p95 = pct(samples, 0.95)
    console.info(`[H-11] getPhotosPage(200) p95=${p95.toFixed(2)}ms`)
    expect(p95).toBeLessThan(300)
  }, 60_000)
})
