import { BrowserWindow, dialog, shell } from 'electron'
import { safeHandle } from '../../ipc/utils'
import { clipboardWatcherService } from '../../services/ClipboardWatcherService'
import {
  CLIPBOARD_HISTORY_ENABLED_KEY,
  clipboardHistoryService
} from '../services/ClipboardHistoryService'
import { frondPreferencesService } from '../services/FrondPreferencesService'
import { fileIndexService } from '../services/FileIndexService'

export function registerFrondWorkspaceIpcHandlers(): void {
  // ── 剪贴板历史 ──
  safeHandle('frond:clipboard:list', (_e, query: unknown, limit: unknown) => {
    const q = typeof query === 'string' ? query.slice(0, 200) : ''
    const n = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : 50
    return clipboardHistoryService.list(q, n)
  })
  safeHandle('frond:clipboard:add', (_e, text: unknown) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 100_000) return null
    return clipboardHistoryService.addText(text)
  })
  safeHandle('frond:clipboard:remove', (_e, id: unknown) =>
    typeof id === 'string' ? clipboardHistoryService.remove(id) : false
  )
  safeHandle('frond:clipboard:togglePin', (_e, id: unknown) =>
    typeof id === 'string' ? clipboardHistoryService.togglePin(id) : null
  )
  safeHandle('frond:clipboard:clear', (_e, keepPinned: unknown) =>
    clipboardHistoryService.clear(keepPinned !== false)
  )
  safeHandle('frond:clipboard:stats', () => clipboardHistoryService.stats())
  safeHandle(
    'frond:clipboard:getCaptureEnabled',
    () => frondPreferencesService.get(CLIPBOARD_HISTORY_ENABLED_KEY) !== '0'
  )
  safeHandle('frond:clipboard:setCaptureEnabled', (_e, enabled: unknown) => {
    const on = enabled === true
    frondPreferencesService.set(CLIPBOARD_HISTORY_ENABLED_KEY, on ? '1' : '0')
    clipboardWatcherService.refresh()
    return on
  })

  // ── 文件索引 ──
  safeHandle('frond:files:status', () => fileIndexService.status())
  safeHandle('frond:files:pickRoots', async (): Promise<string[]> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const opts = {
      title: '选择要建立索引的目录',
      properties: ['openDirectory' as const, 'multiSelections' as const]
    }
    const { canceled, filePaths } = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts)
    return canceled ? [] : filePaths
  })
  safeHandle('frond:files:indexRoots', (_e, raw: unknown) => {
    if (!Array.isArray(raw)) throw new Error('无效的索引目录')
    const roots = raw.filter((r): r is string => typeof r === 'string').slice(0, 10)
    return fileIndexService.indexRoots(roots)
  })
  safeHandle('frond:files:search', (_e, query: unknown, limit: unknown) => {
    const q = typeof query === 'string' ? query.slice(0, 200) : ''
    const n = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : 20
    return fileIndexService.search(q, n)
  })
  safeHandle('frond:files:clear', () => {
    fileIndexService.clear()
    return fileIndexService.status()
  })
  safeHandle('frond:files:reveal', (_e, target: unknown) => {
    if (typeof target !== 'string' || !fileIndexService.hasPath(target)) return false
    shell.showItemInFolder(target)
    return true
  })
  safeHandle('frond:files:open', async (_e, target: unknown) => {
    if (typeof target !== 'string' || !fileIndexService.hasPath(target)) return false
    const error = await shell.openPath(target)
    return error === ''
  })
}
