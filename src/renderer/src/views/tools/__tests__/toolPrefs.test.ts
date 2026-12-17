import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_RECENT_TOOLS,
  TOOL_FAVORITES_KEY,
  TOOL_RECENTS_KEY,
  addRecentTool,
  parseStoredToolIds,
  resetToolPreferencesForTests,
  sanitizeToolIds,
  toggleToolFavorite,
  useToolPreferences
} from '../toolPrefs'
import type { ToolId } from '../toolCatalog'

function installMemoryStorage(): Map<string, string> {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear()
  })
  return store
}

describe('工具收藏与最近使用存储', () => {
  beforeEach(() => {
    resetToolPreferencesForTests()
    vi.unstubAllGlobals()
  })

  it('sanitizeToolIds 过滤非法值与重复项', () => {
    expect(sanitizeToolIds(['health', 'health', 'unknown', 42, 'ai'])).toEqual(['health', 'ai'])
    expect(sanitizeToolIds(null)).toEqual([])
    expect(sanitizeToolIds('health')).toEqual([])
  })

  it('parseStoredToolIds 对损坏 JSON 返回空数组', () => {
    expect(parseStoredToolIds('{bad json')).toEqual([])
    expect(parseStoredToolIds(null)).toEqual([])
    expect(parseStoredToolIds(JSON.stringify(['scripts', 'nope']))).toEqual(['scripts'])
  })

  it('toggleToolFavorite 切换收藏且不改原数组', () => {
    const original: ToolId[] = ['health']
    expect(toggleToolFavorite(original, 'ai')).toEqual(['health', 'ai'])
    expect(toggleToolFavorite(original, 'health')).toEqual([])
    expect(original).toEqual(['health'])
  })

  it('addRecentTool 去重、置顶并限制数量', () => {
    const list = ['ai', 'health', 'duplicates', 'stats', 'backup'] as ToolId[]
    const next = addRecentTool(list, 'health')
    expect(next).toHaveLength(MAX_RECENT_TOOLS)
    expect(next[0]).toBe('health')
    expect(new Set(next).size).toBe(next.length)
    expect(addRecentTool(['ai'], 'stats', 1)).toEqual(['stats'])
  })

  it('useToolPreferences 会从本地存储恢复并持久化', () => {
    const store = installMemoryStorage()
    store.set(TOOL_FAVORITES_KEY, JSON.stringify(['health', 'bad-id']))
    store.set(TOOL_RECENTS_KEY, JSON.stringify(['ai', 'ai']))

    const prefs = useToolPreferences()
    expect(prefs.favoriteIds.value).toEqual(['health'])
    expect(prefs.recentIds.value).toEqual(['ai'])

    prefs.toggleFavorite('health')
    prefs.toggleFavorite('backup')
    prefs.markRecent('scripts')
    expect(prefs.favoriteIds.value).toEqual(['backup'])
    expect(prefs.recentIds.value[0]).toBe('scripts')
    expect(JSON.parse(store.get(TOOL_FAVORITES_KEY) ?? '[]')).toEqual(['backup'])
    expect(JSON.parse(store.get(TOOL_RECENTS_KEY) ?? '[]')[0]).toBe('scripts')
  })

  it('本地存储不可用时仍可在内存中工作', () => {
    const prefs = useToolPreferences()
    expect(prefs.favoriteIds.value).toEqual([])
    prefs.toggleFavorite('ai')
    expect(prefs.favoriteIds.value).toEqual(['ai'])
  })
})
