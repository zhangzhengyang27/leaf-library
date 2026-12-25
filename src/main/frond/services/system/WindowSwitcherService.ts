/**
 * Leaf × Frond · 窗口切换服务
 *
 * - Windows：win32Tools.exe 枚举可见顶层窗口（过滤 DWM cloaked 与空标题）并激活
 * - macOS：System Events AppleScript 枚举与 AXRaise（需辅助功能授权）
 * - Linux：wmctrl -lp 枚举、wmctrl -ia 激活（未安装时明确提示）
 */
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { isMac, isWin } from '../../../utils/platform'
import {
  assignUniqueWindowIds,
  type WindowInfo,
  type WindowListResult
} from '@shared/frond/systemTools'
import { runWinTools } from './win32Tools'

const execFileAsync = promisify(execFile)

function decodeB64(value: string): string {
  try {
    return Buffer.from(value, 'base64').toString('utf8')
  } catch {
    return ''
  }
}

function runOsa(script: string, timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'osascript',
      ['-e', script],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) reject(error)
        else resolve(String(stdout))
      }
    )
  })
}

async function listWindowsMac(): Promise<WindowInfo[]> {
  const script = [
    'tell application "System Events"',
    '  set output to ""',
    '  set AppleScript\'s text item delimiters to ""',
    '  repeat with p in (every process whose visible is true)',
    '    set appName to name of p',
    '    set pidNum to unix id of p',
    '    repeat with w in (every window of p)',
    '      set winTitle to name of w',
    '      if winTitle is not missing value and winTitle is not "" then',
    '        set output to output & appName & character id 0 & pidNum & character id 0 & winTitle & linefeed',
    '      end if',
    '    end repeat',
    '  end repeat',
    '  return output',
    'end tell'
  ].join('\n')
  try {
    const stdout = await runOsa(script)
    const lines = stdout.trim().split('\n').filter(Boolean)
    return assignUniqueWindowIds(
      lines.map((line) => {
        const parts = line.split('\x00')
        return {
          appName: parts[0] ?? '',
          pid: parseInt(parts[1] ?? '0', 10) || 0,
          title: parts.slice(2).join('\x00')
        }
      })
    )
  } catch {
    return []
  }
}

async function activateWindowMac(pid: number, title: string, occurrence = 1): Promise<boolean> {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const script = [
      'tell application "System Events"',
      `  set targetProc to first process whose unix id is ${pid}`,
      '  set frontmost of targetProc to true',
      '  set matchCount to 0',
      '  repeat with w in (every window of targetProc)',
      `    if name of w is "${escapedTitle}" then`,
      '      set matchCount to matchCount + 1',
      `      if matchCount is ${Math.max(1, Math.floor(occurrence))} then`,
      '        perform action "AXRaise" of w',
      '        exit repeat',
      '      end if',
      '    end if',
      '  end repeat',
      'end tell'
    ].join('\n')
    await runOsa(script)
    return true
  } catch {
    return false
  }
}

async function listWindowsLinux(): Promise<WindowListResult> {
  try {
    const { stdout } = await execFileAsync('wmctrl', ['-lp'], {
      timeout: 3000,
      maxBuffer: 2 * 1024 * 1024,
      encoding: 'utf8'
    })
    const rows: Array<{ appName: string; pid: number; title: string; handle: string }> = []
    for (const line of String(stdout).split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      const match = /^(0x[0-9a-fA-F]+)\s+\S+\s+(\d+)\s+\S+\s*(.*)$/.exec(trimmed)
      if (!match) continue
      const handle = match[1]!
      const pid = Number(match[2])
      const title = match[3]!.trim() || '（无标题）'
      if (!Number.isInteger(pid) || pid <= 0) continue
      let appName = ''
      try {
        appName = (await readFile(`/proc/${pid}/comm`, 'utf8')).trim()
      } catch {
        appName = `pid ${pid}`
      }
      rows.push({ appName, pid, title, handle })
    }
    return { ok: true, windows: assignUniqueWindowIds(rows) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const missing = /ENOENT/.test(message)
    return {
      ok: false,
      windows: [],
      reason: missing
        ? '未找到 wmctrl：请安装 wmctrl（X11）或通过发行版包管理器安装后重试；Wayland 需合成器支持窗口枚举。'
        : `读取窗口列表失败：${message}`
    }
  }
}

export async function listWindows(): Promise<WindowListResult> {
  if (isWin()) {
    try {
      const out = await runWinTools(['windows'], 5000)
      const rows: Array<{ appName: string; pid: number; title: string; handle: string }> = []
      for (const line of out.split('\n')) {
        if (!line.trim()) continue
        const [pidRaw, appB64 = '', titleB64 = '', handle = ''] = line.split('\t')
        const pid = Number(pidRaw)
        if (!Number.isInteger(pid) || pid <= 0) continue
        if (pid === process.pid) continue
        rows.push({
          appName: decodeB64(appB64) || '未知应用',
          pid,
          title: decodeB64(titleB64),
          handle
        })
      }
      return { ok: true, windows: assignUniqueWindowIds(rows) }
    } catch (error) {
      return {
        ok: false,
        windows: [],
        reason: `Windows 窗口枚举失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
  }
  if (isMac()) {
    return { ok: true, windows: await listWindowsMac() }
  }
  return listWindowsLinux()
}

export async function activateWindow(
  pid: number,
  title: string,
  occurrence = 1,
  handle?: string
): Promise<boolean> {
  if (!Number.isInteger(pid) || pid <= 0) return false
  const safeOccurrence = Number.isFinite(occurrence) ? Math.max(1, Math.floor(occurrence)) : 1
  if (isWin()) {
    try {
      const out = await runWinTools(
        [
          'activate',
          String(pid),
          Buffer.from(title, 'utf8').toString('base64'),
          String(safeOccurrence),
          handle && /^\d+$/.test(handle) ? handle : '0'
        ],
        4000
      )
      return out.trim() === '1'
    } catch {
      return false
    }
  }
  if (isMac()) return activateWindowMac(pid, title, safeOccurrence)
  if (!handle || !/^0x[0-9a-fA-F]+$/.test(handle)) return false
  try {
    await execFileAsync('wmctrl', ['-ia', handle], { timeout: 3000 })
    return true
  } catch {
    return false
  }
}
