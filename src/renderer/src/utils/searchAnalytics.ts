/**
 * D-18：本地搜索质量记录（只存本机，默认开，可在设置里关闭）。
 *
 * 只记查询词、结果数、是否点开、是否在零结果后改写；不记素材内容/路径/IP。
 * 上限 500 条，超出丢最旧。
 */
export interface SearchAnalyticsEvent {
  at: number
  query: string
  resultCount: number
  clicked: boolean
  /** 上一次零结果查询词；用于看“零结果后有没有改写” */
  rewrittenFrom?: string
}

const KEY = 'leaf.search.analytics.events'
const ENABLED_KEY = 'leaf.search.analytics'
const MAX_EVENTS = 500
const SAME_QUERY_WINDOW_MS = 30_000

function getStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function isSearchAnalyticsEnabled(): boolean {
  const storage = getStorage()
  if (!storage) return false
  try {
    return storage.getItem(ENABLED_KEY) !== '0'
  } catch {
    return false
  }
}

export function setSearchAnalyticsEnabled(enabled: boolean): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(ENABLED_KEY, enabled ? '1' : '0')
  } catch {
    /* 配额满时保持默认，不打断设置页 */
  }
}

function readEvents(): SearchAnalyticsEvent[] {
  const storage = getStorage()
  if (!storage) return []
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is SearchAnalyticsEvent => {
      if (!x || typeof x !== 'object') return false
      const e = x as Record<string, unknown>
      return typeof e.at === 'number' && typeof e.query === 'string'
    })
  } catch {
    return []
  }
}

function writeEvents(events: SearchAnalyticsEvent[]): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(KEY, JSON.stringify(events.slice(0, MAX_EVENTS)))
  } catch {
    /* 记录失败不影响搜索 */
  }
}

/** 搜索完成后记录；同一查询 30s 内的筛选重载不重复记 */
export function recordSearch(query: string, resultCount: number): void {
  const q = query.trim()
  if (!q || !isSearchAnalyticsEnabled()) return
  const events = readEvents()
  const last = events[0]
  if (last && last.query === q && Date.now() - last.at < SAME_QUERY_WINDOW_MS) return
  events.unshift({
    at: Date.now(),
    query: q,
    resultCount: Math.max(0, resultCount),
    clicked: false,
    rewrittenFrom: last && last.resultCount === 0 && last.query !== q ? last.query : undefined
  })
  writeEvents(events)
}

/** 从搜索结果打开预览时回填点击；找不到对应查询则忽略 */
export function recordSearchClick(query: string, photoId: string): void {
  const q = query.trim()
  if (!q || !photoId || !isSearchAnalyticsEnabled()) return
  const events = readEvents()
  const target = events.find((e) => e.query === q)
  if (!target) return
  target.clicked = true
  writeEvents(events)
}

export function getSearchAnalyticsSummary(): {
  total: number
  zero: number
  clicked: number
  rewrites: number
  /** 零结果后改写且新查询有结果的数量 */
  recovered: number
  /** 零结果后改写的新查询命中率（0–1；无改写为 0） */
  recoveryRate: number
} {
  const events = readEvents()
  const rewrites = events.filter((e) => e.rewrittenFrom !== undefined)
  const recovered = rewrites.filter((e) => e.resultCount > 0).length
  return {
    total: events.length,
    zero: events.filter((e) => e.resultCount === 0).length,
    clicked: events.filter((e) => e.clicked).length,
    rewrites: rewrites.length,
    recovered,
    recoveryRate: rewrites.length > 0 ? recovered / rewrites.length : 0
  }
}

export function clearSearchAnalytics(): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
