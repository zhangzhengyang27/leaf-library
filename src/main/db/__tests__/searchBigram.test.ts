import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'
import { toBigrams, toBigramsOfFields } from '../searchBigram'

describe('D-03 2 字检索 bigram', () => {
  let db: Database.Database
  let photos: PhotoRepository

  beforeEach(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('bigram 归一化：全半角/大小写/空白不跨界', () => {
    expect(toBigrams('城市夜景')).toBe('城市 市夜 夜景')
    expect(toBigrams('ＬＯＧＯ')).toBe('lo og go')
    expect(toBigramsOfFields('cat', '狗', null, null)).toBe('ca at cat gou')
    expect(toBigrams('a')).toBe('')
  })

  it('2 字中文查询走索引命中文件名/描述/OCR/文档正文', () => {
    const city = photos.addPhoto('/城市夜景.png')
    const invoice = photos.addPhoto('/invoice.pdf')
    photos.updateOcrText(invoice.id, '发票号码 12345')
    const doc = photos.addPhoto('/report.docx')
    photos.updateDocText(doc.id, '季度报告：森林覆盖率')

    expect(photos.searchPhotos('城市').map((p) => p.id)).toEqual([city.id])
    expect(photos.searchPhotos('发票').map((p) => p.id)).toEqual([invoice.id])
    expect(photos.searchPhotos('森林').map((p) => p.id)).toEqual([doc.id])
    expect(photos.searchPhotos('沙漠')).toEqual([])
  })

  it('更新 OCR 后 bigram 索引同步，不残留旧词', () => {
    const p = photos.addPhoto('/scan.png')
    photos.updateOcrText(p.id, '旧城改造')
    expect(photos.searchPhotos('旧城').map((x) => x.id)).toEqual([p.id])
    photos.updateOcrText(p.id, '新区建设')
    expect(photos.searchPhotos('旧城')).toEqual([])
    expect(photos.searchPhotos('新区').map((x) => x.id)).toEqual([p.id])
  })
})
