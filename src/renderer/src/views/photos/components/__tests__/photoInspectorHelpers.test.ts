import { describe, it, expect } from 'vitest'
import { buildExifRows, hasGpsOf } from '../photoInspectorHelpers'
import type { Photo } from '../../../../types/photo'

function makePhoto(overrides: Partial<Photo> = {}): Photo {
  return {
    id: 'p1',
    filePath: '/tmp/notes.md',
    fileName: 'notes.md',
    fileSize: 1024,
    createdAt: 0,
    importedAt: 2_000,
    modifiedAt: 0,
    tags: [],
    isFavorite: false,
    dateSection: '2026-12-17',
    rating: 0,
    source: 'manual',
    thumbStatus: 1,
    kind: 'file',
    ...overrides
  }
}

describe('photoInspectorHelpers · 按素材类型裁剪 EXIF/GPS', () => {
  it('文本/Markdown 即使带 takenAt、经纬度也不展示 EXIF/GPS', () => {
    const p = makePhoto({
      kind: 'file',
      fileName: 'notes.md',
      takenAt: 1_000,
      latitude: 31.2,
      longitude: 121.4
    })
    expect(buildExifRows(p, false)).toEqual([])
    expect(hasGpsOf(p)).toBe(false)
  })

  it('普通图片缺省导入时间（takenAt=importedAt/fsCreatedAt）不算真实 EXIF', () => {
    const p = makePhoto({ kind: 'image', fileName: 'shot.png', takenAt: 2_000 })
    expect(buildExifRows(p, false)).toEqual([])
    const sameAsBirth = makePhoto({
      kind: 'image',
      fileName: 'shot.png',
      takenAt: 1_000,
      fsCreatedAt: 1_000
    })
    expect(buildExifRows(sameAsBirth, false)).toEqual([])
  })

  it('图片有真实拍摄时间/相机字段时展示对应 EXIF 行', () => {
    const p = makePhoto({
      kind: 'image',
      fileName: 'IMG_001.jpg',
      takenAt: 1_000,
      importedAt: 9_000,
      cameraModel: 'X100V'
    })
    const rows = buildExifRows(p, false)
    expect(rows.map((r) => r.label)).toEqual(expect.arrayContaining(['拍摄', '相机']))
    expect(rows.find((r) => r.label === '相机')?.value).toBe('X100V')
  })

  it('视频保留 EXIF/GPS 判定，其余类型不展示 GPS', () => {
    const video = makePhoto({
      kind: 'video',
      fileName: 'clip.mp4',
      latitude: 31.2,
      longitude: 121.4
    })
    expect(hasGpsOf(video)).toBe(true)
    expect(buildExifRows(video, false).map((r) => r.label)).toContain('GPS')
  })
})
