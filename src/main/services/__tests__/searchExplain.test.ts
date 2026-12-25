// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { explainSearchHits } from '../searchExplain'
import type { Photo } from '../../db/repos/PhotoRepository'

const base: Photo = {
  id: 'p1',
  filePath: '/lib/red-poster.png',
  fileName: 'red-poster.png',
  fileSize: 1,
  createdAt: 1,
  importedAt: 1,
  modifiedAt: 1,
  tags: ['海报', '红色'],
  isFavorite: false,
  dateSection: '2026-01-01',
  kind: 'image',
  rating: 0,
  source: 'manual',
  thumbStatus: 1,
  description: '春季促销主视觉'
}

describe('D-07 explainSearchHits', () => {
  it('命中文件名/标签/备注，各带片段', () => {
    const hits = explainSearchHits(base, 'red 红色 促销')
    expect(hits.map((h) => h.field)).toEqual(['name', 'tag', 'note'])
    expect(hits[0].snippet).toContain('red')
    expect(hits[1].snippet).toContain('红色')
    expect(hits[2].snippet).toContain('促销')
  })

  it('字段限定只解释该字段', () => {
    const hits = explainSearchHits(base, 'tag:红色')
    expect(hits).toHaveLength(1)
    expect(hits[0].field).toBe('tag')
  })

  it('无命中/空查询返回空数组', () => {
    expect(explainSearchHits(base, '')).toEqual([])
    expect(explainSearchHits(base, '不存在的词')).toEqual([])
  })
})
