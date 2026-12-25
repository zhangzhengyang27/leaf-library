import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DISPLAY_COLOR_PROFILE,
  DISPLAY_COLOR_PROFILE_OPTIONS,
  displayColorProfileLabel,
  displayColorProfileSwitch,
  isDisplayColorProfile,
  normalizeDisplayColorProfile
} from '../colorManagement'

describe('色彩管理选项', () => {
  it('默认未管理，非法值回退默认', () => {
    expect(DEFAULT_DISPLAY_COLOR_PROFILE).toBe('unmanaged')
    expect(normalizeDisplayColorProfile('srgb')).toBe('srgb')
    expect(normalizeDisplayColorProfile('display-p3')).toBe('display-p3')
    expect(normalizeDisplayColorProfile('p3')).toBe('unmanaged')
    expect(normalizeDisplayColorProfile(null)).toBe('unmanaged')
    expect(isDisplayColorProfile('srgb')).toBe(true)
    expect(isDisplayColorProfile('rec2020')).toBe(false)
  })

  it('映射 Chromium --force-color-profile 开关值', () => {
    expect(displayColorProfileSwitch('unmanaged')).toBeNull()
    expect(displayColorProfileSwitch('srgb')).toBe('srgb')
    expect(displayColorProfileSwitch('display-p3')).toBe('display-p3')
  })

  it('三档展示名与 Eagle 对齐', () => {
    expect(DISPLAY_COLOR_PROFILE_OPTIONS.map((o) => o.label)).toEqual([
      '未管理',
      'sRGB',
      'Display P3'
    ])
    expect(displayColorProfileLabel('display-p3')).toBe('Display P3')
  })
})
