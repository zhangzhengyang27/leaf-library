import { ref } from 'vue'
import { isToolId, type ToolId } from './toolCatalog'

export const TOOL_FAVORITES_KEY = 'leaf.tools.favorites.v1'
export const TOOL_RECENTS_KEY = 'leaf.tools.recents.v1'
export const MAX_RECENT_TOOLS = 5

/** 过滤非法/重复工具 id，保证本地存储被手工改坏时页面仍可正常渲染 */
export function sanitizeToolIds(input: unknown): ToolId[] {
  const source = Array.isArray(input) ? input : []
  const seen = new Set<ToolId>()
  const result: ToolId[] = []
  for (const value of source) {
    if (isToolId(value) && !seen.has(value)) {
      seen.add(value)
      result.push(value)
    }
  }
  return result
}

export function parseStoredToolIds(raw: string | null): ToolId[] {
  if (!raw) return []
  try {
    return sanitizeToolIds(JSON.parse(raw))
  } catch {
    return []
  }
}

export function toggleToolFavorite(ids: ToolId[], id: ToolId): ToolId[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

export function addRecentTool(
  ids: ToolId[],
  id: ToolId,
  limit: number = MAX_RECENT_TOOLS
): ToolId[] {
  return [id, ...ids.filter((item) => item !== id)].slice(0, Math.max(1, limit))
}

const favoriteIds = ref<ToolId[]>([])
const recentIds = ref<ToolId[]>([])
let loaded = false

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, ids: ToolId[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    /* 隐私模式/配额不足时仅保留内存态 */
  }
}

function ensureLoaded(): void {
  if (loaded) return
  loaded = true
  favoriteIds.value = parseStoredToolIds(readStorage(TOOL_FAVORITES_KEY))
  recentIds.value = parseStoredToolIds(readStorage(TOOL_RECENTS_KEY))
}

export function useToolPreferences(): {
  favoriteIds: typeof favoriteIds
  recentIds: typeof recentIds
  toggleFavorite: (id: ToolId) => void
  markRecent: (id: ToolId) => void
} {
  ensureLoaded()

  function toggleFavorite(id: ToolId): void {
    favoriteIds.value = toggleToolFavorite(favoriteIds.value, id)
    writeStorage(TOOL_FAVORITES_KEY, favoriteIds.value)
  }

  function markRecent(id: ToolId): void {
    recentIds.value = addRecentTool(recentIds.value, id)
    writeStorage(TOOL_RECENTS_KEY, recentIds.value)
  }

  return { favoriteIds, recentIds, toggleFavorite, markRecent }
}

/** 单测专用：清空模块单例，避免用例间互相影响 */
export function resetToolPreferencesForTests(): void {
  loaded = false
  favoriteIds.value = []
  recentIds.value = []
}
