/**
 * C-09：当前前台应用名（用于剪贴板监听排除）。
 *
 * 只在剪贴板指纹变化时调用，不做常驻轮询；任何平台失败都返回空串 =
 * 不排除，宁可导入也不要因为探测失败把监听变成“永远不工作”。
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

const WIN_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class LeafForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$h = [LeafForeground]::GetForegroundWindow()
$pid = 0
[LeafForeground]::GetWindowThreadProcessId($h, [ref]$pid) | Out-Null
if ($pid -gt 0) { (Get-Process -Id $pid -ErrorAction Stop).ProcessName }
`.trim()

let cache: { at: number; name: string } = { at: 0, name: '' }
const CACHE_MS = 500

/** 归一化：去 .exe、去路径、小写，便于和用户填写的名字比较 */
export function normalizeAppName(raw: string | null | undefined): string {
  if (!raw) return ''
  const base = raw.trim().split(/[\\/]/).pop() ?? ''
  return base
    .replace(/\.exe$/i, '')
    .trim()
    .toLowerCase()
}

/** 支持换行/逗号分隔的应用名清单 */
export function parseExcludedApps(raw: string | null | undefined): string[] {
  if (!raw) return []
  const out = raw
    .split(/[\n,，;；]+/)
    .map(normalizeAppName)
    .filter(Boolean)
  return [...new Set(out)]
}

export function isAppExcluded(
  currentApp: string | null | undefined,
  excluded: readonly string[]
): boolean {
  const current = normalizeAppName(currentApp)
  if (!current) return false
  return excluded.some((item) => normalizeAppName(item) === current)
}

async function probe(): Promise<string> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', WIN_SCRIPT],
        { timeout: 1200, windowsHide: true }
      )
      return normalizeAppName(stdout)
    }
    if (process.platform === 'darwin') {
      const { stdout } = await run(
        'osascript',
        [
          '-e',
          'tell application "System Events" to get name of first application process whose frontmost is true'
        ],
        { timeout: 1200 }
      )
      return normalizeAppName(stdout)
    }
    const { stdout: winId } = await run('xdotool', ['getactivewindow'], { timeout: 800 })
    const { stdout: pid } = await run('xdotool', ['getwindowpid', winId.trim()], { timeout: 800 })
    const { stdout: comm } = await run('ps', ['-p', pid.trim(), '-o', 'comm='], { timeout: 800 })
    return normalizeAppName(comm)
  } catch {
    return ''
  }
}

export async function getForegroundAppName(): Promise<string> {
  const now = Date.now()
  if (now - cache.at < CACHE_MS) return cache.name
  const name = await probe()
  cache = { at: now, name }
  return name
}

/** 仅供测试重置缓存 */
export function resetForegroundAppCache(): void {
  cache = { at: 0, name: '' }
}
