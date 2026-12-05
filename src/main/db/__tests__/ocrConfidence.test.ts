/**
 * D-12：OCR 置信度落库/映射。迁移 034 + updateOcrText 可选置信度。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'

describe('PhotoRepository · OCR confidence（D-12）', () => {
  let db: Database.Database
  let photos: PhotoRepository

  beforeEach(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('置信度四舍五入并夹到 0–100，读取时映射回 Photo', () => {
    const p = photos.addPhoto('/scan.png')
    photos.updateOcrText(p.id, '发票 123', 72.6)
    expect(photos.getPhotoById(p.id)?.ocrConfidence).toBe(73)
    photos.updateOcrText(p.id, '发票 123', 120)
    expect(photos.getPhotoById(p.id)?.ocrConfidence).toBe(100)
    photos.updateOcrText(p.id, '发票 123', -3)
    expect(photos.getPhotoById(p.id)?.ocrConfidence).toBe(0)
  })

  it('清空文本时同时清空置信度；无文字不保留旧置信度', () => {
    const p = photos.addPhoto('/scan2.png')
    photos.updateOcrText(p.id, '有字', 88)
    photos.updateOcrText(p.id, '')
    expect(photos.getPhotoById(p.id)?.ocrText).toBeUndefined()
    expect(photos.getPhotoById(p.id)?.ocrConfidence).toBeUndefined()
    photos.updateOcrText(p.id, null)
    expect(photos.getPhotoById(p.id)?.ocrConfidence).toBeUndefined()
  })
})
