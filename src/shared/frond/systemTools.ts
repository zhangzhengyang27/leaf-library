/**
 * Leaf × Frond · 系统工具共享类型与纯逻辑
 *
 * 覆盖启动器内联页：浏览器标签页、窗口切换、进程管理、菜单栏搜索、回收站。
 * 纯逻辑集中在 shared（可被单测直接引用），平台 I/O 在主进程 SystemToolsService。
 */
export type BrowserTabKind = 'chrome' | 'edge' | 'brave' | 'chromium' | 'safari'

export interface BrowserTab {
  id: string
  browser: BrowserTabKind
  title: string
  url: string
  /** AppleScript 寻址用（macOS）；CDP 激活时为 0 */
  windowId: number
  /** AppleScript 寻址用（macOS）；CDP 激活时为目标序号 */
  tabIndex: number
  /** CDP（Windows/Linux 远程调试）端口与 targetId；AppleScript 模式缺省 */
  debugPort?: number
  targetId?: string
}

export interface BrowserTabsResult {
  supported: boolean
  tabs: BrowserTab[]
  reason?: string
}

export interface WindowInfo {
  id: string
  appName: string
  title: string
  pid: number
  /** 同 pid + 同标题的第 N 个窗口（从 1 开始） */
  occurrence?: number
  /** 平台窗口句柄（Windows HWND / Linux X11 window id）；仅内部/激活使用 */
  handle?: string
}

export interface WindowListResult {
  ok: boolean
  windows: WindowInfo[]
  reason?: string
}

export interface ProcessInfo {
  pid: number
  cpu: number
  mem: number
  command: string
  displayName: string
  /** 核心系统进程 / Leaf 自身，UI 禁用结束按钮（服务端仍二次校验） */
  protected?: boolean
}

export interface ProcessKillResult {
  success: boolean
  error?: string
}

export interface MenuBarItem {
  segments: string[]
  title: string
  pathLabel: string
}

export interface MenuBarListResult {
  ok: boolean
  app: string | null
  items: MenuBarItem[]
  reason?: string
}

export interface MenuBarTriggerResult {
  ok: boolean
  error?: string
}

export interface TrashItem {
  name: string
  path: string
  size: number
  deletedAt?: number
  type: 'file' | 'folder'
}

export interface ForegroundTarget {
  pid: number
  appName: string
  /** Windows 菜单栏寻址用的顶层窗口句柄 */
  handle?: string
}

/** 给同一 pid + 标题的重复窗口生成稳定唯一 id 与 occurrence */
export function assignUniqueWindowIds(
  rows: Array<{ appName: string; pid: number; title: string; handle?: string }>
): WindowInfo[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const base = `${r.appName}-${r.pid}-${r.title}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return {
      id: n === 1 ? base : `${base}#${n}`,
      appName: r.appName,
      title: r.title,
      pid: r.pid,
      occurrence: n,
      ...(r.handle ? { handle: r.handle } : {})
    }
  })
}

/**
 * 解析 ps 定宽输出：前三列 pid/cpu/mem，其余（可能含空格）是命令路径。
 * macOS/Linux 的 `ps -axo pid=,pcpu=,pmem=,comm=` 共用。
 */
export function parsePsOutput(out: string): ProcessInfo[] {
  const rows: ProcessInfo[] = []
  for (const line of out.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const m = trimmed.match(/^(\d+)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(.+)$/)
    if (!m) continue
    const pid = Number(m[1])
    const cpu = Number(m[2])
    const mem = Number(m[3])
    if (!Number.isFinite(pid) || !Number.isFinite(cpu) || !Number.isFinite(mem)) continue
    const command = m[4]!.trim()
    if (!command) continue
    rows.push({ pid, cpu, mem, command, displayName: deriveDisplayName(command) })
  }
  return rows.sort((a, b) => b.cpu - a.cpu)
}

/** .app bundle 取 bundle 名；Windows 路径去掉 .exe；其余取 basename */
export function deriveDisplayName(command: string): string {
  const appBundle = command.match(/\/([^/]+)\.app\//)
  if (appBundle) return appBundle[1]!
  const base = command.split(/[/\\]/).pop() ?? command
  return base.replace(/\.exe$/i, '') || command
}

/** 解析 Windows PowerShell 进程列表 JSON（单对象或数组），过滤畸形项并按 CPU 降序 */
export function parseWindowsProcessJson(json: string): ProcessInfo[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(json.trim() || '[]')
  } catch {
    return []
  }
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
  const rows: ProcessInfo[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const pid = Number(r.pid)
    const cpu = Number(r.cpu)
    const mem = Number(r.mem)
    if (!Number.isInteger(pid) || pid <= 0) continue
    const displayName = typeof r.displayName === 'string' ? r.displayName.trim() : ''
    const command =
      typeof r.command === 'string' && r.command.trim() ? r.command.trim() : displayName
    if (!displayName && !command) continue
    rows.push({
      pid,
      cpu: Number.isFinite(cpu) ? Math.max(0, Math.min(100, cpu)) : 0,
      mem: Number.isFinite(mem) ? Math.max(0, Math.min(100, mem)) : 0,
      command: command || displayName,
      displayName: displayName || deriveDisplayName(command)
    })
  }
  return rows.sort((a, b) => b.cpu - a.cpu || b.mem - a.mem)
}

/** 杀掉会导致会话/系统不可用的核心进程（kill 前 fail-closed） */
const PROTECTED_NAMES: ReadonlySet<string> = new Set([
  // macOS
  'kernel_task',
  'launchd',
  'WindowServer',
  'loginwindow',
  'SystemUIServer',
  'ControlCenter',
  'Dock',
  'Finder',
  'Spotlight',
  // Windows 核心进程
  'System',
  'Idle',
  'csrss',
  'wininit',
  'winlogon',
  'services',
  'lsass',
  'smss',
  'dwm',
  'fontdrvhost',
  'sihost',
  'taskhostw',
  'ctfmon',
  // Linux 桌面会话
  'systemd',
  'init',
  'kthreadd',
  'Xorg',
  'Xwayland',
  'gnome-shell',
  'plasmashell',
  'kwin_x11',
  'kwin_wayland',
  // 应用自身
  'Frond',
  'Leaf',
  'Electron'
])

/** 是否拒绝 kill：pid≤1、自身进程、自身可执行目录前缀、核心系统进程名 */
export function isProtectedProcess(
  row: Pick<ProcessInfo, 'pid' | 'displayName' | 'command'>,
  ownPid: number,
  ownExecDir: string
): boolean {
  if (row.pid <= 1 || row.pid === ownPid) return true
  if (ownExecDir && row.command.toLowerCase().startsWith(ownExecDir.toLowerCase())) return true
  const name = row.displayName.replace(/\.exe$/i, '').toLowerCase()
  for (const p of PROTECTED_NAMES) {
    if (p.toLowerCase() === name) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// 菜单栏搜索（macOS 脚本构造与输出解析；Windows 经典 Win32 菜单共用解析）
// ---------------------------------------------------------------------------

const MENU_SEP = '\t'

/** 解析 osascript / Win32 菜单列表：每行 `app\tseg1\t…\tsegN\titemTitle` */
export function parseMenuBarListing(out: string): MenuBarItem[] {
  const items: MenuBarItem[] = []
  for (const line of out.split('\n')) {
    if (!line.trim()) continue
    const cols = line.split(MENU_SEP)
    if (cols.length < 2) continue
    const title = cols[cols.length - 1]!.trim()
    const segments = cols.slice(1, -1).map((s) => s.trim())
    if (!title || segments.some((s) => !s)) continue
    items.push({ segments, title, pathLabel: pathLabel(segments) })
  }
  return items
}

/** 展示用路径标签：段间用 › 连接 */
export function pathLabel(segments: string[]): string {
  return segments.join(' › ')
}

/** AppleScript 字符串字面量转义：反斜杠与双引号 */
export function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/** 构造 macOS 点击脚本（按 targetPid 寻址，避免胶囊聚焦时查到 Leaf 自己） */
export function buildMenuClickScript(
  segments: string[],
  title: string,
  targetPid?: number
): string {
  let target = `menu bar item "${escapeAppleScriptString(segments[0] ?? '')}"`
  for (let i = 1; i < segments.length; i++) {
    target = `menu item "${escapeAppleScriptString(segments[i]!)}" of menu 1 of ${target}`
  }
  const locate =
    typeof targetPid === 'number' && Number.isInteger(targetPid)
      ? `first application process whose unix id is ${targetPid}`
      : 'first application process whose frontmost is true'
  return [
    'tell application "System Events"',
    `  tell (${locate})`,
    `    click menu item "${escapeAppleScriptString(title)}" of menu 1 of ${target}`,
    '  end tell',
    'end tell'
  ].join('\n')
}

/** 构造 macOS 菜单遍历脚本（含基础 AppleScript 辅助函数） */
export function buildMenuListScript(maxDepth: number, targetPid?: number): string {
  const locateStatement =
    typeof targetPid === 'number' && Number.isInteger(targetPid)
      ? `set fps to first application process whose unix id is ${targetPid}`
      : 'set fps to first application process whose frontmost is true'
  return `
on joinList(lst, delim)
  set d to text item delimiters
  set text item delimiters to delim
  set r to lst as text
  set text item delimiters to d
  return r
end joinList

on scrub(s)
  set d to text item delimiters
  set text item delimiters to tab
  set parts to text items of s
  set text item delimiters to " "
  set r to parts as text
  set text item delimiters to d
  return r
end scrub

on lineFor(appName, prefix, n)
  return my joinList({appName} & prefix & {n}, tab)
end lineFor

on walk(mi, prefix, depth, maxDepth, appName)
  set n to ""
  set hasSub to false
  set children to {}
  tell application "System Events"
    set n to name of mi
    if n is missing value then return ""
    set n to my scrub(n)
    set hasSub to (count of menus of mi) > 0
    if hasSub and depth < maxDepth then
      set children to menu items of menu 1 of mi
    end if
  end tell
  if hasSub and depth < maxDepth then
    set acc to ""
    repeat with c in children
      set acc to acc & my walk(c, prefix & {n}, depth + 1, maxDepth, appName) & linefeed
    end repeat
    return acc
  end if
  return my lineFor(appName, prefix, n)
end walk

on listMenuBar(maxDepth)
  set big to ""
  tell application "System Events"
    ${locateStatement}
    set appName to name of fps
    repeat with mbi in menu bar items of menu bar 1 of fps
      set big to big & my walk(mbi, {}, 0, maxDepth, appName) & linefeed
    end repeat
  end tell
  return big
end listMenuBar

return listMenuBar(${maxDepth})
`
}

// ---------------------------------------------------------------------------
// 浏览器标签（CDP 远程调试）纯逻辑
// ---------------------------------------------------------------------------

export function browserKindFromVersion(info: unknown): BrowserTabKind {
  const raw = info && typeof info === 'object' ? (info as Record<string, unknown>) : {}
  const text = `${String(raw.Browser ?? '')} ${String(raw['User-Agent'] ?? '')}`.toLowerCase()
  if (text.includes('edg/') || text.includes('edge/')) return 'edge'
  if (text.includes('brave')) return 'brave'
  return 'chrome'
}

/** 解析 CDP /json/list 的页面目标列表（仅 type=page 且有 id） */
export function parseCdpTargets(
  json: unknown,
  port: number,
  browser: BrowserTabKind
): BrowserTab[] {
  if (!Array.isArray(json)) return []
  const tabs: BrowserTab[] = []
  let index = 0
  for (const raw of json) {
    if (!raw || typeof raw !== 'object') continue
    const t = raw as Record<string, unknown>
    if (t.type !== 'page') continue
    const targetId = typeof t.id === 'string' ? t.id : ''
    if (!targetId) continue
    index += 1
    tabs.push({
      id: `cdp:${port}:${targetId}`,
      browser,
      title: typeof t.title === 'string' ? t.title : '',
      url: typeof t.url === 'string' ? t.url : '',
      windowId: 0,
      tabIndex: index,
      debugPort: port,
      targetId
    })
  }
  return tabs
}

/** 解析 macOS AppleScript 标签输出（windowIndex||tabIndex||title||url） */
export function parseAppleScriptTabs(output: string, browser: 'chrome' | 'safari'): BrowserTab[] {
  return output
    .split('\n')
    .filter((l) => l.trim())
    .map((line) => {
      const parts = line.split('||')
      const windowId = parseInt(parts[0] ?? '', 10) || 1
      const tabIndex = parseInt(parts[1] ?? '', 10) || 1
      return {
        id: `${browser}:${windowId}:${tabIndex}`,
        browser,
        title: parts[2] ?? '',
        url: parts[3] ?? '',
        windowId,
        tabIndex
      }
    })
}

/** 校验 CDP 激活目标参数（端口与 targetId 白名单防止拼 URL 注入） */
export function parseCdpTabId(
  tab: Pick<BrowserTab, 'id' | 'debugPort' | 'targetId'>
): { port: number; targetId: string } | null {
  let port = tab.debugPort
  let targetId = tab.targetId
  if (!port || !targetId) {
    const m = /^cdp:(\d+):([A-Za-z0-9_-]+)$/.exec(tab.id)
    if (!m) return null
    port = Number(m[1])
    targetId = m[2]
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  if (!targetId || !/^[A-Za-z0-9_-]{1,128}$/.test(targetId)) return null
  return { port, targetId }
}

// ---------------------------------------------------------------------------
// Linux 回收站（freedesktop.org trash spec）纯逻辑
// ---------------------------------------------------------------------------

export interface TrashInfoRecord {
  originalPath: string
  deletedAt?: number
}

/** 解析 .trashinfo 文件内容（Path= 为 URL 编码的绝对路径，DeletionDate= 本地 ISO 时间） */
export function parseTrashInfo(content: string): TrashInfoRecord | null {
  let rawPath = ''
  let rawDate = ''
  for (const line of content.split(/\r?\n/)) {
    if (line.startsWith('Path=')) rawPath = line.slice(5).trim()
    else if (line.startsWith('DeletionDate=')) rawDate = line.slice(13).trim()
  }
  if (!rawPath) return null
  let originalPath: string
  try {
    originalPath = decodeURIComponent(rawPath)
  } catch {
    originalPath = rawPath
  }
  if (!originalPath.startsWith('/')) return null
  const t = rawDate ? Date.parse(rawDate) : NaN
  return {
    originalPath,
    ...(Number.isFinite(t) ? { deletedAt: t } : {})
  }
}
