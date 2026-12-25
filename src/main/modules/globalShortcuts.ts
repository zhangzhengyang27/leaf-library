/**
 * G-14：可配置全局快捷键（搜索 / 快速导入）。
 *
 * 默认关闭——全局键会抢占其他应用，必须用户显式开启。配置存 userData 的
 * `global-shortcuts.json`（与截图快捷键的开关分开，截图仍走 ScreenshotService）。
 * 注册失败（组合键被占用/格式非法）不抛穿设置页，返回逐项错误让用户改。
 */
import { app, globalShortcut, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { safeHandle } from '../ipc/utils'
import { findMainAppWindow } from '../frond/windows/LauncherWindowManager'

export interface GlobalShortcutItem {
  enabled: boolean
  accelerator: string
}

export interface GlobalShortcutConfig {
  search: GlobalShortcutItem
  importFiles: GlobalShortcutItem
}

export interface GlobalShortcutApplyResult {
  ok: boolean
  errors: Partial<Record<keyof GlobalShortcutConfig, string>>
}

const DEFAULTS: GlobalShortcutConfig = {
  search: { enabled: false, accelerator: 'CommandOrControl+Shift+K' },
  importFiles: { enabled: false, accelerator: 'CommandOrControl+Shift+I' }
}

const registered = new Map<keyof GlobalShortcutConfig, string>()

function configPath(): string {
  return join(app.getPath('userData'), 'global-shortcuts.json')
}

function sanitizeItem(raw: unknown, fallback: GlobalShortcutItem): GlobalShortcutItem {
  const o = (raw ?? {}) as Partial<GlobalShortcutItem>
  const accelerator =
    typeof o.accelerator === 'string' ? o.accelerator.trim() : fallback.accelerator
  return {
    enabled: o.enabled === true,
    // 空串 = 用户清空，视为关闭；保留空串让 UI 知道没有设置
    accelerator: accelerator.slice(0, 80)
  }
}

export function getGlobalShortcutConfig(): GlobalShortcutConfig {
  try {
    if (!existsSync(configPath())) return { ...DEFAULTS }
    const parsed = JSON.parse(readFileSync(configPath(), 'utf8')) as Partial<GlobalShortcutConfig>
    return {
      search: sanitizeItem(parsed.search, DEFAULTS.search),
      importFiles: sanitizeItem(parsed.importFiles, DEFAULTS.importFiles)
    }
  } catch {
    return { ...DEFAULTS }
  }
}

function showMainWindow(): BrowserWindow | null {
  // 主窗口定位统一排除启动器 / 护盾 / 浮动笔记等辅助窗，避免全局键把事件发给隐藏辅助窗
  const win = findMainAppWindow()
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    return win
  }
  return null
}

function fire(channel: string, payload?: unknown): void {
  const win = showMainWindow()
  if (!win || win.isDestroyed()) return
  win.webContents.send(channel, payload)
}

/** 撤销本模块注册的键（应用退出/重配前） */
export function unregisterGlobalShortcuts(): void {
  for (const accel of registered.values()) {
    try {
      globalShortcut.unregister(accel)
    } catch {
      /* ignore */
    }
  }
  registered.clear()
}

/**
 * 应用配置。先撤销旧键再注册新键；两个动作快捷键相同会直接报冲突。
 * 返回的可注册失败不会回滚配置——用户改完再保存即可。
 */
export function applyGlobalShortcuts(config: GlobalShortcutConfig): GlobalShortcutApplyResult {
  unregisterGlobalShortcuts()
  const errors: GlobalShortcutApplyResult['errors'] = {}
  const used = new Set<string>()
  const registerOne = (
    key: keyof GlobalShortcutConfig,
    channel: string,
    payload?: unknown
  ): void => {
    const item = config[key]
    if (!item.enabled) return
    const accel = item.accelerator.trim()
    if (!accel) {
      errors[key] = '请先填写快捷键'
      return
    }
    const norm = accel.toLowerCase()
    if (used.has(norm)) {
      errors[key] = '与另一个全局快捷键重复'
      return
    }
    used.add(norm)
    try {
      const ok = globalShortcut.register(accel, () => fire(channel, payload))
      if (!ok) {
        errors[key] = '注册失败：组合键可能已被其他应用占用'
        return
      }
      registered.set(key, accel)
    } catch (e) {
      errors[key] = `组合键格式不合法：${(e as Error).message}`
    }
  }
  registerOne('search', 'app:openCommandPalette')
  registerOne('importFiles', 'app:menu-action', { action: 'import-files' })
  return { ok: Object.keys(errors).length === 0, errors }
}

export function setGlobalShortcutConfig(raw: unknown): GlobalShortcutApplyResult {
  const input = (raw ?? {}) as Partial<GlobalShortcutConfig>
  const config: GlobalShortcutConfig = {
    search: sanitizeItem(input.search, DEFAULTS.search),
    importFiles: sanitizeItem(input.importFiles, DEFAULTS.importFiles)
  }
  try {
    writeFileSync(configPath(), JSON.stringify(config, null, 2), 'utf8')
  } catch {
    return { ok: false, errors: { search: '配置写入失败' } }
  }
  return applyGlobalShortcuts(config)
}

/** 启动时按落盘配置注册；失败只记日志，不阻断启动 */
export function reapplyGlobalShortcuts(): void {
  const r = applyGlobalShortcuts(getGlobalShortcutConfig())
  if (!r.ok) console.warn('[globalShortcuts] 部分快捷键未注册:', r.errors)
}

export function registerGlobalShortcutIpc(): void {
  safeHandle('app:getGlobalShortcuts', () => getGlobalShortcutConfig())
  safeHandle('app:setGlobalShortcuts', (_e, config: unknown) => setGlobalShortcutConfig(config))
}
