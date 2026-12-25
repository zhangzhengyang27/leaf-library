/**
 * Leaf × Frond · 系统工具 IPC（启动器内联页：浏览器标签 / 窗口切换 / 进程 / 菜单栏 / 回收站）
 */
import { safeHandle } from '../../ipc/utils'
import { asRecord, optString, reqPositiveInt } from './sanitize'
import type { BrowserTab } from '@shared/frond/systemTools'
import { activateBrowserTab, listBrowserTabs } from '../services/system/BrowserTabsService'
import { activateWindow, listWindows } from '../services/system/WindowSwitcherService'
import { killProcess, listProcesses } from '../services/system/ProcessService'
import { listMenuBar, triggerMenuBar } from '../services/system/MenuBarService'
import {
  deleteTrashItem,
  emptyTrash,
  listTrash,
  openTrash,
  restoreTrashItem
} from '../services/system/TrashService'

const BROWSERS = new Set(['chrome', 'edge', 'brave', 'chromium', 'safari'])

function sanitizeTab(raw: unknown): BrowserTab | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.slice(0, 300) : ''
  if (!id) return null
  const browser = typeof r.browser === 'string' && BROWSERS.has(r.browser) ? r.browser : 'chrome'
  const windowId = Number.isInteger(r.windowId) ? Number(r.windowId) : 0
  const tabIndex = Number.isInteger(r.tabIndex) ? Number(r.tabIndex) : 0
  const debugPort = Number.isInteger(r.debugPort) ? Number(r.debugPort) : undefined
  const targetId = typeof r.targetId === 'string' ? r.targetId.slice(0, 128) : undefined
  return {
    id,
    browser: browser as BrowserTab['browser'],
    title: typeof r.title === 'string' ? r.title.slice(0, 500) : '',
    url: typeof r.url === 'string' ? r.url.slice(0, 4096) : '',
    windowId: Math.max(0, Math.min(99_999, windowId)),
    tabIndex: Math.max(0, Math.min(99_999, tabIndex)),
    ...(debugPort !== undefined && debugPort > 0 && debugPort <= 65535 ? { debugPort } : {}),
    ...(targetId ? { targetId } : {})
  }
}

export function registerFrondSystemToolsIpcHandlers(): void {
  // 浏览器标签页
  safeHandle('frond:system:browserTabs:list', async () => listBrowserTabs())
  safeHandle('frond:system:browserTabs:activate', async (_e, rawTab: unknown) => {
    const tab = sanitizeTab(rawTab)
    if (!tab) return false
    return activateBrowserTab(tab)
  })

  // 窗口切换
  safeHandle('frond:system:windows:list', async () => listWindows())
  safeHandle('frond:system:windows:activate', async (_e, payload: unknown) => {
    const r = asRecord(payload, 'window')
    const pid = Number(r.pid)
    if (!Number.isInteger(pid) || pid <= 0) return false
    const title = optString(r.title, 'title', 500) ?? ''
    const occurrence = reqPositiveInt(r.occurrence, 'occurrence', 1, 999)
    const handle = optString(r.handle, 'handle', 64)
    return activateWindow(pid, title, occurrence, handle)
  })

  // 进程管理
  safeHandle('frond:system:processes:list', async () => listProcesses())
  safeHandle('frond:system:processes:kill', async (_e, pidRaw: unknown) => {
    const pid = Number(pidRaw)
    if (!Number.isInteger(pid)) return { success: false, error: '无效的进程号' }
    return killProcess(pid)
  })

  // 菜单栏搜索
  safeHandle('frond:system:menuBar:list', async () => listMenuBar())
  safeHandle('frond:system:menuBar:trigger', async (_e, segments: unknown, title: unknown) =>
    triggerMenuBar(segments, title)
  )

  // 回收站
  safeHandle('frond:system:trash:list', async () => listTrash())
  safeHandle('frond:system:trash:empty', async () => emptyTrash())
  safeHandle('frond:system:trash:restore', async (_e, itemPath: unknown) => {
    if (typeof itemPath !== 'string' || itemPath.length > 4096) return false
    return restoreTrashItem(itemPath)
  })
  safeHandle('frond:system:trash:delete', async (_e, itemPath: unknown) => {
    if (typeof itemPath !== 'string' || itemPath.length > 4096) return false
    return deleteTrashItem(itemPath)
  })
  safeHandle('frond:system:trash:open', async () => openTrash())
}
