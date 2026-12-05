import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearSearchAnalytics,
  getSearchAnalyticsSummary,
  isSearchAnalyticsEnabled,
  recordSearch,
  recordSearchClick,
  setSearchAnalyticsEnabled
} from '../searchAnalytics'

const storage = new Map<string, string>()

beforeEach(() => {
  storage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-05T10:00:00Z'))
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k)
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('searchAnalytics', () => {
  it('默认开启，关闭后不再记录', () => {
    expect(isSearchAnalyticsEnabled()).toBe(true)
    setSearchAnalyticsEnabled(false)
    recordSearch('logo', 1)
    expect(getSearchAnalyticsSummary().total).toBe(0)
  })

  it('记录查询与零结果，同词 30s 内去重', () => {
    recordSearch('logo', 3)
    recordSearch('logo', 5)
    recordSearch('海报', 0)
    const summary = getSearchAnalyticsSummary()
    expect(summary.total).toBe(2)
    expect(summary.zero).toBe(1)
  })

  it('零结果后的新查询标记改写来源，并统计二次命中率', () => {
    recordSearch('logoo', 0)
    vi.advanceTimersByTime(31_000)
    recordSearch('logo', 2)
    const summary = getSearchAnalyticsSummary()
    expect(summary.rewrites).toBe(1)
    expect(summary.recovered).toBe(1)
    expect(summary.recoveryRate).toBe(1)
  })

  it('零结果后仍零结果不计入二次命中', () => {
    recordSearch('logoo', 0)
    vi.advanceTimersByTime(31_000)
    recordSearch('logooo', 0)
    expect(getSearchAnalyticsSummary().recoveryRate).toBe(0)
  })

  it('从结果点开预览记为 clicked，清空后归零', () => {
    recordSearch('logo', 2)
    recordSearchClick('logo', 'p1')
    expect(getSearchAnalyticsSummary().clicked).toBe(1)
    clearSearchAnalytics()
    expect(getSearchAnalyticsSummary()).toEqual({
      total: 0,
      zero: 0,
      clicked: 0,
      rewrites: 0,
      recovered: 0,
      recoveryRate: 0
    })
  })
})
