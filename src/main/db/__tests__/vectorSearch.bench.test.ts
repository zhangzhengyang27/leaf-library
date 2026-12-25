/**
 * H-04/D-06 规模基线：5 万条 512 维 Float16 向量的全库余弦检索。
 *
 * 只做压测，不参与默认 `pnpm test`（`VECTOR_BENCH=1` 才跑）。
 * 目标：p95 < 300ms；若超标，说明需要 ANN/分片，而不是继续堆缓存。
 */
import { afterAll, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { l2Normalize, vectorToFloat16Blob } from '@shared/vectors'
import { CLIP_MODEL_ID, ClipEmbeddingService } from '../../services/ClipEmbeddingService'
import { PhotoVectorRepository } from '../repos/PhotoVectorRepository'
import { closeTestDb, createTestDb } from './testDb'

const RUN = process.env.VECTOR_BENCH === '1'
const N = Number(process.env.VECTOR_BENCH_N ?? 50_000)

function unit(seed: number): Float32Array {
  const v = new Float32Array(512)
  let x = seed || 1
  for (let i = 0; i < v.length; i++) {
    x = (x * 1664525 + 1013904223) >>> 0
    v[i] = x / 0xffffffff - 0.5
  }
  return l2Normalize(v)!
}

describe.skipIf(!RUN)('H-04 · 5 万向量检索基线', () => {
  let db: Database.Database | null = null
  afterAll(() => {
    if (db) closeTestDb(db)
  })

  it(`p95 < 300ms (N=${N})`, () => {
    db = createTestDb()
    const repo = new PhotoVectorRepository(db)
    const insert = db.prepare(
      `INSERT INTO photo_vectors (photo_id, model, dim, vec, encoding, created_at)
       VALUES (?, ?, 512, ?, 'f16', ?)`
    )
    const seed = db.transaction(() => {
      for (let i = 0; i < N; i++) {
        insert.run(`bench-${i}`, CLIP_MODEL_ID, vectorToFloat16Blob(unit(i + 1)), Date.now())
      }
    })
    seed()

    const svc = new ClipEmbeddingService()
    svc.setRepoForTests(repo)
    const q = unit(999)
    // 预热一次（JIT/缓存），再采样 7 次
    svc.searchByVector(q, 24)
    const times: number[] = []
    for (let i = 0; i < 7; i++) {
      const t = performance.now()
      const r = svc.searchByVector(q, 24)
      times.push(performance.now() - t)
      expect(r.length).toBeLessThanOrEqual(24)
    }
    times.sort((a, b) => a - b)
    const p95 = times[Math.ceil(times.length * 0.95) - 1]
    const line = `[H-04] N=${N} times=${times.map((t) => t.toFixed(1)).join(',')} p95=${p95.toFixed(1)}ms`
    console.log(line)
    expect(p95).toBeLessThan(300)
  }, 120_000)
})
