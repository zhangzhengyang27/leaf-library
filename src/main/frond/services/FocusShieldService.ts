/**
 * Leaf × Frond · 专注护盾服务（完整策略）
 *
 * 工作计时进行中轮询前台应用：
 * - 应用屏蔽：进程名片段命中 → 弹出全屏遮罩；配置档位 hide/quit 时在 macOS 真拦截
 * - 网站屏蔽：前台为支持浏览器时检测标签页 URL（仅 macOS）→ 弹出遮罩提醒
 * - 用户切到非屏蔽应用/网站即自动收起遮罩；遮罩内可「放行 60 秒」
 *
 * 平台能力与 Frond 对齐：Windows/Linux 提供应用名检测 + 遮罩提醒；
 * macOS 额外支持网站 URL 检测与 hide/quit 真拦截执行。
 */
import { app, BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { frondPreferencesService } from './FrondPreferencesService'
import { pomodoroRuntimeService } from './PomodoroRuntimeService'
import { hasLinuxX11Session, isLinux, isMac, isWin } from '../../utils/platform'
import { log } from '../../services/LogService'
import {
  DEFAULT_SHIELD_CONFIG,
  SHIELD_POLL_MS,
  SHIELD_TEMP_ALLOW_MS,
  enforcementFor,
  matchesBlocklist,
  matchesWebsiteBlocklist,
  mergeShieldConfig,
  normalizeShieldMode,
  type ShieldConfig,
  type ShieldHitInfo,
  type ShieldMode
} from '@shared/frond/focusShield'
import {
  hideShield,
  isShieldVisible,
  showShield,
  updateShieldInfo
} from '../windows/ShieldWindowManager'

const execFileAsync = promisify(execFile)
const SHIELD_CONFIG_KEY = 'frond.focusShield.config'

const BROWSER_APP_MAP: Record<string, string> = {
  'google chrome': 'Google Chrome',
  safari: 'Safari',
  'microsoft edge': 'Microsoft Edge',
  'brave browser': 'Brave Browser',
  arc: 'Arc',
  vivaldi: 'Vivaldi'
}

/**
 * Windows 前台应用进程名：PowerShell 调 user32!GetForegroundWindow。
 * 使用单行 -TypeDefinition（here-string 结束符必须独占一行，塞进单行会 ParserError），
 * 并把编译产物缓存为临时 DLL，首次约 300ms，之后每次约 200ms。
 */
const WINDOWS_FOREGROUND_SCRIPT = (() => {
  const cs =
    'using System;using System.Runtime.InteropServices;public class LeafShieldFg{' +
    '[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();' +
    '[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr hWnd,out uint lpdwProcessId);}'
  return [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    "$ErrorActionPreference='SilentlyContinue'",
    "$dll=Join-Path $env:TEMP 'leaf-shield-fg-v1.dll'",
    'if(Test-Path $dll){Add-Type -Path $dll}',
    `if(-not ('LeafShieldFg' -as [type])){Add-Type -TypeDefinition '${cs}' -OutputAssembly $dll;if(-not ('LeafShieldFg' -as [type])){Add-Type -TypeDefinition '${cs}'}}`,
    '$h=[LeafShieldFg]::GetForegroundWindow()',
    '$p=0',
    '[LeafShieldFg]::GetWindowThreadProcessId($h,[ref]$p)|Out-Null',
    '[System.Diagnostics.Process]::GetProcessById($p).ProcessName'
  ].join(';')
})()

function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

async function linuxFrontmostAppName(): Promise<string | null> {
  try {
    const { stdout: winOut } = await execFileAsync('xdotool', ['getactivewindow'], {
      timeout: 1500,
      encoding: 'utf8'
    })
    const winId = String(winOut).trim()
    if (!winId) return null
    // 1) 优先 _NET_WM_PID → /proc/<pid>/comm（与配置里的进程名一致）
    try {
      const { stdout: pidOut } = await execFileAsync('xdotool', ['getwindowpid', winId], {
        timeout: 1500,
        encoding: 'utf8'
      })
      const pid = Number(String(pidOut).trim())
      if (Number.isInteger(pid) && pid > 0) {
        try {
          const comm = (await readFile(`/proc/${pid}/comm`, 'utf8')).trim()
          if (comm) return comm
        } catch {
          /* 进程已退出或无法读取时回退窗口属性 */
        }
      }
    } catch {
      /* 部分 X11 应用不设置 _NET_WM_PID（如 xmessage），继续回退 */
    }
    // 2) WM_CLASS（取实例名，通常是可执行文件名）
    try {
      const { stdout: classOut } = await execFileAsync('xprop', ['-id', winId, 'WM_CLASS'], {
        timeout: 1500,
        encoding: 'utf8'
      })
      const match = /=\s*"([^"]+)"/.exec(String(classOut))
      if (match?.[1]) return match[1]
    } catch {
      /* xprop 缺失或窗口无 WM_CLASS */
    }
    // 3) 最后回退窗口标题
    const { stdout: nameOut } = await execFileAsync('xdotool', ['getwindowname', winId], {
      timeout: 1500,
      encoding: 'utf8'
    })
    return String(nameOut).trim() || null
  } catch {
    return null
  }
}

async function frontmostAppName(): Promise<string | null> {
  if (isMac()) {
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        [
          '-e',
          'tell application "System Events" to get name of first application process whose frontmost is true'
        ],
        { timeout: 3000 }
      )
      const name = String(stdout).trim()
      return name || null
    } catch {
      return null
    }
  }
  if (isWin()) {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_FOREGROUND_SCRIPT],
        { timeout: 3000, windowsHide: true }
      )
      const name = String(stdout).trim()
      return name || null
    } catch {
      return null
    }
  }
  if (isLinux()) return linuxFrontmostAppName()
  return null
}

async function getBrowserUrl(appName: string): Promise<string | null> {
  if (!isMac()) return null
  const lower = appName.toLowerCase()
  const browserName = BROWSER_APP_MAP[lower]
  if (!browserName) return null
  try {
    const script =
      lower === 'safari'
        ? 'tell application "Safari" to get URL of front document'
        : `tell application "${browserName}" to get URL of active tab of front window`
    const { stdout } = await execFileAsync('osascript', ['-e', script], { timeout: 3000 })
    const url = String(stdout).trim()
    return url || null
  } catch {
    return null
  }
}

class FocusShieldService {
  private config: ShieldConfig = { ...DEFAULT_SHIELD_CONFIG }
  private focusActive = false
  private timer: ReturnType<typeof setInterval> | null = null
  private polling = false
  private tempAllowUntil = 0
  private current: ShieldHitInfo | null = null
  private hiddenApps = new Set<string>()
  private enforcedApps = new Set<string>()
  private restoring: Promise<void> | null = null
  private quitAfterRestore = false
  private initialized = false
  private unsubscribeRuntime: (() => void) | null = null

  init(): void {
    if (this.initialized) return
    this.initialized = true
    this.config = this.readConfig()
    const snapshot = pomodoroRuntimeService.getSnapshot()
    this.focusActive = snapshot.mode === 'work' && snapshot.status === 'running'
    this.unsubscribeRuntime = pomodoroRuntimeService.onChange((next) => {
      const active = next.mode === 'work' && next.status === 'running'
      this.setActive(active)
    })
    if (!this.timer) {
      this.timer = setInterval(() => void this.poll(), SHIELD_POLL_MS)
    }
    app.on('before-quit', (event) => {
      if (!isMac() || this.hiddenApps.size === 0 || this.quitAfterRestore) return
      event.preventDefault()
      this.quitAfterRestore = true
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, 2500))
      void Promise.race([this.restoreHidden(), timeout]).finally(() => app.quit())
    })
    app.on('will-quit', () => this.dispose())
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.unsubscribeRuntime?.()
    this.unsubscribeRuntime = null
    this.hideShieldIfShown()
    this.current = null
    void this.restoreHidden()
    this.initialized = false
  }

  private readConfig(): ShieldConfig {
    try {
      const raw = frondPreferencesService.getJson<Partial<ShieldConfig>>(SHIELD_CONFIG_KEY, {})
      return mergeShieldConfig(DEFAULT_SHIELD_CONFIG, raw)
    } catch {
      return { ...DEFAULT_SHIELD_CONFIG }
    }
  }

  private writeConfig(patch: unknown): ShieldConfig {
    const next = mergeShieldConfig(this.config, patch)
    frondPreferencesService.setJson(SHIELD_CONFIG_KEY, next)
    return next
  }

  getConfig(): ShieldConfig & {
    supported: boolean
    websiteBlockSupported: boolean
    enforcementSupported: boolean
  } {
    return {
      ...this.config,
      supported: isMac() || isWin() || (isLinux() && hasLinuxX11Session()),
      websiteBlockSupported: isMac(),
      enforcementSupported: isMac()
    }
  }

  setConfig(patch: unknown): ReturnType<FocusShieldService['getConfig']> {
    const raw = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {}
    this.config = this.writeConfig({
      ...(typeof raw.enabled === 'boolean' ? { enabled: raw.enabled } : {}),
      ...(Array.isArray(raw.apps) ? { apps: raw.apps } : {}),
      ...(Array.isArray(raw.websites) ? { websites: raw.websites } : {}),
      ...(raw.mode !== undefined ? { mode: normalizeShieldMode(raw.mode) } : {})
    })
    if (!this.config.enabled) {
      this.hideShieldIfShown()
      this.resetEnforcement()
      void this.restoreHidden()
    } else if (this.focusActive) {
      void this.poll()
    }
    return this.getConfig()
  }

  setActive(active: boolean): void {
    if (this.focusActive === active) return
    this.focusActive = active
    if (!active) {
      this.hideShieldIfShown()
      this.resetEnforcement()
      void this.restoreHidden()
      return
    }
    this.tempAllowUntil = 0
    void this.poll()
  }

  isActive(): boolean {
    return this.focusActive
  }

  getCurrentInfo(): ShieldHitInfo | null {
    return this.current
  }

  private resetEnforcement(): void {
    this.enforcedApps.clear()
  }

  private hideShieldIfShown(): void {
    this.current = null
    if (isShieldVisible()) hideShield()
  }

  private showHit(info: ShieldHitInfo): void {
    this.current = info
    if (isShieldVisible()) updateShieldInfo(info)
    else showShield(info)
  }

  private async poll(): Promise<void> {
    if (this.polling) return
    if (!this.config.enabled || !this.focusActive || Date.now() < this.tempAllowUntil) {
      this.hideShieldIfShown()
      return
    }
    // Linux Wayland 会话没有可靠的前台窗口检测（xdotool 仅走 X11）
    if (isLinux() && !hasLinuxX11Session()) {
      this.hideShieldIfShown()
      return
    }
    // 遮罩自身处于前台时保持现状：遮罩弹出的瞬间它就是前台应用，
    // 照常判定会把刚弹出的遮罩当作「已切走」关掉，形成弹关闪烁循环
    if (isShieldVisible()) {
      try {
        const focused = BrowserWindow.getFocusedWindow()
        const url = focused?.webContents.getURL() ?? ''
        if (url.includes('shield.html')) return
      } catch {
        /* 查询焦点失败时继续正常轮询 */
      }
    }
    this.polling = true
    try {
      const front = await frontmostAppName()
      if (!front) {
        this.hideShieldIfShown()
        return
      }
      const appHit = matchesBlocklist(front, this.config.apps)
      if (appHit) {
        this.showHit({ appName: front, pattern: appHit, kind: 'app' })
        const action = enforcementFor(this.config.mode, 'app')
        if (action !== 'none') void this.enforce(action, front)
        return
      }
      if (this.config.websites.length > 0 && isMac()) {
        const url = await getBrowserUrl(front)
        if (url) {
          const siteHit = matchesWebsiteBlocklist(url, this.config.websites)
          if (siteHit) {
            this.showHit({ appName: front, pattern: siteHit, kind: 'website', url })
            return
          }
        }
      }
      this.hideShieldIfShown()
    } finally {
      this.polling = false
    }
  }

  private async enforce(action: 'hide' | 'quit', processName: string): Promise<void> {
    if (!isMac() || this.enforcedApps.has(processName)) return
    this.enforcedApps.add(processName)
    const escaped = escapeAppleScriptString(processName)
    try {
      if (action === 'hide') {
        await execFileAsync(
          'osascript',
          [
            '-e',
            `tell application "System Events" to set visible of application process "${escaped}" to false`
          ],
          { timeout: 3000 }
        )
        this.hiddenApps.add(processName)
      } else {
        await execFileAsync('osascript', ['-e', `tell application "${escaped}" to quit`], {
          timeout: 3000
        })
      }
    } catch (error) {
      log.warn('focus-shield', '退出/隐藏失败（应用名与 bundle 名不一致等）：遮罩层仍在提醒', error)
    }
  }

  private restoreHidden(): Promise<void> {
    if (this.restoring) return this.restoring
    if (!isMac() || this.hiddenApps.size === 0) return Promise.resolve()
    this.restoring = (async () => {
      for (const name of [...this.hiddenApps]) {
        try {
          await execFileAsync(
            'osascript',
            [
              '-e',
              `tell application "System Events" to set visible of application process "${escapeAppleScriptString(name)}" to true`
            ],
            { timeout: 3000 }
          )
          this.hiddenApps.delete(name)
        } catch {
          // 应用可能已被用户自己退出：忽略
          this.hiddenApps.delete(name)
        }
      }
      this.hiddenApps.clear()
    })().finally(() => {
      this.restoring = null
    })
    return this.restoring
  }

  temporaryAllow(): void {
    this.tempAllowUntil = Date.now() + SHIELD_TEMP_ALLOW_MS
    const currentApp = this.current?.appName
    if (currentApp && this.hiddenApps.has(currentApp)) {
      this.hiddenApps.delete(currentApp)
      this.enforcedApps.delete(currentApp)
      if (isMac()) {
        void execFileAsync(
          'osascript',
          [
            '-e',
            `tell application "System Events" to set visible of application process "${escapeAppleScriptString(currentApp)}" to true`
          ],
          { timeout: 3000 }
        ).catch(() => {})
      }
    }
    this.hideShieldIfShown()
  }
}

export const focusShieldService = new FocusShieldService()

export interface FocusShieldConfigView extends ShieldConfig {
  supported: boolean
  websiteBlockSupported: boolean
  enforcementSupported: boolean
}

export type { ShieldMode }
