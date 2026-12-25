import { BrowserWindow, clipboard, dialog, Notification, shell } from 'electron'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { isAbsolute, join } from 'path'
import { safeHandle } from '../../ipc/utils'
import { pluginRegistryService } from '../services/PluginRegistryService'
import { pluginMarketService } from '../services/PluginMarketService'
import {
  registerDevPluginDir,
  reloadDevPlugin,
  unregisterDevPluginDir
} from '../services/PluginDevService'
import { addPluginTask, listPluginTasks, removePluginTask } from '../services/AutomationService'
import { extractPluginPackage } from '../utils/zipExtract'
import { assertPublicPluginUrl } from '../../services/pluginDownloadPolicy'
import { broadcastFrond, FROND_EVENTS } from './broadcast'
import {
  closeActivePlugin,
  closePluginBySender,
  getActivePlugin,
  getPluginContextBySender,
  openPluginWindow
} from '../windows/PluginWindowManager'
import {
  isActionCommand,
  sanitizeAlertRequest,
  sanitizePluginOpenableUrl
} from '@shared/frond/pluginProtocol'

function requireCtx(senderId: number): { pluginId: string; name: string } {
  const ctx = getPluginContextBySender(senderId)
  if (!ctx) throw new Error('仅插件窗口可调用该接口')
  return ctx
}

function hasPerm(
  senderId: number,
  perm: 'clipboard.read' | 'clipboard.write' | 'fs.open' | 'net' | 'schedule'
): boolean {
  const ctx = getPluginContextBySender(senderId)
  if (!ctx) return false
  const plugin = pluginRegistryService.get(ctx.pluginId)
  return Boolean(plugin?.permissions.includes(perm))
}

function broadcastPlugins(pluginId?: string): void {
  broadcastFrond(FROND_EVENTS.plugins, pluginId ? { pluginId } : {})
}

function safeOpenablePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const path = raw.trim()
  if (!path || path.length > 1024) return null
  if (!isAbsolute(path)) return null
  if (/\0/.test(path)) return null
  if (/\.(exe|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|msi|lnk|dll|reg)$/i.test(path)) return null
  return path
}

const FETCH_MAX_BYTES = 2 * 1024 * 1024
const FETCH_TIMEOUT_MS = 15_000
const alertOpen = new Set<string>()

export function registerFrondPluginIpcHandlers(): void {
  // ── 插件注册表与生命周期 ──
  safeHandle('frond:plugins:list', (_e, force: unknown) =>
    pluginRegistryService.list(force === true)
  )
  safeHandle('frond:plugins:setEnabled', (_e, id: unknown, enabled: unknown) => {
    if (typeof id !== 'string') return false
    const ok = pluginRegistryService.setEnabled(id, enabled === true)
    if (ok) {
      if (enabled !== true) {
        const cur = getActivePlugin()
        if (cur?.plugin.id === id) closeActivePlugin()
      }
      broadcastPlugins(id)
    }
    return ok
  })
  safeHandle('frond:plugins:openDir', async () => {
    const root = pluginRegistryService.resolveRoot()
    if (!existsSync(root)) mkdirSync(root, { recursive: true })
    const error = await shell.openPath(root)
    return error === ''
  })
  safeHandle('frond:plugins:open', (_e, id: unknown, cmd: unknown, args: unknown) => {
    if (typeof id !== 'string') return null
    const safeArgs: Record<string, string> = {}
    if (args && typeof args === 'object') {
      for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
        if (Object.keys(safeArgs).length >= 16) break
        if (typeof k === 'string' && typeof v === 'string')
          safeArgs[k.slice(0, 64)] = v.slice(0, 2000)
      }
    }
    return openPluginWindow(id, typeof cmd === 'string' ? cmd : null, safeArgs)
  })
  safeHandle('frond:plugins:close', () => closeActivePlugin())
  safeHandle('frond:plugins:active', () => {
    const cur = getActivePlugin()
    return cur ? { pluginId: cur.plugin.id, name: cur.plugin.name, cmd: cur.cmd } : null
  })

  // 本地导入（目录与 zip）：E2E 可直接传路径，否则弹系统选择框
  safeHandle('frond:plugins:importFolder', async (e, dirArg: unknown) => {
    let target: string | undefined
    if (typeof dirArg === 'string' && dirArg) {
      target = dirArg
    } else {
      const win = BrowserWindow.fromWebContents(e.sender)
      const res = await dialog.showOpenDialog(win ?? undefined!, {
        title: '选择启动器插件目录（含 plugin.json）',
        properties: ['openDirectory']
      })
      if (res.canceled || res.filePaths.length === 0) return { ok: false, error: '已取消' }
      target = res.filePaths[0]
    }
    const result = pluginRegistryService.importFromDir(target!, 'local')
    if (result.ok) broadcastPlugins(result.plugin?.id)
    return result
  })
  safeHandle('frond:plugins:importZip', async (e, zipArg: unknown) => {
    let zipPath: string | undefined
    if (typeof zipArg === 'string' && zipArg) {
      zipPath = zipArg
    } else {
      const win = BrowserWindow.fromWebContents(e.sender)
      const res = await dialog.showOpenDialog(win ?? undefined!, {
        title: '选择启动器插件包（.zip）',
        properties: ['openFile'],
        filters: [{ name: '插件包', extensions: ['zip'] }]
      })
      if (res.canceled || res.filePaths.length === 0) return { ok: false, error: '已取消' }
      zipPath = res.filePaths[0]
    }
    if (!existsSync(zipPath!)) return { ok: false, error: '插件包不存在' }
    const tempDir = join(tmpdir(), `leaf-plugin-import-${Date.now()}`)
    try {
      const extracted = await extractPluginPackage(zipPath!, tempDir)
      if (!extracted.ok || !extracted.dir)
        return { ok: false, error: extracted.error ?? '解包失败' }
      const result = pluginRegistryService.importFromDir(extracted.dir, 'local')
      if (result.ok) broadcastPlugins(result.plugin?.id)
      return result
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
  safeHandle('frond:plugins:uninstall', (_e, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: '无效插件 id' }
    const cur = getActivePlugin()
    if (cur?.plugin.id === id) closeActivePlugin()
    const res = pluginRegistryService.removePlugin(id)
    if (res.ok) broadcastPlugins(id)
    return res
  })

  // ── 市场与更新 ──
  safeHandle('frond:plugins:market:list', () => pluginMarketService.listMarket())
  safeHandle('frond:plugins:market:refresh', () => pluginMarketService.refreshRemoteIndex())
  safeHandle('frond:plugins:market:install', async (_e, id: unknown, silent: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: '无效插件 id' }
    const res = await pluginMarketService.installFromMarket(id, { silent: silent === true })
    if (res.ok) broadcastPlugins(id)
    return res
  })
  safeHandle('frond:plugins:market:checkUpdates', () => pluginMarketService.checkForUpdates())
  safeHandle('frond:plugins:market:getSettings', () => ({
    remoteUrl: pluginMarketService.getRemoteIndexUrl(),
    autoUpdate: pluginMarketService.isAutoUpdateEnabled()
  }))
  safeHandle('frond:plugins:market:setRemoteUrl', (_e, url: unknown) => {
    const res = pluginMarketService.setRemoteIndexUrl(url)
    if (res.ok) broadcastPlugins()
    return res
  })
  safeHandle('frond:plugins:market:setAutoUpdate', (_e, enabled: unknown) => {
    pluginMarketService.setAutoUpdateEnabled(enabled === true)
    return { ok: true }
  })

  // ── 开发插件 ──
  safeHandle('frond:plugins:dev:list', () => pluginRegistryService.listDevDirs())
  safeHandle('frond:plugins:dev:register', async (e, dirArg: unknown) => {
    let dir: string | undefined
    if (typeof dirArg === 'string' && dirArg) {
      dir = dirArg
    } else {
      const win = BrowserWindow.fromWebContents(e.sender)
      const res = await dialog.showOpenDialog(win ?? undefined!, {
        title: '选择开发插件目录（含 plugin.json）',
        properties: ['openDirectory']
      })
      if (res.canceled || res.filePaths.length === 0) return { ok: false, error: '已取消' }
      dir = res.filePaths[0]
    }
    return registerDevPluginDir(dir!)
  })
  safeHandle('frond:plugins:dev:unregister', (_e, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: '无效插件 id' }
    const res = unregisterDevPluginDir(id)
    if (res.ok) {
      const cur = getActivePlugin()
      if (cur?.plugin.id === id) closeActivePlugin()
    }
    return res
  })
  safeHandle('frond:plugins:dev:reload', (_e, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: '无效插件 id' }
    return reloadDevPlugin(id)
  })

  // 上下文动作 / 搜索索引（供 AI 面板与启动器后续读取）
  safeHandle('frond:plugins:contextActions:list', () => pluginRegistryService.listContextActions())
  safeHandle('frond:plugins:searchItems:list', () => pluginRegistryService.listSearchItems())

  // ── 插件运行时 API（window.launcherApi → frond:plugapi:*） ──
  safeHandle('frond:plugapi:getContext', (e) => requireCtx(e.sender.id))
  safeHandle('frond:plugapi:copyText', (e, raw: unknown) => {
    if (!hasPerm(e.sender.id, 'clipboard.write')) return { ok: false }
    const text = (raw as { text?: unknown })?.text
    if (typeof text !== 'string') return { ok: false }
    clipboard.writeText(text.slice(0, 1_000_000))
    return { ok: true }
  })
  safeHandle('frond:plugapi:readText', (e) => {
    if (!hasPerm(e.sender.id, 'clipboard.read')) return ''
    return clipboard.readText()
  })
  safeHandle('frond:plugapi:openPath', async (e, raw: unknown) => {
    if (!hasPerm(e.sender.id, 'fs.open')) return { ok: false }
    const target = safeOpenablePath((raw as { path?: unknown })?.path)
    if (!target) return { ok: false }
    const error = await shell.openPath(target)
    return { ok: error === '', error }
  })
  safeHandle('frond:plugapi:openUrl', async (e, raw: unknown) => {
    if (!hasPerm(e.sender.id, 'net')) return { ok: false }
    const target = sanitizePluginOpenableUrl((raw as { url?: unknown })?.url)
    if (!target) return { ok: false }
    await shell.openExternal(target)
    return { ok: true }
  })
  safeHandle('frond:plugapi:notify', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const body = (raw as { body?: unknown })?.body
    if (typeof body === 'string' && Notification.isSupported()) {
      new Notification({ title: ctx.name, body: body.slice(0, 500) }).show()
    }
    return { ok: true }
  })
  safeHandle('frond:plugapi:alert', async (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const alert = sanitizeAlertRequest(raw)
    if (!alert) return null
    if (alertOpen.has(ctx.pluginId)) return null
    alertOpen.add(ctx.pluginId)
    try {
      const buttons = alert.actions.length > 0 ? alert.actions.map((a) => a.title) : ['好']
      const win = BrowserWindow.fromWebContents(e.sender)
      const cancelIdx = alert.actions.findIndex((a) => a.style === 'cancel')
      const options = {
        type: 'info' as const,
        title: alert.title ? `${ctx.name} · ${alert.title}` : ctx.name,
        message: alert.message,
        buttons,
        defaultId: 0,
        cancelId: cancelIdx >= 0 ? cancelIdx : buttons.length - 1
      }
      const res = win
        ? await dialog.showMessageBox(win, options)
        : await dialog.showMessageBox(options)
      if (alert.actions.length === 0) return null
      return alert.actions[res.response]?.id ?? null
    } finally {
      alertOpen.delete(ctx.pluginId)
    }
  })
  safeHandle('frond:plugapi:close', (e) => {
    requireCtx(e.sender.id)
    return closePluginBySender(e.sender.id)
  })
  safeHandle('frond:plugapi:listPreferences', (e) => {
    const ctx = requireCtx(e.sender.id)
    return { ok: true, values: pluginRegistryService.getPreferences(ctx.pluginId) }
  })
  safeHandle('frond:plugapi:getPreference', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const name = (raw as { name?: unknown })?.name
    if (typeof name !== 'string') return { ok: false, error: '无效偏好名' }
    return pluginRegistryService.getPreference(ctx.pluginId, name)
  })
  safeHandle('frond:plugapi:setPreference', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const o = (raw ?? {}) as { name?: unknown; value?: unknown }
    if (typeof o.name !== 'string') return { ok: false, error: '无效偏好名' }
    return pluginRegistryService.setPreference(ctx.pluginId, o.name, o.value)
  })
  safeHandle('frond:plugapi:submitSearchItems', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const items = (raw as { items?: unknown })?.items
    const ok = pluginRegistryService.setSearchItems(ctx.pluginId, items)
    if (ok) broadcastPlugins(ctx.pluginId)
    return { ok }
  })
  safeHandle('frond:plugapi:scheduleList', (e) => {
    const ctx = requireCtx(e.sender.id)
    if (!hasPerm(e.sender.id, 'schedule')) return []
    return listPluginTasks(ctx.pluginId)
  })
  safeHandle('frond:plugapi:scheduleAdd', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    if (!hasPerm(e.sender.id, 'schedule')) {
      return { ok: false, error: 'permission denied: schedule（需在 plugin.json 声明）' }
    }
    const plugin = pluginRegistryService.get(ctx.pluginId)
    if (!plugin) return { ok: false, error: '插件不存在' }
    const o = (raw ?? {}) as Record<string, unknown>
    return addPluginTask(
      ctx.pluginId,
      { label: o.label, cron: o.cron, cmd: o.cmd, arguments: o.arguments },
      (code) => isActionCommand(plugin.commands, code)
    )
  })
  safeHandle('frond:plugapi:scheduleRemove', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    if (!hasPerm(e.sender.id, 'schedule')) {
      return { ok: false, error: 'permission denied: schedule（需在 plugin.json 声明）' }
    }
    const id = (raw as { id?: unknown })?.id
    if (typeof id !== 'string') return { ok: false, error: '无效任务 id' }
    return removePluginTask(ctx.pluginId, id)
  })
  safeHandle('frond:plugapi:dbGet', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const id = (raw as { id?: unknown })?.id
    if (typeof id !== 'string') return null
    return { data: pluginRegistryService.kvGet(ctx.pluginId, id) }
  })
  safeHandle('frond:plugapi:dbPut', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const o = (raw ?? {}) as { id?: unknown; data?: unknown }
    if (typeof o.id !== 'string') return { ok: false }
    return { ok: pluginRegistryService.kvPut(ctx.pluginId, o.id, o.data ?? null) }
  })
  safeHandle('frond:plugapi:dbRemove', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const o = (raw ?? {}) as { id?: unknown }
    if (typeof o.id !== 'string') return { ok: false }
    return { ok: pluginRegistryService.kvRemove(ctx.pluginId, o.id) }
  })
  safeHandle('frond:plugapi:dbList', (e) => {
    const ctx = requireCtx(e.sender.id)
    return { ids: pluginRegistryService.kvList(ctx.pluginId) }
  })
  safeHandle('frond:plugapi:fetch', async (e, raw: unknown) => {
    if (!hasPerm(e.sender.id, 'net')) return { ok: false, error: 'permission denied: net' }
    const o = (raw ?? {}) as {
      url?: unknown
      init?: { method?: unknown; headers?: unknown; body?: unknown }
    }
    if (typeof o.url !== 'string' || !/^https?:\/\//i.test(o.url)) {
      return { ok: false, error: '仅支持 http(s) URL' }
    }
    const checked = await assertPublicPluginUrl(o.url)
    if (!checked.ok) return { ok: false, error: checked.error }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    try {
      const method =
        typeof o.init?.method === 'string' && /^(GET|POST|PUT|PATCH|DELETE)$/i.test(o.init.method)
          ? o.init.method.toUpperCase()
          : 'GET'
      const headers: Record<string, string> = {}
      if (o.init?.headers && typeof o.init.headers === 'object') {
        for (const [k, v] of Object.entries(o.init.headers as Record<string, unknown>)) {
          if (typeof v === 'string') headers[k] = v
        }
      }
      const body = typeof o.init?.body === 'string' ? o.init.body : undefined
      const resp = await fetch(checked.url.href, {
        method,
        headers,
        body,
        signal: controller.signal,
        redirect: 'error'
      })
      const buf = await resp.arrayBuffer()
      if (buf.byteLength > FETCH_MAX_BYTES) return { ok: false, error: '响应超过 2MB 上限' }
      const text = new TextDecoder().decode(buf)
      return {
        ok: resp.ok,
        status: resp.status,
        contentType: resp.headers.get('content-type') ?? '',
        body: text,
        text,
        data: text
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    } finally {
      clearTimeout(timer)
    }
  })
}
