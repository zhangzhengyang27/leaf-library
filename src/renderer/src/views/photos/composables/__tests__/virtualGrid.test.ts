import { describe, expect, it } from 'vitest'
import {
  buildGridRows,
  estimateGridRowHeight,
  findVirtualWindow,
  gridColumnCount,
  gridColumnWidth
} from '../virtualGrid'

describe('virtualGrid · 列数与行模型', () => {
  it('列数与 CSS auto-fill 同口径', () => {
    expect(gridColumnCount(1000, 150, 6)).toBe(6)
    expect(gridColumnCount(156, 150, 6)).toBe(1)
    expect(gridColumnCount(0, 150)).toBe(0)
    expect(gridColumnCount(1000, 0)).toBe(0)
  })

  it('列宽扣掉列间距后均分', () => {
    expect(gridColumnWidth(1000, 4, 6)).toBe(245.5)
    expect(gridColumnWidth(1000, 0)).toBe(0)
  })

  it('每个日期分组独立起行，跨组不续排', () => {
    const rows = buildGridRows(
      [
        { dateSection: '2026-12-04', photos: ['a', 'b', 'c'] },
        { dateSection: '2026-12-03', photos: ['d', 'e'] }
      ],
      2
    )
    expect(rows.map((r) => r.photos)).toEqual([['a', 'b'], ['c'], ['d', 'e']])
    expect(rows.map((r) => r.sectionStart)).toEqual([false, false, true])
    expect(rows.map((r) => r.key)).toEqual(['2026-12-04:0:0', '2026-12-04:0:2', '2026-12-03:1:0'])
  })

  it('空分组不产生行，列数非法时返回空', () => {
    expect(buildGridRows([{ dateSection: 'x', photos: [] }], 4)).toEqual([])
    expect(buildGridRows([{ dateSection: 'x', photos: ['a'] }], 0)).toEqual([])
  })

  it('估算行高保底为正数', () => {
    expect(estimateGridRowHeight(200, 42, 6)).toBe(248)
    expect(estimateGridRowHeight(0, 0, 0)).toBe(1)
  })
})

describe('virtualGrid · 可视窗口', () => {
  const offsets = [0, 100, 200, 300, 400, 500]

  it('返回与视口相交的行，含 overscan', () => {
    expect(findVirtualWindow(offsets, 150, 100, 0)).toEqual({ start: 1, end: 3 })
    expect(findVirtualWindow(offsets, 150, 100, 50)).toEqual({ start: 1, end: 3 })
    expect(findVirtualWindow(offsets, 0, 100, 0)).toEqual({ start: 0, end: 1 })
    expect(findVirtualWindow(offsets, 450, 100, 0)).toEqual({ start: 4, end: 5 })
  })

  it('容器在视口下方时仍返回首屏，不出现负索引', () => {
    expect(findVirtualWindow(offsets, -300, 100, 0)).toEqual({ start: 0, end: 1 })
  })

  it('滚动超出底部时收口到末行', () => {
    expect(findVirtualWindow(offsets, 9999, 100, 0)).toEqual({ start: 5, end: 5 })
  })

  it('空列表返回空窗口', () => {
    expect(findVirtualWindow([0], 0, 100)).toEqual({ start: 0, end: 0 })
  })
})
