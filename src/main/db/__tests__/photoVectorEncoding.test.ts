import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoVectorRepository } from '../repos/PhotoVectorRepository'
import { l2Normalize, parseStoredVector, vectorToBlob, vectorToFloat16Blob } from '@shared/vectors'

describe('H-05 photo_vectors 编码列', () => {
  let db: Database.Database
  let repo: PhotoVectorRepository

  beforeEach(() => {
    db = createTestDb()
    repo = new PhotoVectorRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('新写入落 f16（1KB/512 维），旧 f32 行仍可读', () => {
    const v = l2Normalize(Float32Array.from({ length: 512 }, (_, i) => Math.sin(i * 0.13) + 0.2))!
    repo.upsert('new', 'm', v.length, vectorToFloat16Blob(v), 'f16')
    const newRow = repo.get('new')!
    expect(newRow.encoding).toBe('f16')
    expect(newRow.vec.byteLength).toBe(1024)
    expect(parseStoredVector(newRow.vec, newRow.dim, newRow.encoding)).not.toBeNull()

    repo.upsert('old', 'm', v.length, vectorToBlob(v))
    const oldRow = repo.get('old')!
    expect(oldRow.encoding).toBe('f32')
    expect(oldRow.vec.byteLength).toBe(2048)
    expect(parseStoredVector(oldRow.vec, oldRow.dim, oldRow.encoding)).not.toBeNull()
  })

  it('同一 photo 覆盖写会同步更新编码，避免 f32/f16 混淆', () => {
    const v = l2Normalize(new Float32Array([1, 1, 0]))!
    repo.upsert('p', 'm', 3, vectorToBlob(v), 'f32')
    repo.upsert('p', 'm', 3, vectorToFloat16Blob(v), 'f16')
    expect(repo.get('p')!.encoding).toBe('f16')
    expect(repo.get('p')!.vec.byteLength).toBe(6)
  })

  it('写代数随 upsert/delete/clear 变化，检索缓存据此失效', () => {
    const v = l2Normalize(new Float32Array([1, 0, 0]))!
    const before = repo.revision
    repo.upsert('p', 'm', 3, vectorToFloat16Blob(v), 'f16')
    expect(repo.revision).toBeGreaterThan(before)
    const afterInsert = repo.revision
    repo.delete('p')
    expect(repo.revision).toBeGreaterThan(afterInsert)
    const afterDelete = repo.revision
    repo.clearAll()
    expect(repo.revision).toBeGreaterThan(afterDelete)
  })
})
