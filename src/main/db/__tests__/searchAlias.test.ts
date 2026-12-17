import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'
import { nearestWord, pinyinAliases, synonymVariants, toSimplified } from '../searchAlias'

describe('D-04 搜索别名与纠错', () => {
  let db: Database.Database
  let photos: PhotoRepository

  beforeEach(() => {
    db = createTestDb()
    photos = new PhotoRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('拼音全拼/首字母、繁简与同义词归一化', () => {
    expect(pinyinAliases('城市夜景')).toEqual(['chengshiyejing', 'csyj'])
    expect(toSimplified('裏面臺北')).toBe('里面台北')
    expect(synonymVariants('海报')).toContain('poster')
    expect(nearestWord('phto', ['photo', 'poster'])).toBe('photo')
    expect(nearestWord('zzzz', ['photo'])).toBeNull()
  })

  it('文件名分隔段各自产出拼音别名（分段命中）', () => {
    const aliases = pinyinAliases('素材-000123-城市夜景')
    expect(aliases).toContain('chengshiyejing')
    expect(aliases).toContain('csyj')
    expect(aliases).toContain('sucai')
    expect(aliases).toContain('sc')
    const city = photos.addPhoto('/素材-000123-城市夜景.png')
    expect(photos.searchPhotos('chengshi').map((p) => p.id)).toEqual([city.id])
    expect(photos.searchPhotos('csyj').map((p) => p.id)).toEqual([city.id])
  })

  it('中文文件名可被拼音全拼/首字母命中', () => {
    const city = photos.addPhoto('/城市夜景.png')
    expect(photos.searchPhotos('chengshi').map((p) => p.id)).toEqual([city.id])
    expect(photos.searchPhotos('csyj').map((p) => p.id)).toEqual([city.id])
    expect(photos.searchPhotos('chengshi', { alias: false })).toEqual([])
  })

  it('繁体查询命中简体、简体查询命中繁体（常见字）', () => {
    const trad = photos.addPhoto('/海報.png')
    const simp = photos.addPhoto('/台湾地图.png')
    expect(photos.searchPhotos('海报').map((p) => p.id)).toEqual([trad.id])
    expect(photos.searchPhotos('臺灣').map((p) => p.id)).toEqual([simp.id])
  })

  it('同义词零结果兜底，拼写错误可纠正', () => {
    const poster = photos.addPhoto('/poster.png')
    const photo = photos.addPhoto('/photo.png')
    expect(photos.searchPhotos('海报').map((p) => p.id)).toEqual([poster.id])
    expect(photos.searchPhotos('phto').map((p) => p.id)).toEqual([photo.id])
  })
})
