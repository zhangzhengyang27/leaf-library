import { describe, expect, it } from 'vitest'
import { buildTouchIdStatus, isTouchIdPlatform } from '../touchId'

describe('touchId 共享逻辑', () => {
  it('仅 darwin 支持，非 macOS 强制 available/enabled 为 false', () => {
    expect(isTouchIdPlatform('darwin')).toBe(true)
    expect(isTouchIdPlatform('win32')).toBe(false)
    expect(isTouchIdPlatform('linux')).toBe(false)
    expect(buildTouchIdStatus({ platform: 'darwin', canPrompt: true, enabled: true })).toEqual({
      platform: 'darwin',
      supported: true,
      available: true,
      enabled: true
    })
    expect(buildTouchIdStatus({ platform: 'win32', canPrompt: true, enabled: true })).toEqual({
      platform: 'win32',
      supported: false,
      available: false,
      enabled: false
    })
    expect(buildTouchIdStatus({ platform: 'darwin', canPrompt: false, enabled: true })).toEqual({
      platform: 'darwin',
      supported: true,
      available: false,
      enabled: true
    })
  })
})
