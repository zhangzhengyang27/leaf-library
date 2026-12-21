import { BrowserWindow, ClipboardItem, clipboard, dialog, nativeImage, shell } from 'electron'
import { safeHandle } from '../../ipc/utils'
import { clipboardWatcherService } from '../../services/ClipboardWatcherService'
import {
  CLIPBOARD_HISTORY_ENABLED_KEY,
  clipboardHistoryService
} from '../services/ClipboardHistoryService'
import { clipboardOcrService } from '../services/ClipboardOcrService'
import { frondPreferencesService } from '../services/FrondPreferencesService'
import { fileIndexService } from '../services/FileIndexService'
import { decodeQrFromImage } from '../utils/qrDecode'
import { PASTE_DELAY_MS, pasteToActiveApp } from '../utils/pasteKeystroke'
import { hideLauncher } from '../windows/LauncherWindowManager'

/** 历史条目 id 只接受短字符串，避免脏输入进入存储/文件路径解析 */
function validEntryId(id: unknown): string | null {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 ? id : null
}

/** 把历史条目写回系统剪贴板：图片写 PNG；文本带 html/rtf flavor（Paste-as） */
async function writeClipboardEntry(id: string): Promise<{ ok: boolean; error?: string }> {
  const entry = clipboardHistoryService.get(id)
  if (!entry) return { ok: false, error: '条目不存在' }
  if (entry.kind === 'image') {
    const imagePath = clipboardHistoryService.resolveImagePath(id)
    if (!imagePath) return { ok: false, error: '图片文件已丢失' }
    const image = nativeImage.createFromPath(imagePath)
    if (image.isEmpty()) return { ok: false, error: '图片无法读取' }
    const png = image.toPNG()
    await clipboard.write([
      new ClipboardItem({
        'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' })
      })
    ])
    return { ok: true }
  }
  const mimePayload: Record<string, string> = { 'text/plain': entry.text }
  if (entry.html) mimePayload['text/html'] = entry.html
  if (entry.rtf) mimePayload['text/rtf'] = entry.rtf
  await clipboard.write([new ClipboardItem(mimePayload)])
  return { ok: true }
}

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
  safeHandle('frond:clipboard:copy', async (_e, id: unknown) => {
    const entryId = validEntryId(id)
    if (!entryId) return false
    const res = await writeClipboardEntry(entryId)
    if (res.ok) clipboardWatcherService.markInternalWrite()
    return res.ok
  })
  safeHandle('frond:clipboard:pasteBack', async (_e, id: unknown) => {
    const entryId = validEntryId(id)
    if (!entryId) return { ok: false, error: '无效条目' }
    const written = await writeClipboardEntry(entryId)
    if (!written.ok) return { ok: false, error: written.error ?? '写入剪贴板失败' }
    clipboardWatcherService.markInternalWrite()
    hideLauncher()
    await new Promise((resolve) => setTimeout(resolve, PASTE_DELAY_MS))
    try {
      await pasteToActiveApp()
      return { ok: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ok: false, error: `${message}（内容已复制到剪贴板，可手动粘贴）` }
    }
  })
  safeHandle('frond:clipboard:decodeQr', async (_e, id: unknown) => {
    const entryId = validEntryId(id)
    if (!entryId) return { ok: false, error: '无效条目' }
    const entry = clipboardHistoryService.get(entryId)
    if (!entry || entry.kind !== 'image') return { ok: false, error: '条目不是图片' }
    const imagePath = clipboardHistoryService.resolveImagePath(entryId)
    if (!imagePath) return { ok: false, error: '图片文件已丢失' }
    try {
      const image = nativeImage.createFromPath(imagePath)
      const text = decodeQrFromImage(image)
      if (!text) return { ok: false, error: '未识别到二维码' }
      await clipboard.writeText(text)
      clipboardWatcherService.markInternalWrite()
      return { ok: true, text }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
  safeHandle('frond:clipboard:ocr', async (_e, id: unknown) => {
    const entryId = validEntryId(id)
    if (!entryId) return null
    const entry = clipboardHistoryService.get(entryId)
    if (!entry || entry.kind !== 'image') return null
    return clipboardOcrService.enqueue(entryId)
  })
  safeHandle('frond:clipboard:thumbnail', (_e, id: unknown) => {
    const entryId = validEntryId(id)
    if (!entryId) return { ok: false, error: '无效条目' }
    const imagePath = clipboardHistoryService.resolveImagePath(entryId)
    if (!imagePath) return { ok: false, error: '图片文件已丢失' }
    try {
      const image = nativeImage.createFromPath(imagePath)
      if (image.isEmpty()) return { ok: false, error: '图片无法读取' }
      const { width, height } = image.getSize()
      const maxDim = 96
      const small =
        Math.max(width, height) > maxDim
          ? width >= height
            ? image.resize({
                width: maxDim,
                height: Math.max(1, Math.round((height * maxDim) / width)),
                quality: 'good'
              })
            : image.resize({
                width: Math.max(1, Math.round((width * maxDim) / height)),
                height: maxDim,
                quality: 'good'
              })
          : image
      return { ok: true, dataUrl: small.toDataURL() }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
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
