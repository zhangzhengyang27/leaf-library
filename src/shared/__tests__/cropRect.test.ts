import { describe, it, expect } from 'vitest'
import { normalizeCropRect } from '../cropRect'

describe('F-12 裁切框归一化', () => {
  it('正常框原样保留', () => {
    expect(normalizeCropRect({ x: 0.1, y: 0.2, w: 0.5, h: 0.4 })).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.5,
      h: 0.4
    })
  })

  it('越界坐标钳到 0–1，宽高不超过右下边界', () => {
    const r = normalizeCropRect({ x: 0.8, y: 0.9, w: 0.5, h: 0.5 })
    expect(r.x).toBe(0.8)
    expect(r.y).toBe(0.9)
    expect(r.w).toBeCloseTo(0.2)
    expect(r.h).toBeCloseTo(0.1)
  })

  it('负数/NaN 归零；太小的框拒绝', () => {
    expect(() => normalizeCropRect({ x: -1, y: -1, w: 0.005, h: 0.5 })).toThrow('裁切区域太小')
    expect(() => normalizeCropRect({ x: 0, y: 0, w: Number.NaN, h: 0.5 })).toThrow('裁切区域太小')
  })

  it('缺字段拒绝，不生成 0 面积', () => {
    expect(() => normalizeCropRect({})).toThrow('裁切区域太小')
  })
})
