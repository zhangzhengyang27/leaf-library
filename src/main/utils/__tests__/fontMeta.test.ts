import { describe, expect, it } from 'vitest'
import { normalizeVariationAxes } from '../fontMeta'

describe('normalizeVariationAxes', () => {
  it('保留完整轴并回退缺省名称', () => {
    expect(
      normalizeVariationAxes({
        wght: { name: 'Weight', min: 100, default: 400, max: 900 },
        wdth: { min: 75, default: 100, max: 125 }
      })
    ).toEqual([
      { tag: 'wght', name: 'Weight', min: 100, default: 400, max: 900 },
      { tag: 'wdth', name: 'wdth', min: 75, default: 100, max: 125 }
    ])
  })

  it('过滤缺数值/非对象项', () => {
    expect(
      normalizeVariationAxes({
        wght: { min: 100, max: 900 },
        wdth: null,
        slnt: { min: -10, default: 0, max: 0 }
      })
    ).toEqual([{ tag: 'slnt', name: 'slnt', min: -10, default: 0, max: 0 }])
  })

  it('限制轴数量（默认 8）', () => {
    const many = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`a${i}`, { min: 0, default: 0, max: 1 }])
    )
    expect(normalizeVariationAxes(many)).toHaveLength(8)
  })

  it('非对象输入返回空', () => {
    expect(normalizeVariationAxes(null)).toEqual([])
    expect(normalizeVariationAxes([])).toEqual([])
  })
})
