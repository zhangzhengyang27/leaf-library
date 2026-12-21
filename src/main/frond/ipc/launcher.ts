import { BrowserWindow, dialog, screen, shell } from 'electron'
import { safeHandle } from '../../ipc/utils'
import { appDatabase } from '../../db/appDatabase'
import { database } from '../../db/database'
import { frondPreferencesService } from '../services/FrondPreferencesService'
import { aliasService } from '../services/AliasService'
import { usageRepository } from '../db/repos/UsageRepository'
import { frondImportService, findFrondLegacyCandidates } from '../services/FrondImportService'
import {
  disposeLauncher,
  findMainAppWindow,
  focusMainWindow,
  hideLauncher,
  initLauncherShortcut,
  isLauncherVisible,
  setLauncherExpanded,
  showLauncher,
  toggleLauncher
} from '../windows/LauncherWindowManager'
import { disposeShield, hideShield, showShield, toggleShield } from '../windows/ShieldWindowManager'
import { disposePluginWindows } from '../windows/PluginWindowManager'
import type { FrondAppInfo, FrondImportReport, FrondLauncherConfig } from '@shared/frond/types'
import { broadcastFrond, FROND_EVENTS } from './broadcast'
import { asRecord, optBool, optString } from './sanitize'

function emptyFailure(sourcePath: string, reason: string): FrondImportReport {
  return {
    ok: false,
    sourcePath,
    skippedReason: reason,
    tables: [],
    preferences: 0,
    totalRows: 0,
    durationMs: 0
  }
}

export function registerFrondLauncherIpcHandlers(): void {
  safeHandle('frond:launcher:toggle', async () => {
    await toggleLauncher()
    return isLauncherVisible()
  })

  safeHandle('frond:launcher:show', async () => {
    await showLauncher()
    return true
  })

  safeHandle('frond:launcher:hide', () => {
    hideLauncher()
    return true
  })

  safeHandle('frond:launcher:setExpanded', (_e, expanded: unknown) =>
    setLauncherExpanded(expanded === true)
  )

  safeHandle('frond:launcher:focusMain', () => {
    focusMainWindow()
    hideLauncher()
    return true
  })

  const ALLOWED_ROUTES = new Set([
    '/photos',
    '/snippets',
    '/pomodoro',
    '/notes',
    '/reminders',
    '/calendar',
    '/tools',
    '/tags',
    '/stats',
    '/settings',
    '/help',
    '/about'
  ])
  safeHandle('frond:launcher:openRoute', (_e, route: unknown) => {
    if (typeof route !== 'string' || !ALLOWED_ROUTES.has(route)) {
      throw new Error('无效的启动器跳转路由')
    }
    const target = findMainAppWindow()
    if (!target) return false
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
    target.webContents.send('frond:navigate', route)
    hideLauncher()
    return true
  })

  // 仅允许 http/https 外链，由系统默认浏览器打开（供快捷链接等内联页使用）
  safeHandle('frond:launcher:openExternal', async (_e, rawUrl: unknown) => {
    if (typeof rawUrl !== 'string' || rawUrl.length > 4096) return false
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      return false
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    await shell.openExternal(parsed.toString())
    return true
  })

  // ── 专注护盾（占位窗口，Phase 3 接入完整策略） ──
  safeHandle('frond:shield:show', () => showShield())
  safeHandle('frond:shield:hide', () => hideShield())
  safeHandle('frond:shield:toggle', () => toggleShield())

  safeHandle('frond:launcher:getConfig', () => frondPreferencesService.getLauncherConfig())

  safeHandle('frond:launcher:setConfig', (_e, raw: unknown) => {
    const o = asRecord(raw, 'launcherConfig')
    const patch: Partial<FrondLauncherConfig> = {}
    if (o.hotkey !== undefined) patch.hotkey = optString(o.hotkey, 'hotkey', 80) ?? 'Alt+Space'
    if (o.showInTray !== undefined) patch.showInTray = optBool(o.showInTray, 'showInTray')
    if (o.hideOnBlur !== undefined) patch.hideOnBlur = optBool(o.hideOnBlur, 'hideOnBlur')
    if (o.confirmBeforeQuit !== undefined)
      patch.confirmBeforeQuit = optBool(o.confirmBeforeQuit, 'confirmBeforeQuit')
    const next = frondPreferencesService.setLauncherConfig(patch)
    // 供后续集成到快捷键面板；目前启动器快捷键走 shortcuts.json 的 launcher 项
    return next
  })

  // ── 命令别名（启动器搜索时与标题同等匹配） ──
  safeHandle('frond:aliases:getAll', () => aliasService.getAll())
  safeHandle('frond:aliases:set', (_e, commandKey: unknown, alias: unknown) => {
    if (typeof commandKey !== 'string' || typeof alias !== 'string') return false
    return aliasService.set(commandKey, alias)
  })
  safeHandle('frond:aliases:remove', (_e, commandKey: unknown, alias: unknown) => {
    if (typeof commandKey !== 'string' || typeof alias !== 'string') return false
    return aliasService.remove(commandKey, alias)
  })

  // ── 命令使用统计（frecency 排序自学习） ──
  safeHandle('frond:usage:stats', () =>
    Object.fromEntries(usageRepository.getUsageStats().entries())
  )
  safeHandle('frond:usage:record', (_e, moduleId: unknown) => {
    if (typeof moduleId !== 'string') return false
    const id = moduleId.trim()
    if (!id || id.length > 300) return false
    usageRepository.recordUse(id)
    return true
  })
  safeHandle('frond:usage:recent', (_e, limit: unknown) => {
    const n = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : 6
    return usageRepository.getRecent(Math.min(50, Math.max(1, n)))
  })

  // ── 应用域偏好 ──
  safeHandle('frond:prefs:getAll', () => frondPreferencesService.getAll())
  safeHandle('frond:prefs:get', (_e, key: unknown) =>
    typeof key === 'string' ? frondPreferencesService.get(key.slice(0, 200)) : null
  )
  safeHandle('frond:prefs:set', (_e, key: unknown, value: unknown) => {
    if (typeof key !== 'string' || !key.trim() || key.length > 200) throw new Error('无效的偏好键')
    if (typeof value !== 'string' || value.length > 200_000) throw new Error('无效的偏好值')
    frondPreferencesService.set(key, value)
    broadcastFrond(FROND_EVENTS.preferences)
    return true
  })
  safeHandle('frond:prefs:delete', (_e, key: unknown) => {
    if (typeof key !== 'string' || !key.trim()) return false
    const ok = frondPreferencesService.delete(key.slice(0, 200))
    if (ok) broadcastFrond(FROND_EVENTS.preferences)
    return ok
  })

  // ── 应用信息与窗口能力（三平台适配的查询入口） ──
  safeHandle('frond:app:info', (): FrondAppInfo => {
    return {
      appDbPath: appDatabase.resolvePath(),
      libraryDbPath: database.resolvePath(),
      platform: process.platform,
      versions: {
        electron: process.versions.electron ?? '',
        chrome: process.versions.chrome ?? '',
        node: process.versions.node ?? ''
      }
    }
  })

  safeHandle('frond:app:displayInfo', () => {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    return {
      workArea: display.workArea,
      scaleFactor: display.scaleFactor,
      primary: display.id === screen.getPrimaryDisplay().id
    }
  })

  // ── 旧版 Frond 数据导入 ──
  safeHandle('frond:import:candidates', () => findFrondLegacyCandidates())

  safeHandle('frond:import:pickSource', async (): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const opts = {
      title: '选择旧版 Frond 数据库（frond.db）',
      properties: ['openFile' as const],
      filters: [
        { name: 'SQLite 数据库', extensions: ['db', 'sqlite', 'sqlite3'] },
        { name: '全部文件', extensions: ['*'] }
      ]
    }
    const { canceled, filePaths } = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts)
    return canceled || filePaths.length === 0 ? null : filePaths[0]!
  })

  safeHandle('frond:import:run', (e, raw: unknown): FrondImportReport => {
    const o = (raw ?? {}) as Record<string, unknown>
    const sourcePath = typeof o.sourcePath === 'string' ? o.sourcePath : undefined
    const dryRun = o.dryRun === true
    const conflictPolicy = o.conflictPolicy === 'overwrite' ? 'overwrite' : 'skip'
    const sender = e.sender
    try {
      const report = frondImportService.run({
        sourcePath,
        dryRun,
        conflictPolicy,
        onProgress: (progress) => {
          // 进度事件随请求发送方回传，避免打断同步导入主流程
          try {
            if (!sender.isDestroyed()) sender.send('frond:import:progress', progress)
          } catch {
            /* ignore */
          }
        }
      })
      if (!dryRun) {
        broadcastFrond(FROND_EVENTS.importDone, report)
        broadcastFrond(FROND_EVENTS.snippets)
        broadcastFrond(FROND_EVENTS.pomodoro)
        broadcastFrond(FROND_EVENTS.notes)
        broadcastFrond(FROND_EVENTS.reminders)
        broadcastFrond(FROND_EVENTS.preferences)
      }
      return report
    } catch (error) {
      const reason =
        error && typeof error === 'object' && 'skippedReason' in error
          ? String((error as { skippedReason?: unknown }).skippedReason ?? '')
          : ''
      return emptyFailure(sourcePath ?? '', reason || (error as Error).message)
    }
  })
}

/** 启动器快捷键初始化（在 app ready、shortcut 配置读取之后调用） */
export function initFrondLauncher(): void {
  initLauncherShortcut()
}

/** 退出清理（will-quit 调用） */
export function disposeFrondLauncher(): void {
  disposePluginWindows()
  disposeShield()
  disposeLauncher()
}
