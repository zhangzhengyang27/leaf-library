/**
 * Leaf × Frond · 启动器插件宿主窗口
 *
 * - 普通命令：独立 BrowserWindow 中运行 plugin://<id>/<main>（开发插件走本地 devServer）
 * - contextIsolation + sandbox + 无 Node 集成；导航与 window.open 全部拦截到白名单
 * - 无界面 action 命令（自动化/插件定时任务）：隐藏窗口运行，关闭或超时即完成
 */
import { BrowserWindow } from 'electron'
import { join } from 'path'
import { pluginRegistryService } from '../services/PluginRegistryService'
import type { FrondPluginContext, InstalledFrondPlugin } from '@shared/frond/wire/plugins'

interface ActivePlugin {
  plugin: InstalledFrondPlugin
  cmd: string | null
  args: Record<string, string>
  win: BrowserWindow
}

const HEADLESS_TIMEOUT_MS = 15_000

let active: ActivePlugin | null = null
const contexts = new Map<number, FrondPluginContext>()

interface HeadlessRun {
  win: BrowserWindow
  timer: ReturnType<typeof setTimeout>
  settle: (result: { ok: boolean; error?: string }) => void
  done: boolean
}

const headlessRuns = new Map<number, HeadlessRun>()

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

function loadPluginUrl(
  plugin: InstalledFrondPlugin,
  cmd: string | null,
  args: Record<string, string>
): string {
  const query = new URLSearchParams()
  if (cmd) query.set('cmd', cmd)
  if (Object.keys(args).length > 0) query.set('args', JSON.stringify(args))
  const qs = query.toString()
  if (plugin.devServer) {
    return `${plugin.devServer}/${plugin.main}${qs ? `?${qs}` : ''}`
  }
  return `plugin://${plugin.id}/${plugin.main}${qs ? `?${qs}` : ''}`
}

function guardWindow(
  win: BrowserWindow,
  plugin: InstalledFrondPlugin,
  onGone?: () => void
): void {
  const allowedPrefixes = [`plugin://${plugin.id}/`]
  if (plugin.devServer) allowedPrefixes.push(`${plugin.devServer}/`)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (!allowedPrefixes.some((prefix) => url.startsWith(prefix))) event.preventDefault()
  })
  win.webContents.on('render-process-gone', () => onGone?.())
  win.on('closed', () => onGone?.())
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (code === -3) return
    console.error('[FrondPlugin] 页面加载失败', plugin.id, code, desc, url)
  })
}

function sendEnterReady(
  win: BrowserWindow,
  cmd: string | null,
  args: Record<string, string>
): void {
  win.webContents.send('frond:plugin:hook', {
    type: 'Enter',
    data: { cmd, args }
  })
  win.webContents.send('frond:plugin:hook', { type: 'Ready', data: null })
}

export function openPluginWindow(
  id: string,
  cmd: string | null = null,
  args: Record<string, string> = {}
): FrondPluginContext | null {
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
  const ctx: FrondPluginContext = {
    pluginId: plugin.id,
    name: plugin.name,
    cmd: validCmd,
    args
  }
  contexts.set(win.webContents.id, ctx)
  active = { plugin, cmd: validCmd, args, win }

  guardWindow(win, plugin, () => {
    if (active?.win === win) active = null
  })
  win.on('closed', () => {
    contexts.delete(win.webContents.id)
    if (active?.win === win) active = null
  })
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return
    sendEnterReady(win, validCmd, args)
  })

  void win.loadURL(loadPluginUrl(plugin, validCmd, args))
  return ctx
}

/** 关闭任意插件窗口（正常窗口或 headless），可由对应 sender 调用 close 结束 */
export function closePluginBySender(senderId: number): boolean {
  const headless = headlessRuns.get(senderId)
  if (headless) {
    finishHeadless(senderId, { ok: true })
    return true
  }
  if (active && active.win.webContents.id === senderId) return closeActivePlugin()
  return false
}

function finishHeadless(senderId: number, result: { ok: boolean; error?: string }): void {
  const run = headlessRuns.get(senderId)
  if (!run || run.done) return
  run.done = true
  clearTimeout(run.timer)
  headlessRuns.delete(senderId)
  contexts.delete(senderId)
  if (!run.win.isDestroyed()) {
    try {
      run.win.close()
    } catch {
      /* ignore */
    }
  }
  run.settle(result)
}

/**
 * 无界面运行 mode:'action' 命令（自动化插件动作 / 插件定时任务）。
 * 插件调用 launcherApi.close() 即视为完成；超时后关闭并返回成功（投递语义）。
 */
export function runHeadlessPluginCommand(
  pluginId: string,
  cmd: string,
  args: Record<string, string> = {}
): Promise<{ ok: boolean; error?: string }> {
  const plugin = pluginRegistryService.get(pluginId)
  if (!plugin || !plugin.enabled) return Promise.resolve({ ok: false, error: '插件不存在或未启用' })
  const command = plugin.commands.find((c) => c.code === cmd)
  if (!command) return Promise.resolve({ ok: false, error: `命令不存在：${cmd}` })
  if (command.mode !== 'action') {
    return Promise.resolve({ ok: false, error: `命令 ${cmd} 不是无界面 action 命令` })
  }
  return new Promise((resolveDone) => {
    const win = new BrowserWindow({
      width: 480,
      height: 360,
      show: false,
      skipTaskbar: true,
      title: `${plugin.name} · action`,
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/plugin.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false
      }
    })
    const senderId = win.webContents.id
    const ctx: FrondPluginContext = { pluginId: plugin.id, name: plugin.name, cmd, args }
    contexts.set(senderId, ctx)
    let loaded = false
    let settled = false
    const settle = (result: { ok: boolean; error?: string }): void => {
      if (settled) return
      settled = true
      resolveDone(result)
    }
    const timer = setTimeout(() => {
      finishHeadless(senderId, { ok: loaded })
    }, HEADLESS_TIMEOUT_MS)
    headlessRuns.set(senderId, { win, timer, settle, done: false })
    guardWindow(win, plugin, () => {
      if (headlessRuns.has(senderId)) finishHeadless(senderId, { ok: loaded })
    })
    win.webContents.once('did-finish-load', () => {
      loaded = true
      if (!win.isDestroyed()) sendEnterReady(win, cmd, args)
    })
    win.webContents.on('did-fail-load', (_e, code) => {
      if (code === -3) return
      finishHeadless(senderId, { ok: false, error: '插件页面加载失败' })
    })
    void win.loadURL(loadPluginUrl(plugin, cmd, args))
  })
}

/** 开发插件热重载：若正在打开的插件匹配则重新打开 */
export function reloadPluginWindowIfActive(pluginId: string): void {
  if (!active || active.plugin.id !== pluginId) return
  const { cmd, args } = active
  openPluginWindow(pluginId, cmd, args)
}

export function disposePluginWindows(): void {
  for (const senderId of Array.from(headlessRuns.keys())) {
    finishHeadless(senderId, { ok: false, error: '应用退出' })
  }
  closeActivePlugin()
  contexts.clear()
}