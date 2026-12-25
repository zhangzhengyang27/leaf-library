/**
 * Leaf × Frond · 浏览器标签页服务
 *
 * - macOS：AppleScript 读取 Google Chrome / Safari 全部窗口标签并激活
 * - Windows / Linux：通过 Chromium 系浏览器远程调试端口（CDP）读取与激活标签
 *   · 自动发现各浏览器用户数据目录下的 DevToolsActivePort
 *   · 回退探测常用端口 9222 / 9223
 *   · 未开启远程调试时返回 supported=false + 明确的启动方式提示，不静默假装支持
 */
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isMac, isWin } from '../../../utils/platform'
import {
  browserKindFromVersion,
  parseAppleScriptTabs,
  parseCdpTabId,
  parseCdpTargets,
  type BrowserTab,
  type BrowserTabsResult,
  type BrowserTabKind
} from '@shared/frond/systemTools'

function runAppleScript(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', script], { encoding: 'utf8', timeout: 5000 }, (err, stdout) => {
      if (err) reject(err)
      else resolve(String(stdout).trim())
    })
  })
}

/** macOS：Google Chrome 所有窗口标签（未运行时不拉起浏览器） */
async function getChromeTabsMac(): Promise<BrowserTab[]> {
  const script = `
    if application "Google Chrome" is not running then return ""
    tell application "Google Chrome"
      set output to ""
      set windowIndex to 0
      repeat with w in windows
        set windowIndex to windowIndex + 1
        set tabIndex to 0
        repeat with t in tabs of w
          set tabIndex to tabIndex + 1
          set output to output & windowIndex & "||" & tabIndex & "||" & (title of t) & "||" & (URL of t) & "\n"
        end repeat
      end repeat
      return output
    end tell
  `
  try {
    return parseAppleScriptTabs(await runAppleScript(script), 'chrome')
  } catch {
    return []
  }
}

/** macOS：Safari 所有窗口标签（未运行时不拉起浏览器） */
async function getSafariTabsMac(): Promise<BrowserTab[]> {
  const script = `
    if application "Safari" is not running then return ""
    tell application "Safari"
      set output to ""
      set windowIndex to 0
      repeat with w in windows
        set windowIndex to windowIndex + 1
        set tabIndex to 0
        repeat with t in tabs of w
          set tabIndex to tabIndex + 1
          set output to output & windowIndex & "||" & tabIndex & "||" & (name of t) & "||" & (URL of t) & "\n"
        end repeat
      end repeat
      return output
    end tell
  `
  try {
    return parseAppleScriptTabs(await runAppleScript(script), 'safari')
  } catch {
    return []
  }
}

async function activateMacTab(tab: BrowserTab): Promise<boolean> {
  if (
    !Number.isInteger(tab.windowId) ||
    !Number.isInteger(tab.tabIndex) ||
    tab.windowId < 1 ||
    tab.tabIndex < 1
  ) {
    return false
  }
  const script =
    tab.browser === 'safari'
      ? `
    tell application "Safari"
      activate
      set index of window ${tab.windowId} to 1
      set current tab of window ${tab.windowId} to tab ${tab.tabIndex} of window ${tab.windowId}
    end tell
  `
      : `
    tell application "Google Chrome"
      activate
      set index of window ${tab.windowId} to 1
      set active tab index of window ${tab.windowId} to ${tab.tabIndex}
    end tell
  `
  try {
    await runAppleScript(script)
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Windows / Linux：Chromium 远程调试（CDP）
// ---------------------------------------------------------------------------

function devToolsActivePortCandidates(): Array<{ browser: BrowserTabKind; path: string }> {
  const home = homedir()
  if (isWin()) {
    const local = process.env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
    return [
      {
        browser: 'chrome',
        path: join(local, 'Google', 'Chrome', 'User Data', 'DevToolsActivePort')
      },
      {
        browser: 'edge',
        path: join(local, 'Microsoft', 'Edge', 'User Data', 'DevToolsActivePort')
      },
      {
        browser: 'brave',
        path: join(local, 'BraveSoftware', 'Brave-Browser', 'User Data', 'DevToolsActivePort')
      },
      { browser: 'chromium', path: join(local, 'Chromium', 'User Data', 'DevToolsActivePort') }
    ]
  }
  const config = process.env['XDG_CONFIG_HOME'] ?? join(home, '.config')
  return [
    { browser: 'chrome', path: join(config, 'google-chrome', 'DevToolsActivePort') },
    { browser: 'edge', path: join(config, 'microsoft-edge', 'DevToolsActivePort') },
    {
      browser: 'brave',
      path: join(config, 'BraveSoftware', 'Brave-Browser', 'DevToolsActivePort')
    },
    { browser: 'chromium', path: join(config, 'chromium', 'DevToolsActivePort') }
  ]
}

interface HttpResponse {
  status: number
  body: string
}

function httpRequest(port: number, path: string, timeoutMs = 500): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path,
        timeout: timeoutMs,
        headers: { Accept: 'application/json' }
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          if (body.length < 2 * 1024 * 1024) body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      }
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}

async function discoverCdpPorts(): Promise<Array<{ port: number; hint: BrowserTabKind }>> {
  const found: Array<{ port: number; hint: BrowserTabKind }> = []
  const seen = new Set<number>()
  for (const candidate of devToolsActivePortCandidates()) {
    try {
      const raw = await readFile(candidate.path, 'utf8')
      const port = Number(raw.split(/\r?\n/)[0]?.trim())
      if (Number.isInteger(port) && port > 0 && port <= 65535 && !seen.has(port)) {
        seen.add(port)
        found.push({ port, hint: candidate.browser })
      }
    } catch {
      /* 浏览器未运行或未开启远程调试 */
    }
  }
  if (found.length === 0) {
    for (const port of [9222, 9223]) {
      try {
        const res = await httpRequest(port, '/json/version', 350)
        if (res.status === 200 && res.body.trim().startsWith('{')) {
          seen.add(port)
          found.push({ port, hint: 'chrome' })
        }
      } catch {
        /* 端口未监听 */
      }
    }
  }
  return found
}

async function listCdpTabs(): Promise<{ tabs: BrowserTab[]; probed: boolean }> {
  const ports = await discoverCdpPorts()
  if (ports.length === 0) return { tabs: [], probed: false }
  const tabs: BrowserTab[] = []
  await Promise.all(
    ports.map(async ({ port, hint }) => {
      try {
        const ver = await httpRequest(port, '/json/version', 500)
        let browser: BrowserTabKind = hint
        try {
          browser = browserKindFromVersion(JSON.parse(ver.body))
        } catch {
          /* 用目录提示兜底 */
        }
        const list = await httpRequest(port, '/json/list', 600)
        tabs.push(...parseCdpTargets(JSON.parse(list.body), port, browser))
      } catch {
        /* 单个端口失败不影响其它浏览器 */
      }
    })
  )
  // 按端口与目标顺序稳定排序
  tabs.sort(
    (a, b) =>
      (a.debugPort ?? 0) - (b.debugPort ?? 0) || (a.targetId ?? '').localeCompare(b.targetId ?? '')
  )
  return { tabs, probed: true }
}

async function activateCdpTab(tab: BrowserTab): Promise<boolean> {
  const target = parseCdpTabId(tab)
  if (!target) return false
  try {
    const res = await httpRequest(target.port, `/json/activate/${target.targetId}`, 1200)
    return res.status >= 200 && res.status < 300
  } catch {
    return false
  }
}

/** 列出 Chrome / Safari 全部标签（供其它主进程模块复用；失败返回空） */
export async function listAllBrowserTabs(): Promise<BrowserTab[]> {
  if (isMac()) {
    const [chromeTabs, safariTabs] = await Promise.all([getChromeTabsMac(), getSafariTabsMac()])
    return [...chromeTabs, ...safariTabs]
  }
  return (await listCdpTabs()).tabs
}

export async function listBrowserTabs(): Promise<BrowserTabsResult> {
  if (isMac()) {
    return { supported: true, tabs: await listAllBrowserTabs() }
  }
  const { tabs, probed } = await listCdpTabs()
  if (!probed) {
    return {
      supported: false,
      tabs: [],
      reason:
        '未发现浏览器远程调试端口。请用 `--remote-debugging-port=9222` 启动 Chrome / Edge / Brave 后重试（macOS 可直接读取 Chrome / Safari，无需此参数）。'
    }
  }
  return { supported: true, tabs }
}

export async function activateBrowserTab(tab: BrowserTab): Promise<boolean> {
  if (isMac() && !tab.targetId && (tab.browser === 'chrome' || tab.browser === 'safari')) {
    return activateMacTab(tab)
  }
  return activateCdpTab(tab)
}
