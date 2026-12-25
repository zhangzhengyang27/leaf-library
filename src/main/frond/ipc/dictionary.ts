import { safeHandle } from '../../ipc/utils'
import { openInDictionary, queryDictionary } from '../services/DictionaryService'
import { frondPreferencesService } from '../services/FrondPreferencesService'

const SEARCH_HISTORY_KEY = 'frond.searchHistory'
const MAX_HISTORY = 20

function readHistory(): string[] {
  const raw = frondPreferencesService.get(SEARCH_HISTORY_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .slice(0, MAX_HISTORY)
  } catch {
    return []
  }
}

function writeHistory(list: string[]): void {
  frondPreferencesService.set(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)))
}

export function registerFrondDictionaryAndHistoryIpcHandlers(): void {
  safeHandle('frond:dictionary:query', (_e, word: unknown) =>
    queryDictionary(typeof word === 'string' ? word : '')
  )
  safeHandle('frond:dictionary:open', async (_e, word: unknown) => {
    if (typeof word !== 'string') return false
    return openInDictionary(word)
  })

  safeHandle('frond:searchHistory:get', () => readHistory())
  safeHandle('frond:searchHistory:add', (_e, query: unknown) => {
    const q = typeof query === 'string' ? query.trim().slice(0, 120) : ''
    const list = readHistory()
    if (!q) return list
    const next = [q, ...list.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(
      0,
      MAX_HISTORY
    )
    writeHistory(next)
    return next
  })
  safeHandle('frond:searchHistory:clear', () => {
    writeHistory([])
    return true
  })
}
