/**
 * D-02 验收：10 条查询的 Top5 命中率。固定小库，不依赖模型/网络。
 * 只要期望素材出现在前 5 条即算命中；阈值沿用登记册的 ≥80%。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'

describe('D-02 搜索相关性 Top5 评测', () => {
  let db: Database.Database
  let photos: PhotoRepository
  let ids: Record<string, string>

  beforeEach(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
    ids = {
      cat: photos.addPhoto('/cat.png').id,
      catBeach: photos.addPhoto('/cat-beach.jpg').id,
      dog: photos.addPhoto('/dog.png').id,
      logo: photos.addPhoto('/logo.svg').id,
      logoDraft: photos.addPhoto('/logo-draft.png').id,
      sunset: photos.addPhoto('/sunset.jpg').id,
      city: photos.addPhoto('/城市夜景.jpg').id,
      invoice: photos.addPhoto('/invoice.pdf').id,
      report: photos.addPhoto('/report.docx').id,
      blueCar: photos.addPhoto('/blue-car.png').id,
      redCar: photos.addPhoto('/red-car.png').id,
      forest: photos.addPhoto('/森林.png').id
    }
    photos.setDescription(ids.sunset!, '海边日落 sunset beach')
    photos.updateOcrText(ids.invoice!, '发票号码 12345，金额 800 元')
    photos.updateDocText(ids.report!, 'quarterly report for Q4')
    photos.updatePhoto(ids.blueCar!, { tags: ['vehicle', 'blue'] })
    photos.updatePhoto(ids.redCar!, { tags: ['vehicle', 'red'] })
  })
  afterEach(() => closeTestDb(db))

  const cases: Array<[string, string]> = [
    ['cat', 'cat'],
    ['sunset', 'sunset'],
    ['dog', 'dog'],
    ['logo', 'logo'],
    ['发票', 'invoice'],
    ['城市', 'city'],
    ['quarterly', 'report'],
    ['vehicle', 'blueCar'],
    ['red', 'redCar'],
    ['森林', 'forest']
  ]

  it('10 条查询 Top5 命中率 ≥80%', () => {
    let hit = 0
    for (const [query, key] of cases) {
      const page = photos.getSearchPageRanked({ where: 'deleted_at IS NULL', query })
      if (page.items.slice(0, 5).some((p) => p.id === ids[key])) hit += 1
    }
    expect(hit).toBeGreaterThanOrEqual(8)
  })
})
