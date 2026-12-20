/**
 * Leaf × Frond · 启动器插件宿主窗口
 *
 * 每个插件在独立 BrowserWindow 中运行：plugin://<id>/<main>；
 * contextIsolation + sandbox + 无 Node 集成；导航与 window.open 全部拦截到白名单。
 */
import { BrowserWindow } from 'electron'
import { join } from 'path'
import { pluginRegistryService } from '../services/PluginRegistryService'
import type { FrondPluginContext, InstalledFrondPlugin } from '@shared/frond/wire/plugins'

interface ActivePlugin {
  plugin: InstalledFrondPlugin
  cmd: string | null
  win: BrowserWindow
}

let active: ActivePlugin | null = null
const contexts = new Map<number, FrondPluginContext>()

export function getPluginContextBySender(senderId: number): FrondPluginContext | null {
  return contexts.get(senderId) ?? null
}

export function getActivePlugin(): ActivePlugin | null {
  return active
}

export function sendPluginHook(type: string, data: unknown): void {
  if (!active || active.win.isDestroyed()) return
  active.win.webContents.send('frond:plugin:hook', { type, data })
}

export function closeActivePlugin(): boolean {
  const cur = active
  if (!cur) return false
  active = null
  if (!cur.win.isDestroyed()) {
    contexts.delete(cur.win.webContents.id)
    cur.win.close()
  }
  return true
}

export function openPluginWindow(id: string, cmd: string | null = null): FrondPluginContext | null {
  const plugin = pluginRegistryService.get(id)
  if (!plugin || !plugin.enabled) return null
  const validCmd =
    cmd && plugin.commands.some((c) => c.code === cmd)
      ? cmd
      : (plugin.commands[0]?.code ?? null)
  closeActivePlugin()

  const win = new BrowserWindow({
    width: 760,
    height: 560,
    minWidth: 520,
    minHeight: 360,
    title: `${plugin.name} · 插件`,
    backgroundColor: '#fafafa',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/plugin.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false
    }
  })
  const ctx: FrondPluginContext = { pluginId: plugin.id, pluginName: plugin.name, cmd: validCmd }
  contexts.set(win.webContents.id, ctx)
  active = { plugin, cmd: validCmd, win }

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const allowedPrefix = `plugin://${plugin.id}/`
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(allowedPrefix)) event.preventDefault()
  })
  win.webContents.on('render-process-gone', () => {
    if (active?.win === win) closeActivePlugin()
  })
  win.on('closed', () => {
    contexts.delete(win.webContents.id)
    if (active?.win === win) active = null
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return
    win.webContents.send('frond:plugin:hook', { type: 'Enter', data: { cmd: validCmd } })
    win.webContents.send('frond:plugin:hook', { type: 'Ready', data: null })
  })
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (code === -3) return
    console.error('[FrondPlugin] 页面加载失败', plugin.id, code, desc, url)
  })

  const query = validCmd ? `?cmd=${encodeURIComponent(validCmd)}` : ''
  void win.loadURL(`${allowedPrefix}${plugin.main}${query}`)
  return ctx
}

export function disposePluginWindows(): void {
  closeActivePlugin()
  contexts.clear()
}