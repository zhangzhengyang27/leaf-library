import { clipboard, dialog, Notification, shell } from 'electron'
import { safeHandle } from '../../ipc/utils'
import { pluginRegistryService } from '../services/PluginRegistryService'
import {
  closeActivePlugin,
  getActivePlugin,
  getPluginContextBySender,
  openPluginWindow
} from '../windows/PluginWindowManager'

function requireCtx(senderId: number): { pluginId: string; pluginName: string } {
  const ctx = getPluginContextBySender(senderId)
  if (!ctx) throw new Error('仅插件窗口可调用该接口')
  return ctx
}

/** 敏感能力必须在 plugin.json 显式声明权限，未声明直接拒绝。 */
function requirePerm(
  senderId: number,
  perm: 'clipboard.read' | 'clipboard.write' | 'fs.open' | 'net'
): { pluginId: string; pluginName: string } {
  const ctx = requireCtx(senderId)
  const plugin = pluginRegistryService.get(ctx.pluginId)
  if (!plugin?.permissions.includes(perm)) {
    throw new Error(`插件 ${ctx.pluginId} 未声明权限 ${perm}`)
  }
  return ctx
}

const FETCH_MAX_BYTES = 2 * 1024 * 1024
const FETCH_TIMEOUT_MS = 15_000

export function registerFrondPluginIpcHandlers(): void {
  // ── 插件注册表 ──
  safeHandle('frond:plugins:list', (_e, force: unknown) =>
    pluginRegistryService.list(force === true)
  )
  safeHandle('frond:plugins:setEnabled', (_e, id: unknown, enabled: unknown) => {
    if (typeof id !== 'string') return false
    const ok = pluginRegistryService.setEnabled(id, enabled === true)
    if (ok && enabled !== true) {
      const cur = getActivePlugin()
      if (cur?.plugin.id === id) closeActivePlugin()
    }
    return ok
  })
  safeHandle('frond:plugins:openDir', async () => {
    const error = await shell.openPath(pluginRegistryService.resolveRoot())
    return error === ''
  })
  safeHandle('frond:plugins:open', (_e, id: unknown, cmd: unknown) => {
    if (typeof id !== 'string') return null
    return openPluginWindow(id, typeof cmd === 'string' ? cmd : null)
  })
  safeHandle('frond:plugins:close', () => closeActivePlugin())
  safeHandle('frond:plugins:active', () => {
    const cur = getActivePlugin()
    return cur ? { pluginId: cur.plugin.id, name: cur.plugin.name, cmd: cur.cmd } : null
  })

  // ── 插件运行时 API（window.launcherApi → frond:plugapi:*） ──
  safeHandle('frond:plugapi:getContext', (e) => requireCtx(e.sender.id))
  safeHandle('frond:plugapi:copyText', (e, raw: unknown) => {
    requirePerm(e.sender.id, 'clipboard.write')
    const text = (raw as { text?: unknown })?.text
    if (typeof text !== 'string') return { ok: false }
    clipboard.writeText(text.slice(0, 1_000_000))
    return { ok: true }
  })
  safeHandle('frond:plugapi:readText', (e) => {
    requirePerm(e.sender.id, 'clipboard.read')
    return clipboard.readText()
  })
  safeHandle('frond:plugapi:openPath', async (e, raw: unknown) => {
    requirePerm(e.sender.id, 'fs.open')
    const target = (raw as { path?: unknown })?.path
    if (typeof target !== 'string' || !target || target.length > 1024) return { ok: false }
    const error = await shell.openPath(target)
    return { ok: error === '', error }
  })
  safeHandle('frond:plugapi:openUrl', async (e, raw: unknown) => {
    requireCtx(e.sender.id)
    const url = (raw as { url?: unknown })?.url
    if (typeof url !== 'string' || !/^(https?:|mailto:)/i.test(url)) return { ok: false }
    await shell.openExternal(url)
    return { ok: true }
  })
  safeHandle('frond:plugapi:notify', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const body = (raw as { body?: unknown })?.body
    if (typeof body === 'string' && Notification.isSupported()) {
      new Notification({ title: ctx.pluginName, body: body.slice(0, 500) }).show()
    }
    return { ok: true }
  })
  safeHandle('frond:plugapi:alert', async (e, raw: unknown) => {
    requireCtx(e.sender.id)
    const o = (raw ?? {}) as { title?: unknown; message?: unknown }
    const res = await dialog.showMessageBox({
      type: 'info',
      title: typeof o.title === 'string' ? o.title : '插件',
      message: typeof o.message === 'string' ? o.message : '',
      buttons: ['好']
    })
    return res.response === 0 ? null : res.response
  })
  safeHandle('frond:plugapi:close', (e) => {
    requireCtx(e.sender.id)
    return closeActivePlugin()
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
    const id = (raw as { id?: unknown })?.id
    if (typeof id !== 'string') return { ok: false }
    return { ok: pluginRegistryService.kvRemove(ctx.pluginId, id) }
  })
  safeHandle('frond:plugapi:dbList', (e) => {
    const ctx = requireCtx(e.sender.id)
    return { ids: pluginRegistryService.kvList(ctx.pluginId) }
  })
  safeHandle('frond:plugapi:listPreferences', (e) => {
    const ctx = requireCtx(e.sender.id)
    return pluginRegistryService.getPreferences(ctx.pluginId)
  })
  safeHandle('frond:plugapi:getPreference', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const name = (raw as { name?: unknown })?.name
    if (typeof name !== 'string') return null
    return pluginRegistryService.getPreferences(ctx.pluginId)[name] ?? null
  })
  safeHandle('frond:plugapi:setPreference', (e, raw: unknown) => {
    const ctx = requireCtx(e.sender.id)
    const o = (raw ?? {}) as { name?: unknown; value?: unknown }
    if (typeof o.name !== 'string') return { ok: false }
    return {
      ok: pluginRegistryService.setPreference(ctx.pluginId, o.name, String(o.value ?? ''))
    }
  })
  safeHandle('frond:plugapi:fetch', async (e, raw: unknown) => {
    requirePerm(e.sender.id, 'net')
    const o = (raw ?? {}) as {
      url?: unknown
      init?: { method?: unknown; headers?: unknown; body?: unknown }
    }
    if (typeof o.url !== 'string' || !/^https?:\/\//i.test(o.url)) {
      return { ok: false, error: '仅支持 http(s) URL' }
    }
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
      const resp = await fetch(o.url, { method, headers, body, signal: controller.signal })
      const buf = await resp.arrayBuffer()
      if (buf.byteLength > FETCH_MAX_BYTES) return { ok: false, error: '响应超过 2MB 上限' }
      return {
        ok: true,
        status: resp.status,
        text: new TextDecoder().decode(buf)
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    } finally {
      clearTimeout(timer)
    }
  })
}
