/**
 * Leaf × Frond · 前台窗口快照
 *
 * 启动器胶囊获得焦点后，再查询「当前前台应用」只能查到 Leaf 自己；
 * 菜单栏搜索需要按唤起前的前台应用寻址。因此 showLauncher 在显示窗口前
 * 调用 captureForegroundTarget() 记录一份快照（Windows 顺带记录 HWND）。
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app } from 'electron'
import { isMac, isWin } from '../../../utils/platform'
import type { ForegroundTarget } from '@shared/frond/systemTools'
import { runWinTools } from './win32Tools'

const execFileAsync = promisify(execFile)

let cached: ForegroundTarget | null = null

function decodeB64(value: string): string {
  try {
    return Buffer.from(value, 'base64').toString('utf8')
  } catch {
    return ''
  }
}

function isSelfApp(name: string): boolean {
  const lower = name.toLowerCase().replace(/\.exe$/i, '')
  const exe = app.getPath('exe').split(/[/\\]/).pop()?.toLowerCase() ?? ''
  return (
    lower === 'electron' ||
    lower === 'leaf' ||
    lower === app.getName().toLowerCase() ||
    lower === exe.replace(/\.exe$/i, '')
  )
}

export function getCachedForegroundTarget(): ForegroundTarget | null {
  return cached
}

export function clearCachedForegroundTarget(): void {
  cached = null
}

export async function captureForegroundTarget(): Promise<ForegroundTarget | null> {
  try {
    if (isWin()) {
      const out = (await runWinTools(['fg'], 1500)).trim()
      if (!out) return null
      const [pidRaw, appB64 = '', , handle = ''] = out.split('\t')
      const pid = Number(pidRaw)
      const appName = decodeB64(appB64)
      if (!Number.isInteger(pid) || pid <= 0 || !appName || isSelfApp(appName)) return null
      cached = { pid, appName, ...(handle ? { handle } : {}) }
      return cached
    }
    if (isMac()) {
      const script = [
        'tell application "System Events"',
        '  set p to first application process whose frontmost is true',
        '  return (unix id of p as text) & "\t" & (name of p)',
        'end tell'
      ].join('\n')
      const { stdout } = await execFileAsync('osascript', ['-e', script], {
        timeout: 1500,
        encoding: 'utf8'
      })
      const [pidRaw, ...rest] = String(stdout).trim().split('\t')
      const pid = Number(pidRaw)
      const appName = rest.join('\t').trim()
      if (!Number.isInteger(pid) || pid <= 0 || !appName || isSelfApp(appName)) return null
      cached = { pid, appName }
      return cached
    }
    // Linux：优先 xdotool；Wayland/未安装时静默跳过（菜单栏在 Linux 本身为显式不支持）
    try {
      const { stdout } = await execFileAsync('xdotool', ['getactivewindow'], {
        timeout: 1000,
        encoding: 'utf8'
      })
      const winId = String(stdout).trim()
      if (!winId) return null
      const { stdout: pidOut } = await execFileAsync('xdotool', ['getwindowpid', winId], {
        timeout: 1000,
        encoding: 'utf8'
      })
      const pid = Number(String(pidOut).trim())
      if (!Number.isInteger(pid) || pid <= 0) return null
      cached = { pid, appName: '', handle: winId }
      return cached
    } catch {
      return null
    }
  } catch {
    return null
  }
}
