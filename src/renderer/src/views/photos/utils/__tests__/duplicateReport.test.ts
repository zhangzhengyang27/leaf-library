import { describe, expect, it } from 'vitest'
import type { Photo } from '@renderer/types/photo'
import {
  buildDuplicateReportCsv,
  buildDuplicateReportJson,
  buildDuplicateReportRows,
  duplicateGroupSignature,
  filterIgnoredGroups
} from '../duplicateReport'

function photo(id: string, patch: Partial<Photo> = {}): Photo {
  return {
    id,
    filePath: `C:\\lib\\${id}.jpg`,
    fileName: `${id}.jpg`,
    fileSize: 100,
    createdAt: 1,
    importedAt: 1,
    modifiedAt: 1,
    tags: [],
    isFavorite: false,
    dateSection: '2026-01',
    rating: 0,
    source: 'local',
    thumbStatus: 1,
    kind: 'image',
    ...patch
  }
}

describe('B-14 查重忽略与报告', () => {
  it('忽略键按内容哈希排序，哈希缺失退回 id；同组不同顺序签名一致', () => {
    const a = photo('a', { hash: 'aaa' })
    const b = photo('b', { hash: 'bbb' })
    const c = photo('c')
    expect(duplicateGroupSignature({ photos: [a, b], keepId: 'a' })).toBe('h:aaa|h:bbb')
    expect(duplicateGroupSignature({ photos: [b, a], keepId: 'b' })).toBe('h:aaa|h:bbb')
    expect(duplicateGroupSignature({ photos: [c], keepId: 'c' })).toBe('id:c')
  })

  it('过滤已忽略组并统计数量', () => {
    const g1 = { photos: [photo('a', { hash: '1' }), photo('b', { hash: '2' })], keepId: 'a' }
    const g2 = { photos: [photo('c', { hash: '3' }), photo('d', { hash: '4' })], keepId: 'c' }
    const ignored = new Set([duplicateGroupSignature(g1)])
    const r = filterIgnoredGroups([g1, g2], ignored)
    expect(r.visible).toEqual([g2])
    expect(r.ignoredCount).toBe(1)
  })

  it('CSV 带 BOM、保留标记与转义；JSON 保留组结构', () => {
    const group = {
      photos: [
        photo('a', { hash: 'aaa', fileName: 'a,"x".jpg' }),
        photo('b', { hash: 'bbb', width: 100, height: 80 })
      ],
      keepId: 'a'
    }
    const csv = buildDuplicateReportCsv([group])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"a,""x"".jpg"')
    expect(csv).toContain('group,keep,id')
    const rows = buildDuplicateReportRows([group])
    expect(rows[0].keep).toBe(true)
    expect(rows[1].width).toBe(100)
    const json = JSON.parse(buildDuplicateReportJson([group]))
    expect(json.groups[0].keepId).toBe('a')
    expect(json.groups[0].photos[1].height).toBe(80)
  })
})
