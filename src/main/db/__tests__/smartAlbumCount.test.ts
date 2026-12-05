import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'

describe('B-08 智能夹 COUNT 与写代数', () => {
  let db: Database.Database
  let photos: PhotoRepository

  beforeEach(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('COUNT 不取行，规则命中数与 queryByRules 一致', () => {
    const a = photos.addPhoto('/a.png')
    photos.addPhoto('/b.png')
    photos.toggleFavorite(a.id)
    expect(photos.countByRules({ favorite: true })).toBe(1)
    expect(photos.countByRules({ favorite: true })).toBe(
      photos.queryByRules({ favorite: true }).length
    )
  })

  it('任何写入都会推进 dataVersion，供缓存失效', () => {
    const before = photos.dataVersion()
    const p = photos.addPhoto('/c.png')
    const afterAdd = photos.dataVersion()
    expect(afterAdd).toBeGreaterThan(before)
    photos.setRating(p.id, 5)
    expect(photos.dataVersion()).toBeGreaterThan(afterAdd)
  })
})
