import { describe, expect, it } from 'vitest'
import { clampToWorkArea } from '../pinBounds'

const wa = { x: 0, y: 0, width: 1920, height: 1040 }

describe('C-12 pin window bounds', () => {
  it('正常位置原样返回', () => {
    expect(clampToWorkArea(100, 120, 400, 300, wa)).toEqual({ x: 100, y: 120 })
  })

  it('左侧/上侧越界拉回工作区', () => {
    expect(clampToWorkArea(-300, -80, 400, 300, wa)).toEqual({ x: 0, y: 0 })
  })

  it('右侧/下侧越界按窗口尺寸留边', () => {
    expect(clampToWorkArea(1900, 1000, 400, 300, wa)).toEqual({ x: 1520, y: 740 })
  })

  it('副屏负坐标工作区', () => {
    const left = { x: -1920, y: -200, width: 1920, height: 1080 }
    expect(clampToWorkArea(-500, 0, 300, 200, left)).toEqual({ x: -500, y: 0 })
    expect(clampToWorkArea(-2500, -500, 300, 200, left)).toEqual({ x: -1920, y: -200 })
  })
})
