import { describe, expect, it } from 'vitest'
import { locatePoint, summarizeDisplays } from '../displayLayout'

describe('C-11 多显示器布局', () => {
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 2, bounds: { x: -2560, y: -200, width: 2560, height: 1440 }, scaleFactor: 2, rotation: 0 }
  ]

  it('识别负坐标、混合缩放与联合边界', () => {
    const s = summarizeDisplays(displays)
    expect(s.count).toBe(2)
    expect(s.hasNegativeOrigin).toBe(true)
    expect(s.mixedScale).toBe(true)
    expect(s.scales).toEqual([1, 2])
    expect(s.union).toEqual({ x: -2560, y: -200, width: 4480, height: 1440 })
  })

  it('联合坐标落到正确的屏，并给出本地坐标与 DPI', () => {
    expect(locatePoint({ x: 100, y: 100 }, displays)).toEqual({
      id: 1,
      localX: 100,
      localY: 100,
      scaleFactor: 1
    })
    expect(locatePoint({ x: -2500, y: 0 }, displays)).toEqual({
      id: 2,
      localX: 60,
      localY: 200,
      scaleFactor: 2
    })
    expect(locatePoint({ x: 9999, y: 9999 }, displays)).toBeNull()
  })

  it('空显示器列表不抛', () => {
    const s = summarizeDisplays([])
    expect(s.count).toBe(0)
    expect(s.union.width).toBe(0)
  })
})
