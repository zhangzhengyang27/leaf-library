import { describe, expect, it } from 'vitest'
import { OVERSIZE_PIXEL_LIMIT, shouldDownsamplePreview } from '../previewMemory'

describe('previewMemory', () => {
  it('60MP 以内不降采样', () => {
    expect(shouldDownsamplePreview(6000, 4000)).toBe(false)
    expect(shouldDownsamplePreview(0, 0)).toBe(false)
    expect(shouldDownsamplePreview(undefined, 4000)).toBe(false)
  })

  it('超过 60MP 走降采样', () => {
    expect(shouldDownsamplePreview(12000, 6000)).toBe(true)
    expect(12000 * 6000).toBeGreaterThan(OVERSIZE_PIXEL_LIMIT)
  })

  it('刚好等于阈值不降采样', () => {
    expect(shouldDownsamplePreview(10000, 6000)).toBe(false)
  })
})
