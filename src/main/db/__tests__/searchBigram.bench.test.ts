/**
 * D-03 性能基准（默认跳过，CI 不跑）：
 *   $env:SEARCH_BENCH='1'; pnpm exec vitest run src/main/db/__tests__/searchBigram.bench.test.ts
 * 5 万条素材，2 字查询走 bigram FTS；验收 p95 < 200ms。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'

const suite = process.env.SEARCH_BENCH === '1' ? describe : describe.skip

suite('D-03 5 万库 2 字查询基准', () => {
  let db: Database.Database
  let photos: PhotoRepository
  const N = 50_000

  beforeAll(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
    const insert = db.transaction(() => {
      for (let i = 0; i < N; i += 1) {
        photos.addPhoto(`/城市夜景-${String(i).padStart(5, '0')}.png`)
      }
    })
    insert()
  }, 120_000)

  afterAll(() => closeTestDb(db))

  it('p95 < 200ms', () => {
    const stmt = db.prepare(
      `SELECT COUNT(*) AS n FROM photo_photos
       WHERE deleted_at IS NULL
         AND rowid IN (SELECT rowid FROM photo_bigram_fts WHERE photo_bigram_fts MATCH ?)`
    )
    const samples: number[] = []
    for (let i = 0; i < 30; i += 1) {
      const t0 = performance.now()
      const row = stmt.get('"城市"') as { n: number }
      samples.push(performance.now() - t0)
      expect(row.n).toBe(N)
    }
    samples.sort((a, b) => a - b)
    const p95 = samples[Math.floor(samples.length * 0.95)] ?? 0
    console.info(`[D-03] 5万库 2 字查询 p95=${p95.toFixed(2)}ms`)
    expect(p95).toBeLessThan(200)
  }, 60_000)
})
