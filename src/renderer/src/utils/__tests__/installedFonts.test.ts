import { describe, expect, it } from 'vitest'
import { isFamilyInstalled } from '../installedFonts'

describe('isFamilyInstalled', () => {
  it('忽略大小写与首尾空格', () => {
    expect(isFamilyInstalled(new Set(['source han sans sc']), ' Source Han Sans SC ')).toBe(true)
    expect(isFamilyInstalled(new Set(['arial']), 'Arial')).toBe(true)
  })

  it('不同字体族返回 false', () => {
    expect(isFamilyInstalled(new Set(['arial']), 'Helvetica')).toBe(false)
  })
})
