/**
 * Leaf · AutoUpdateService（自动更新服务）
 *
 * 封装 electron-updater 6.x API，对外提供 4 个方法：
 * - checkForUpdates()    检查更新（拉远端 version manifest）
 * - downloadUpdate()     下载新版本（不安装）
 * - quitAndInstall()     退出并安装（用户确认后调）
 * - getStatus()          当前状态（idle / checking / available / downloading / downloaded / error）
 *
 * 事件通过 BrowserWindow.webContents.send('update:event', payload) 推给渲染端，
 * 渲染端用 window.api.update.onEvent(cb) 订阅。
 *
 * 来源：docs/MODULE_TIERS.md「1.0 必须补的非功能模块」之「自动更新」。
 * 限制：1.0 publish url 是 example.com 占位，发布前需替换。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, app, dialog } from 'electron'
import { autoUpdater, ProgressInfo, UpdateInfo } from 'electron-updater'
import { log } from './LogService'
import { prefRepository } from '../db/repos/PrefRepository'
import type { UpdateEvent, UpdateStatus } from '../../renderer/src/types/update'

export type { UpdateEvent, UpdateStatus }

/** K-06：稳定版 / 测试版通道（beta 会拉 GitHub prerelease） */
export type UpdateChannel = 'stable' | 'beta'
const UPDATE_CHANNEL_KEY = 'update:channel'
const UPDATE_MIRROR_ENV = 'LEAF_UPDATE_MIRROR'

/**
 * K-10：国内镜像。必须是 https（localhost/127.0.0.1 允许 http 便于调试）。
 * 返回去掉末尾斜杠的 base URL；未设置或非法时返回 null，走原有 GitHub 源。
 */
function updateMirror(): string | null {
  const raw = process.env[UPDATE_MIRROR_ENV]?.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
    return raw.replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function getUpdateChannel(): UpdateChannel {
  return prefRepository.get(UPDATE_CHANNEL_KEY) === 'beta' ? 'beta' : 'stable'
}

export function setUpdateChannel(channel: unknown): { ok: boolean; error?: string } {
  if (channel !== 'stable' && channel !== 'beta') {
    return { ok: false, error: '无效的更新通道' }
  }
  prefRepository.set(UPDATE_CHANNEL_KEY, channel)
  applyUpdateChannel()
  return { ok: true }
}

/** 切通道后下一次检查立即生效；已下载的旧通道包不自动安装 */
function applyUpdateChannel(): void {
  const beta = getUpdateChannel() === 'beta'
  const mirror = updateMirror()
  if (mirror) {
    autoUpdater.setFeedURL({
      provider: 'generic',
      url: mirror,
      channel: beta ? 'beta' : 'latest'
    })
    autoUpdater.allowPrerelease = beta
    return
  }
  autoUpdater.channel = beta ? 'beta' : 'latest'
  autoUpdater.allowPrerelease = beta
}

type Listener = (e: UpdateEvent) => void

const listeners = new Set<Listener>()
let currentStatus: UpdateStatus = 'idle'
let cachedInfo: UpdateInfo | null = null
let lastError: string | null = null

function broadcast(e: UpdateEvent): void {
  currentStatus = e.status
  if (e.status === 'error') lastError = e.error ?? null
  if (e.status === 'checking') lastError = null
  log.info(
    'autoUpdate',
    `${e.status}${e.version ? ` v${e.version}` : ''}${e.error ? ` err=${e.error}` : ''}`
  )
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('update:event', e)
    }
  }
  for (const l of listeners) l(e)
}

function wireAutoUpdater(): void {
  // 不自动下载 — 用户手动触发更友好
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  applyUpdateChannel()

  autoUpdater.on('checking-for-update', () => broadcast({ status: 'checking' }))
  autoUpdater.on('update-available', (info: UpdateInfo) => {
    cachedInfo = info
    broadcast({
      status: 'available',
      version: info.version,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : null
    })
  })
  autoUpdater.on('update-not-available', () => broadcast({ status: 'not-available' }))
  autoUpdater.on('download-progress', (progress: ProgressInfo) =>
    broadcast({ status: 'downloading', progress })
  )
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    cachedInfo = info
    broadcast({ status: 'downloaded', version: info.version })
  })
  autoUpdater.on('error', (err: Error) => broadcast({ status: 'error', error: err.message }))
}

let wired = false

/** 未配置发布源时的占位 feed（历史 electron-builder 模板 / dev-app-update.yml） */
const PLACEHOLDER_FEED = /https:\/\/(example\.com|your-domain\.com)/i

/**
 * 更新源可用性检查。
 *
 * 不能再用 autoUpdater.getFeedURL()：electron-updater 6 里它固定返回
 * "Deprecated. Do not use it."（恒非空），占位判断会永远失效。改为直接看
 * 打包产物里的 app-update.yml，缺失或仍是 example.com 就提前给出可读错误，
 * 不让用户先吃一次网络请求失败。
 */
function updateSourceProblem(): string | null {
  if (!app.isPackaged) return '开发模式不检查更新（electron-updater 仅在安装包内生效）'
  // K-10：设置国内镜像时不再依赖 app-update.yml 的 GitHub 源
  if (updateMirror()) return null
  const configPath = join(process.resourcesPath, 'app-update.yml')
  if (!existsSync(configPath)) {
    return '当前构建未配置更新源（缺少 app-update.yml），请用 electron-builder 重新打包'
  }
  try {
    if (PLACEHOLDER_FEED.test(readFileSync(configPath, 'utf8'))) {
      return '更新源仍是占位地址（example.com），发布前需替换'
    }
  } catch (e) {
    return `更新配置读取失败：${(e as Error).message}`
  }
  return null
}

/** 在 app.whenReady() 后调一次（确保已 ready） */
export function ensureAutoUpdater(): void {
  if (wired) return
  wired = true
  wireAutoUpdater()
}

/** 下载完成后弹「退出并安装」；菜单/设置页任一入口下载都走这里 */
export async function promptInstall(): Promise<void> {
  const info = cachedInfo
  const options = {
    type: 'info' as const,
    title: '安装更新',
    message: `v${info?.version ?? '新版本'} 下载完成`,
    detail: '退出 Leaf 并安装新版本？',
    buttons: ['退出并安装', '稍后'],
    defaultId: 0,
    cancelId: 1
  }
  const win =
    BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
  const { response } = win
    ? await dialog.showMessageBox(win, options)
    : await dialog.showMessageBox(options)
  if (response !== 0) return

  // K-06：安装前先落一份库备份，坏版本/迁移失败时能回退数据。
  // 备份失败不静默跳过：让用户明确选择“仍安装”还是“先处理备份”。
  // 动态 import：更新通道单测不需要拉起数据库/备份模块。
  const { backupSchedulerService } = await import('./BackupSchedulerService')
  const backup = await backupSchedulerService.runNow().catch((e: Error) => ({
    ok: false,
    error: e.message
  }))
  if (!backup.ok) {
    const warn = {
      type: 'warning' as const,
      title: '安装前备份失败',
      message: '没有完成安装前的数据库备份',
      detail: `${backup.error ?? '未知错误'}\n\n仍要退出并安装吗？安装后旧版本数据可能无法直接回退。`,
      buttons: ['仍安装', '取消'],
      defaultId: 1,
      cancelId: 1
    }
    const r = win ? await dialog.showMessageBox(win, warn) : await dialog.showMessageBox(warn)
    if (r.response !== 0) return
  }
  autoUpdater.quitAndInstall()
}

let installPromptArmed = false

/** 在本轮下载完成时自动弹安装确认；error 时撤销，避免下一轮误弹 */
function armInstallPrompt(): void {
  if (installPromptArmed) return
  installPromptArmed = true
  const off = AutoUpdateService.onEvent(async (e) => {
    if (e.status === 'downloaded') {
      installPromptArmed = false
      off()
      await promptInstall()
    } else if (e.status === 'error') {
      installPromptArmed = false
      off()
    }
  })
}

export const AutoUpdateService = {
  async checkForUpdates(): Promise<UpdateStatus> {
    ensureAutoUpdater()
    if (currentStatus === 'checking') return currentStatus
    const problem = updateSourceProblem()
    if (problem) {
      broadcast({ status: 'error', error: problem })
      return currentStatus
    }
    try {
      applyUpdateChannel()
      await autoUpdater.checkForUpdates()
    } catch (e) {
      // 错误已被 error 事件处理；这里不再 throw
      log.warn('autoUpdate', `checkForUpdates threw: ${(e as Error).message}`)
    }
    return currentStatus
  },

  async downloadUpdate(): Promise<void> {
    ensureAutoUpdater()
    if (currentStatus === 'downloaded') {
      await promptInstall()
      return
    }
    if (currentStatus === 'downloading') return
    if (!cachedInfo) {
      log.warn('autoUpdate', 'downloadUpdate called before checkForUpdates; running check first')
      await this.checkForUpdates()
      if (!cachedInfo) return
    }
    armInstallPrompt()
    try {
      await autoUpdater.downloadUpdate()
    } catch (e) {
      log.warn('autoUpdate', `downloadUpdate threw: ${(e as Error).message}`)
    }
  },

  quitAndInstall(): void {
    ensureAutoUpdater()
    autoUpdater.quitAndInstall()
  },

  promptInstall,

  getStatus(): UpdateStatus {
    return currentStatus
  },

  /** 最近一次 error 事件的文案（菜单/原生反馈用；新一次检查开始时清空） */
  getLastError(): string | null {
    return lastError
  },

  getCachedInfo(): UpdateInfo | null {
    return cachedInfo
  },

  getCurrentVersion(): string {
    return app.getVersion()
  },

  onEvent(cb: Listener): () => void {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }
}
