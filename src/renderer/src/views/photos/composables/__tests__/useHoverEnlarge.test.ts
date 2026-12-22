import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  HOVER_ENLARGE_DELAY_MS,
  cancelScheduledHoverEnlarge,
  computeHoverEnlargePosition,
  hideHoverEnlarge,
  scheduleHoverEnlarge,
  setHoverEnlargeEnabled,
  setHoveredForEnlarge,
  setZHeld,
  useHoverEnlarge
} from '../useHoverEnlarge'
import type { Photo } from '../../../../types/photo'

const anchor = { left: 100, top: 100, right: 300, bottom: 300, width: 200, height: 200 }

function makePhoto(overrides: Partial<Photo> = {}): Photo {
  return {
    id: 'p1',
    fileName: 'demo.png',
    filePath: 'F:/demo.png',
    kind: 'image',
    ...overrides
  } as Photo
}

describe('computeHoverEnlargePosition', () => {
  it('优先贴卡片右侧', () => {
    const pos = computeHoverEnlargePosition(anchor, { width: 1600, height: 900 }, 560, 600)
    expect(pos.left).toBe(312)
    expect(pos.width).toBe(560)
  })

  it('右侧空间不足时翻到左侧', () => {
    const nearRight = { left: 1200, top: 100, right: 1400, bottom: 300, width: 200, height: 200 }
    const pos = computeHoverEnlargePosition(nearRight, { width: 1600, height: 900 }, 560, 600)
    expect(pos.left).toBe(628)
    expect(pos.left + pos.width).toBeLessThan(nearRight.left)
  })

  it('左右都不足时在视口内居中并收窄', () => {
    const center = { left: 300, top: 100, right: 500, bottom: 300, width: 200, height: 200 }
    const pos = computeHoverEnlargePosition(center, { width: 700, height: 500 }, 560, 600)
    expect(pos.left).toBe(70)
    expect(pos.left + pos.width).toBeLessThanOrEqual(700 - 12)
  })

  it('垂直方向夹在视口内', () => {
    const low = { left: 100, top: 800, right: 300, bottom: 880, width: 200, height: 80 }
    const pos = computeHoverEnlargePosition(low, { width: 1600, height: 900 }, 560, 600)
    expect(pos.top).toBe(288)
  })
})

describe('useHoverEnlarge 状态机', () => {
  const { enabled, session } = useHoverEnlarge()

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      localStorage: { getItem: () => null, setItem: () => undefined }
    })
    setHoverEnlargeEnabled(true)
    hideHoverEnlarge()
  })

  afterEach(() => {
    setZHeld(false)
    hideHoverEnlarge()
    setHoverEnlargeEnabled(true)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('放大镜停留达到延迟后才显示', () => {
    scheduleHoverEnlarge(makePhoto(), anchor, 'magnifier')
    vi.advanceTimersByTime(HOVER_ENLARGE_DELAY_MS - 1)
    expect(session.value).toBeNull()
    vi.advanceTimersByTime(1)
    expect(session.value?.source).toBe('magnifier')
  })

  it('离开触发源时取消未触发的放大', () => {
    scheduleHoverEnlarge(makePhoto(), anchor, 'magnifier')
    cancelScheduledHoverEnlarge()
    vi.advanceTimersByTime(HOVER_ENLARGE_DELAY_MS + 50)
    expect(session.value).toBeNull()
  })

  it('关闭悬停放大后不显示', () => {
    setHoverEnlargeEnabled(false)
    scheduleHoverEnlarge(makePhoto(), anchor, 'magnifier')
    vi.advanceTimersByTime(HOVER_ENLARGE_DELAY_MS + 50)
    expect(session.value).toBeNull()
    expect(enabled.value).toBe(false)
  })

  it('非图片/视频不触发悬停放大', () => {
    scheduleHoverEnlarge(makePhoto({ kind: 'font' }), anchor, 'magnifier')
    vi.advanceTimersByTime(HOVER_ENLARGE_DELAY_MS + 50)
    expect(session.value).toBeNull()
  })

  it('按住 Z 悬停立即放大，松开关闭', () => {
    setHoveredForEnlarge(makePhoto(), anchor)
    setZHeld(true)
    expect(session.value?.source).toBe('z')
    setZHeld(false)
    expect(session.value).toBeNull()
  })
})
