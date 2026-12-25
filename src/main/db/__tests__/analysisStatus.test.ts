// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { PhotoRepository } from '../repos/PhotoRepository'
import { createTestDb, closeTestDb } from './testDb'

describe('E-10 · 分析阶段状态', () => {
  let db: Database.Database
  let photos: PhotoRepository

  beforeEach(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('迁移 030：analysis_status 非空默认空对象', () => {
    const cols = db.prepare(`PRAGMA table_info(photo_photos)`).all() as Array<{
      name: string
      dflt_value: string | null
    }>
    const col = cols.find((c) => c.name === 'analysis_status')
    expect(col?.dflt_value).toBe("'{}'")
    const p = photos.addPhoto('/lib/a.jpg')
    expect(p.analysis).toBeUndefined()
  })

  it('写失败保留原因，成功后清除旧错误', () => {
    const p = photos.addPhoto('/lib/a.jpg')
    photos.setAnalysisStage(p.id, 'ocr', 'failed', '模型未下载')
    let got = photos.getPhotoById(p.id)!
    expect(got.analysis?.ocr).toMatchObject({ state: 'failed', error: '模型未下载' })

    photos.setAnalysisStage(p.id, 'ocr', 'done')
    got = photos.getPhotoById(p.id)!
    expect(got.analysis?.ocr?.state).toBe('done')
    expect(got.analysis?.ocr?.error).toBeUndefined()
  })

  it('失败列表扁平到阶段级，未失败/已忽略/回收站不出现', () => {
    const p = photos.addPhoto('/lib/a.jpg')
    const q = photos.addPhoto('/lib/b.docx')
    photos.setAnalysisStage(p.id, 'ocr', 'failed', 'OCR 崩了')
    photos.setAnalysisStage(p.id, 'vector', 'failed', '模型未就绪')
    photos.setAnalysisStage(q.id, 'doc', 'ignored')
    const fail = photos.addPhoto('/lib/c.jpg')
    photos.setAnalysisStage(fail.id, 'vision', 'failed', '401')
    photos.deletePhotos([fail.id])

    const rows = photos.listAnalysisFailed(20)
    expect(rows.map((r) => `${r.photoId}:${r.stage}`).sort()).toEqual(
      [`${p.id}:ocr`, `${p.id}:vector`].sort()
    )
    expect(rows.every((r) => r.error.length > 0)).toBe(true)
  })

  it('缩略图状态同步到 thumb 阶段（pending/done/failed）', () => {
    const p = photos.addPhoto('/lib/a.jpg')
    photos.setThumbStatus(p.id, 1)
    expect(photos.getPhotoById(p.id)?.analysis?.thumb?.state).toBe('done')
    photos.setThumbStatus(p.id, 2, '图片损坏')
    expect(photos.getPhotoById(p.id)?.analysis?.thumb).toMatchObject({
      state: 'failed',
      error: '图片损坏'
    })
    photos.setThumbStatus(p.id, 0)
    expect(photos.getPhotoById(p.id)?.analysis?.thumb?.state).toBe('pending')
  })
})
