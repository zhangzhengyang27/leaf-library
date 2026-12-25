/**
 * Leaf × Frond · 菜单栏搜索服务
 *
 * - macOS：System Events 遍历前台应用菜单栏（按唤起启动器前的 pid 寻址）
 * - Windows：读取唤起前前台窗口的经典 Win32 菜单（GetMenu/GetMenuString），
 *   触发时向目标窗口 PostMessage WM_COMMAND；无原生菜单的应用（Chrome/VS Code 等）返回空列表
 * - Linux：依赖桌面全局菜单/AT-SPI，当前返回明确不支持原因（不静默空实现）
 */
import { execFile } from 'node:child_process'
import { isMac, isWin } from '../../../utils/platform'
import {
  buildMenuClickScript,
  buildMenuListScript,
  parseMenuBarListing,
  type MenuBarListResult,
  type MenuBarTriggerResult
} from '@shared/frond/systemTools'
import { getCachedForegroundTarget } from './ForegroundTracker'
import { runWinTools } from './win32Tools'

const CACHE_TTL_MS = 15_000

interface MenuCache {
  key: string
  capturedAt: number
  result: MenuBarListResult
}

let cache: MenuCache | null = null

function runOsa(script: string, timeoutMs = 12_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'osascript',
      ['-e', script],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout) => {
        if (error) reject(error)
        else resolve(String(stdout))
      }
    )
  })
}

function targetKey(): string {
  const target = getCachedForegroundTarget()
  if (!target) return 'none'
  return target.handle ? `hwnd:${target.handle}` : `pid:${target.pid}`
}

async function listMenuMac(): Promise<MenuBarListResult> {
  const target = getCachedForegroundTarget()
  const script = buildMenuListScript(3, target?.pid)
  try {
    const stdout = await runOsa(script)
    const trimmed = String(stdout).trim()
    // 首列格式：appName \t seg1 \t ... \t itemTitle
    let app: string | null = target?.appName ?? null
    for (const line of trimmed.split('\n')) {
      const cols = line.split('\t')
      if (cols.length >= 2 && cols[0]?.trim()) {
        app = cols[0].trim()
        break
      }
    }
    return { ok: true, app, items: parseMenuBarListing(trimmed) }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    const denied = /not allowed|assistive access|1002|1743/i.test(msg)
    return {
      ok: false,
      app: target?.appName ?? null,
      items: [],
      reason: denied
        ? '需要「辅助功能」授权：请在 系统设置 › 隐私与安全性 › 辅助功能 中允许 Leaf。'
        : `读取菜单栏失败：${msg.split('\n')[0]}`
    }
  }
}

async function listMenuWindows(): Promise<MenuBarListResult> {
  const target = getCachedForegroundTarget()
  if (!target?.handle) {
    return {
      ok: false,
      app: null,
      items: [],
      reason: '未捕获到唤起启动器前的前台窗口，请重新唤起启动器后再打开菜单栏搜索。'
    }
  }
  try {
    const out = await runWinTools(['menus', target.handle], 5000)
    const items = parseMenuBarListing(out)
    return { ok: true, app: target.appName || null, items }
  } catch (error) {
    return {
      ok: false,
      app: target.appName || null,
      items: [],
      reason: `读取窗口菜单失败：${error instanceof Error ? error.message : String(error)}`
    }
  }
}

export async function listMenuBar(): Promise<MenuBarListResult> {
  if (!isMac() && !isWin()) {
    return {
      ok: false,
      app: null,
      items: [],
      reason:
        'Linux 菜单栏搜索依赖桌面环境全局菜单（AT-SPI/Registrar），当前版本暂未支持；窗口切换、进程管理与回收站可用。'
    }
  }
  const key = targetKey()
  if (cache && cache.key === key && Date.now() - cache.capturedAt < CACHE_TTL_MS) {
    return cache.result
  }
  const result = isMac() ? await listMenuMac() : await listMenuWindows()
  cache = { key, capturedAt: Date.now(), result }
  return result
}

function validMenuTarget(
  segments: unknown,
  title: unknown
): { segments: string[]; title: string } | null {
  if (!Array.isArray(segments) || typeof title !== 'string') return null
  if (segments.length < 1 || segments.length > 3) return null
  if (!title.trim() || title.length > 300) return null
  const out: string[] = []
  for (const seg of segments) {
    if (typeof seg !== 'string' || !seg.trim() || seg.length > 200) return null
    out.push(seg)
  }
  return { segments: out, title }
}

export async function triggerMenuBar(
  segments: unknown,
  title: unknown
): Promise<MenuBarTriggerResult> {
  const target = validMenuTarget(segments, title)
  if (!target) return { ok: false, error: '无效的菜单项参数' }
  if (isMac()) {
    const cachedTarget = getCachedForegroundTarget()
    try {
      const script = buildMenuClickScript(target.segments, target.title, cachedTarget?.pid)
      await runOsa(script, 10_000)
      cache = null
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: `触发菜单失败：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`
      }
    }
  }
  if (isWin()) {
    const cachedTarget = getCachedForegroundTarget()
    if (!cachedTarget?.handle) return { ok: false, error: '未捕获到目标窗口，请重新唤起启动器' }
    try {
      const out = await runWinTools(
        [
          'trigger',
          cachedTarget.handle,
          Buffer.from(target.title, 'utf8').toString('base64'),
          Buffer.from(target.segments.join('\n'), 'utf8').toString('base64')
        ],
        4000
      )
      if (out.trim() === '1') {
        cache = null
        return { ok: true }
      }
      return { ok: false, error: '目标窗口不提供该经典菜单命令或菜单已变化' }
    } catch (error) {
      return {
        ok: false,
        error: `触发菜单失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
  }
  return { ok: false, error: 'Linux 菜单栏搜索暂未支持' }
}
