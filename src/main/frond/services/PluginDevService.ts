/**
 * Leaf × Frond · 开发插件目录监听
 *
 * 开发插件原地加载：目录内任何文件变化 → 延迟 300ms 失效注册表缓存、
 * 广播变更（插件中心/启动器命令表刷新）、就地重载正在打开的插件窗口。
 */
import { watch, type FSWatcher } from 'fs'
import { existsSync } from 'fs'
import { pluginRegistryService } from './PluginRegistryService'
import { broadcastFrond, FROND_EVENTS } from '../ipc/broadcast'
import { reloadPluginWindowIfActive } from '../windows/PluginWindowManager'

const watchers = new Map<
  string,
  { dir: string; watcher: FSWatcher; timer: ReturnType<typeof setTimeout> | null }
>()

function notifyChanged(pluginId: string): void {
  pluginRegistryService.invalidate()
  reloadPluginWindowIfActive(pluginId)
  broadcastFrond(FROND_EVENTS.plugins, { pluginId })
}

export function watchDevPlugin(id: string, dir: string): boolean {
  if (!existsSync(dir)) return false
  const existing = watchers.get(id)
  if (existing && existing.dir === dir) return true
  if (existing) {
    try {
      existing.watcher.close()
    } catch {
      /* ignore */
    }
    watchers.delete(id)
  }
  try {
    const watcher = watch(dir, { recursive: true }, () => {
      const entry = watchers.get(id)
      if (!entry) return
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        entry.timer = null
        if (watchers.has(id)) notifyChanged(id)
      }, 300)
    })
    watcher.on('error', () => {
      /* 目录被删除等情况交给下次手动刷新 */
    })
    watchers.set(id, { dir, watcher, timer: null })
    return true
  } catch {
    return false
  }
}

export function unwatchDevPlugin(id: string): void {
  const entry = watchers.get(id)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  try {
    entry.watcher.close()
  } catch {
    /* ignore */
  }
  watchers.delete(id)
}

/** 启动时根据注册表登记的开发目录恢复监听 */
export function syncDevWatchers(): void {
  const dirs = pluginRegistryService.listDevDirs()
  const ids = new Set(dirs.map((d) => d.id))
  for (const [id, entry] of watchers) {
    if (!ids.has(id) || !entry) unwatchDevPlugin(id)
  }
  for (const { id, dir } of dirs) watchDevPlugin(id, dir)
}

export function registerDevPluginDir(dir: string): {
  ok: boolean
  pluginId?: string
  error?: string
} {
  const res = pluginRegistryService.registerDevPlugin(dir)
  if (res.ok && res.pluginId) {
    watchDevPlugin(res.pluginId, dir)
    broadcastFrond(FROND_EVENTS.plugins, { pluginId: res.pluginId })
  }
  return res
}

export function unregisterDevPluginDir(id: string): { ok: boolean; error?: string } {
  unwatchDevPlugin(id)
  const res = pluginRegistryService.unregisterDevPlugin(id)
  if (res.ok) broadcastFrond(FROND_EVENTS.plugins, { pluginId: id })
  return res
}

export function reloadDevPlugin(id: string): { ok: boolean; error?: string } {
  const dev = pluginRegistryService.listDevDirs().find((d) => d.id === id)
  if (!dev) return { ok: false, error: '未登记该开发插件' }
  notifyChanged(id)
  return { ok: true }
}

export function disposeDevWatchers(): void {
  for (const id of Array.from(watchers.keys())) unwatchDevPlugin(id)
}
