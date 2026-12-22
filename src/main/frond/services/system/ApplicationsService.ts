import { app, nativeImage, shell } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import {
  APP_ICON_SIZE,
  dedupeAppEntries,
  desktopEntryToApp,
  isLaunchableAppPath,
  isNoiseAppName,
  parseDesktopFile,
  sanitizeAppEntries,
  type AppEntry
} from '@shared/frond/applications'

/**
 * 三平台应用目录扫描 / 图标 / 磁盘缓存（stale-while-revalidate）与启动。
 * 扫描结果缓存到 userData/applications-cache-v1.json；过期后先回旧数据再后台刷新。
 */
const CACHE_VERSION = 1
const CACHE_TTL = 24 * 60 * 60 * 1000
const CACHE_FILE = 'applications-cache-v1.json'
const ICON_CONCURRENCY = 8

interface ApplicationsCache {
  applications: AppEntry[]
  timestamp: number
}

let applicationsCache: ApplicationsCache | null = null
let diskCacheLoaded = false
let inflightScan: Promise<AppEntry[]> | null = null
const iconCache = new Map<string, string | undefined>()

function cacheFilePath(): string | null {
  try {
    return join(app.getPath('userData'), CACHE_FILE)
  } catch {
    return null
  }
}

function loadDiskCacheOnce(): void {
  if (diskCacheLoaded) return
  diskCacheLoaded = true
  const p = cacheFilePath()
  if (!p || !existsSync(p)) return
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
    if (!raw || raw.version !== CACHE_VERSION) return
    if (typeof raw.timestamp !== 'number' || !Number.isFinite(raw.timestamp)) return
    const applications = sanitizeAppEntries(raw.applications)
    if (applications.length === 0) return
    if (applicationsCache === null) {
      applicationsCache = { applications, timestamp: raw.timestamp }
    }
  } catch {
    // 缓存损坏静默忽略，回退到实时扫描
  }
}

function setApplicationsCache(applications: AppEntry[], timestamp = Date.now()): void {
  applicationsCache = { applications, timestamp }
  const p = cacheFilePath()
  if (!p) return
  try {
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, JSON.stringify({ version: CACHE_VERSION, timestamp, applications }), 'utf8')
  } catch {
    // 落盘失败只影响下次冷启动（回退同步扫描），不影响本次
  }
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

// ── macOS ──

const MAC_SCAN_DIRS = [
  '/Applications',
  '/System/Applications',
  '/System/Applications/Utilities',
  join(homedir(), 'Applications')
]

function readMacPlistName(appPath: string): string | undefined {
  try {
    const content = readFileSync(join(appPath, 'Contents', 'Info.plist'), 'utf8')
    if (content.startsWith('bplist')) return undefined
    for (const key of ['CFBundleDisplayName', 'CFBundleName']) {
      const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(content)
      if (m?.[1]) return decodeXmlEntities(m[1].trim())
    }
  } catch {
    // 读取失败回退到文件名
  }
  return undefined
}

function walkMacApps(dir: string, depth: number, out: AppEntry[]): void {
  if (depth > 1) return
  let items: string[]
  try {
    items = readdirSync(dir)
  } catch {
    return
  }
  for (const item of items) {
    const p = join(dir, item)
    if (item.endsWith('.app')) {
      const fallback = item.slice(0, -4)
      const name = readMacPlistName(p) || fallback
      out.push({
        name,
        path: p,
        ...(name !== fallback ? { aliases: [fallback] } : {})
      })
      continue
    }
    if (depth < 1) walkMacApps(p, depth + 1, out)
  }
}

function listMacApps(): AppEntry[] {
  const out: AppEntry[] = []
  for (const dir of MAC_SCAN_DIRS) walkMacApps(dir, 0, out)
  return out
}

// ── Windows ──

function listWindowsApps(): AppEntry[] {
  const entries: AppEntry[] = []
  const seen = new Set<string>()
  const pushEntry = (name: string, p: string): void => {
    if (isNoiseAppName(name) || !p || seen.has(p.toLowerCase())) return
    seen.add(p.toLowerCase())
    entries.push({ name, path: p })
  }

  const startMenuDirs = [
    process.env.APPDATA
      ? join(process.env.APPDATA, 'Microsoft\\Windows\\Start Menu\\Programs')
      : '',
    process.env.ProgramData
      ? join(process.env.ProgramData, 'Microsoft\\Windows\\Start Menu\\Programs')
      : ''
  ].filter(Boolean)

  const walk = (dir: string, depth: number): void => {
    if (depth > 3) return
    let dirents: Dirent[]
    try {
      dirents = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of dirents) {
      const p = join(dir, d.name)
      if (d.isDirectory()) {
        walk(p, depth + 1)
        continue
      }
      if (/\.(lnk|exe)$/i.test(d.name)) {
        pushEntry(d.name.replace(/\.(lnk|exe)$/i, ''), p)
      }
    }
  }
  for (const dir of startMenuDirs) walk(dir, 0)

  for (const basePath of ['C:\\Program Files', 'C:\\Program Files (x86)']) {
    let dirents: Dirent[]
    try {
      dirents = readdirSync(basePath, { withFileTypes: true })
    } catch {
      continue
    }
    for (const d of dirents) {
      const p = join(basePath, d.name)
      try {
        if (!d.isDirectory()) {
          if (/\.(exe|lnk)$/i.test(d.name)) {
            pushEntry(d.name.replace(/\.(exe|lnk)$/i, ''), p)
          }
          continue
        }
        const exe = readdirSync(p).find((f) => /\.exe$/i.test(f) && !isNoiseAppName(f))
        if (exe) pushEntry(d.name, join(p, exe))
      } catch {
        continue
      }
    }
  }
  return entries
}

// ── Linux ──

function listLinuxApps(): Promise<AppEntry[]> {
  const entries: AppEntry[] = []
  const iconHints = new Map<string, string>()
  const seen = new Set<string>()
  const dirs = [
    '/usr/share/applications',
    '/usr/local/share/applications',
    join(homedir(), '.local/share/applications')
  ]
  for (const dir of dirs) {
    let items: string[]
    try {
      items = readdirSync(dir)
    } catch {
      continue
    }
    for (const item of items) {
      if (!item.endsWith('.desktop')) continue
      const p = join(dir, item)
      if (seen.has(p)) continue
      seen.add(p)
      try {
        const parsed = parseDesktopFile(readFileSync(p, 'utf8'))
        const entry = desktopEntryToApp(parsed, item.replace(/\.desktop$/, ''), p)
        if (!entry) continue
        if (parsed.iconPath && isAbsolute(parsed.iconPath)) iconHints.set(p, parsed.iconPath)
        entries.push(entry)
      } catch {
        continue
      }
    }
  }
  return attachIcons(entries).then(() => {
    for (const entry of entries) {
      if (entry.icon) continue
      const hint = iconHints.get(entry.path)
      if (!hint) continue
      try {
        const img = nativeImage.createFromPath(hint)
        if (!img.isEmpty()) {
          entry.icon = img.resize({ width: APP_ICON_SIZE, height: APP_ICON_SIZE }).toDataURL()
        }
      } catch {
        // 图标读取失败不影响条目
      }
    }
    return entries
  })
}

// ── 图标 ──

async function attachIcons(entries: AppEntry[]): Promise<void> {
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < entries.length) {
      const entry = entries[cursor]
      cursor += 1
      if (!entry || entry.icon) continue
      if (iconCache.has(entry.path)) {
        const cached = iconCache.get(entry.path)
        if (cached) entry.icon = cached
        continue
      }
      try {
        const img = await app.getFileIcon(entry.path, { size: 'normal' })
        if (img.isEmpty()) {
          iconCache.set(entry.path, undefined)
          continue
        }
        const data = img.resize({ width: APP_ICON_SIZE, height: APP_ICON_SIZE }).toDataURL()
        iconCache.set(entry.path, data)
        entry.icon = data
      } catch {
        iconCache.set(entry.path, undefined)
      }
    }
  }
  const workers = Math.min(ICON_CONCURRENCY, entries.length)
  await Promise.all(Array.from({ length: workers }, () => worker()))
}

// ── 扫描 / 缓存 ──

async function fetchApplicationsList(): Promise<AppEntry[]> {
  let entries: AppEntry[]
  if (process.platform === 'darwin') {
    entries = listMacApps()
    await attachIcons(entries)
  } else if (process.platform === 'win32') {
    entries = listWindowsApps()
    await attachIcons(entries)
  } else if (process.platform === 'linux') {
    entries = await listLinuxApps()
  } else {
    entries = []
  }
  return dedupeAppEntries(entries).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

function scanDeduped(): Promise<AppEntry[]> {
  if (!inflightScan) {
    inflightScan = fetchApplicationsList().finally(() => {
      inflightScan = null
    })
  }
  return inflightScan
}

function backgroundRefresh(): void {
  void scanDeduped()
    .then((apps) => setApplicationsCache(apps))
    .catch((err) => console.error('Background applications refresh failed:', err))
}

/** 获取应用列表：新鲜缓存直接返回；过期缓存立即返回旧数据并后台刷新；无缓存才同步扫描 */
export async function listApplications(): Promise<AppEntry[]> {
  loadDiskCacheOnce()
  const now = Date.now()
  if (applicationsCache && now - applicationsCache.timestamp < CACHE_TTL) {
    return applicationsCache.applications
  }
  if (applicationsCache) {
    backgroundRefresh()
    return applicationsCache.applications
  }
  try {
    const apps = await scanDeduped()
    setApplicationsCache(apps)
    return apps
  } catch (err) {
    console.error('Failed to get applications:', err)
    return currentApplicationsCache()?.applications ?? []
  }
}

function currentApplicationsCache(): ApplicationsCache | null {
  return applicationsCache
}

/** 强制刷新应用列表（忽略 TTL，真实重扫） */
export async function refreshApplications(): Promise<AppEntry[]> {
  loadDiskCacheOnce()
  try {
    const apps = await scanDeduped()
    setApplicationsCache(apps)
    return apps
  } catch (err) {
    console.error('Failed to refresh applications:', err)
    return currentApplicationsCache()?.applications ?? []
  }
}

const execFileAsync = promisify(execFile)

/**
 * Linux 启动 .desktop：shell.openPath 会按默认关联把 .desktop 交给文本编辑器/办公套件打开，
 * 并不是启动应用；改走桌面规范工具 `gio launch`（glib2.0-bin 自带）真正解析 Exec 启动。
 */
async function launchLinuxDesktopFile(appPath: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await execFileAsync('gio', ['launch', appPath], { timeout: 8000 })
    return { ok: true }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      return {
        ok: false,
        error: '未找到命令 gio，请先安装 glib2.0-bin（或对应发行版的 GLib 工具包）后再试'
      }
    }
    const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim()
    const message = stderr || (err instanceof Error ? err.message : String(err))
    return { ok: false, error: `启动应用失败：${message}` }
  }
}

/** 启动应用：绝对路径 + 可启动类型 + 存在性校验，防止渲染层借此打开任意文件 */
export async function launchApplicationPath(
  appPath: unknown
): Promise<{ ok: boolean; error?: string }> {
  if (typeof appPath !== 'string' || !appPath.trim()) {
    return { ok: false, error: '无效的应用路径' }
  }
  if (!isAbsolute(appPath)) {
    return { ok: false, error: '应用路径必须是绝对路径' }
  }
  if (!isLaunchableAppPath(appPath)) {
    return { ok: false, error: '不支持启动该类型的文件' }
  }
  if (!existsSync(appPath)) {
    return { ok: false, error: '应用不存在或已被卸载' }
  }
  if (process.platform === 'linux') {
    return launchLinuxDesktopFile(appPath)
  }
  try {
    const error = await shell.openPath(appPath)
    if (error) return { ok: false, error }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** 测试/排障用：重置内存缓存与磁盘缓存装载标记（不删除磁盘文件） */
export function resetApplicationsCacheForTest(): void {
  applicationsCache = null
  diskCacheLoaded = false
  inflightScan = null
  iconCache.clear()
}
