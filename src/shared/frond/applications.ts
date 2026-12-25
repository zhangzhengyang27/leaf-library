/**
 * 应用搜索 / 启动的共享纯逻辑（主进程扫描与渲染层搜索共用）。
 */
export interface AppEntry {
  name: string
  path: string
  icon?: string
  aliases?: string[]
}

export const APP_ICON_SIZE = 24

const LAUNCHABLE_APP_EXT_RE = /\.(app|exe|lnk|desktop)$/i

/** 仅允许启动应用类路径（.app / .exe / .lnk / .desktop） */
export function isLaunchableAppPath(p: unknown): p is string {
  return typeof p === 'string' && LAUNCHABLE_APP_EXT_RE.test(p)
}

/** 取路径中的文件名（不依赖 node:path，渲染层可用） */
export function basenameOf(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? p
}

/** 去掉应用扩展名后的名称 */
export function displayNameFromPath(p: string): string {
  return basenameOf(p).replace(LAUNCHABLE_APP_EXT_RE, '')
}

/** 根搜索使用的文本（名称 + 别名 + 文件名；不拼整条路径避免无关目录名干扰） */
export function appSearchText(entry: AppEntry): string {
  const parts = [entry.name, ...(entry.aliases ?? []), displayNameFromPath(entry.path)]
  return Array.from(new Set(parts.filter(Boolean))).join(' ')
}

export function appEntryKey(entry: AppEntry): string {
  return `app:${entry.path}`
}

/** 同一路径（Windows 大小写不敏感）去重；保留先出现的条目 */
export function dedupeAppEntries(entries: AppEntry[]): AppEntry[] {
  const seen = new Set<string>()
  const out: AppEntry[] = []
  for (const entry of entries) {
    const key = entry.path.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(entry)
  }
  return out
}

/** Windows 开始菜单噪声过滤（卸载程序 / 帮助 / 网站快捷方式） */
export function isNoiseAppName(name: string): boolean {
  const n = name.trim()
  if (!n) return true
  return /^(uninstall|卸载|remove|帮助|help|website|官方网站)/i.test(n)
}

export interface DesktopEntry {
  name?: string
  type?: string
  hidden: boolean
  noDisplay: boolean
  iconPath?: string
  exec?: string
}

/**
 * 解析 Linux .desktop 文件：只读取 [Desktop Entry] 段，忽略后续 [Desktop Action ...] 段。
 * 只做轻量 key=value 提取（不做完整 desktop-entry 规范解码），对应用扫描足够。
 */
export function parseDesktopFile(content: string): DesktopEntry {
  const result: DesktopEntry = { hidden: false, noDisplay: false }
  let inMain = false
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[') && line.endsWith(']')) {
      inMain = line === '[Desktop Entry]'
      continue
    }
    if (!inMain) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    switch (key) {
      case 'Name':
        if (!result.name) result.name = value
        break
      case 'Type':
        result.type = value
        break
      case 'Hidden':
        result.hidden = value.toLowerCase() === 'true'
        break
      case 'NoDisplay':
        result.noDisplay = value.toLowerCase() === 'true'
        break
      case 'Icon':
        if (value) result.iconPath = value
        break
      case 'Exec':
        if (value) result.exec = value
        break
    }
  }
  return result
}

export function desktopEntryToApp(
  entry: DesktopEntry,
  fallbackName: string,
  filePath: string
): AppEntry | null {
  if (entry.hidden || entry.noDisplay) return null
  if (entry.type && entry.type !== 'Application') return null
  const name = (entry.name || fallbackName).trim()
  if (!name) return null
  const alias = fallbackName.trim()
  return {
    name,
    path: filePath,
    ...(alias && alias !== name ? { aliases: [alias] } : {})
  }
}

/** 规范化并过滤应用列表（IPC 入参可能为被攻陷渲染层构造的脏数据） */
export function sanitizeAppEntries(raw: unknown): AppEntry[] {
  if (!Array.isArray(raw)) return []
  const out: AppEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.name !== 'string' || typeof rec.path !== 'string') continue
    if (!rec.name.trim() || !rec.path.trim()) continue
    const aliases = Array.isArray(rec.aliases)
      ? rec.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
      : undefined
    out.push({
      name: rec.name.trim(),
      path: rec.path,
      ...(typeof rec.icon === 'string' && rec.icon ? { icon: rec.icon } : {}),
      ...(aliases && aliases.length > 0 ? { aliases } : {})
    })
    if (out.length >= 5000) break
  }
  return out
}
