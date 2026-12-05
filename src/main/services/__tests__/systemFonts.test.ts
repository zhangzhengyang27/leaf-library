import { describe, expect, it } from 'vitest'
import { extractFamilyNames } from '../systemFonts'

describe('extractFamilyNames', () => {
  it('单个字体取 familyName', () => {
    expect(extractFamilyNames({ familyName: 'Source Han Sans' })).toEqual(['Source Han Sans'])
  })

  it('TTC 集合取全部并去重', () => {
    expect(
      extractFamilyNames({
        fonts: [
          { familyName: 'PingFang SC' },
          { familyName: 'PingFang SC' },
          { familyName: 'PingFang TC' }
        ]
      })
    ).toEqual(['PingFang SC', 'PingFang TC'])
  })

  it('缺名/空名/非对象安全返回', () => {
    expect(extractFamilyNames(null)).toEqual([])
    expect(extractFamilyNames({ familyName: '   ' })).toEqual([])
    expect(extractFamilyNames({ fonts: [null, {}, { familyName: 42 }] })).toEqual([])
  })
})
