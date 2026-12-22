import { describe, expect, it } from 'vitest'
import { clearDimensionFilters, isDimensionActive } from '../filterBarDimensions'

type TabState = Parameters<typeof isDimensionActive>[0]

function tabWithFontFilter(value: TabState['fontInstalledFilter']): TabState {
  return { fontInstalledFilter: value } as unknown as TabState
}

describe('filterBarDimensions · 字体状态维度', () => {
  it('两档均视为激活，空档不激活', () => {
    expect(isDimensionActive(tabWithFontFilter('installed'), 'fontInstalled')).toBe(true)
    expect(isDimensionActive(tabWithFontFilter('notInstalled'), 'fontInstalled')).toBe(true)
    expect(isDimensionActive(tabWithFontFilter(''), 'fontInstalled')).toBe(false)
  })

  it('清除维度只重置 fontInstalledFilter', () => {
    const tab = tabWithFontFilter('installed')
    clearDimensionFilters(tab, 'fontInstalled')
    expect(tab.fontInstalledFilter).toBe('')
  })
})
