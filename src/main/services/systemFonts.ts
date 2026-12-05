/**
 * F-05：系统已安装字体族扫描。
 *
 * 只在首次请求时扫盘（fontkit 读 name 表），结果缓存 10 分钟；扫描异步、
 * 并发 6，避免一次性把主进程卡住。失败目录静默跳过。
 */
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import fontkit from 'fontkit'

const FONT_EXTS = new Set(['.ttf', '.otf', '.ttc', '.woff', '.woff2'])
const CACHE_TTL_MS = 10 * 60 * 1000
const MAX_DEPTH = 3
const CONCURRENCY = 6

let cache: { at: number; families: string[] } | null = null
let inflight: Promise<string[]> | null = null

/** 当前平台的字体目录（只读常见位置，不遍历全盘） */
export function systemFontDirs(): string[] {
  const home = homedir()
  if (process.platform === 'win32') {
    const dirs = [join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts')]
    if (process.env.LOCALAPPDATA)
      dirs.push(join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'))
    return dirs
  }
  if (process.platform === 'darwin') {
    return [
      '/System/Library/Fonts',
      '/System/Library/Fonts/Supplemental',
      '/Library/Fonts',
      join(home, 'Library', 'Fonts')
    ]
  }
  return [
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    join(home, '.local', 'share', 'fonts'),
    join(home, '.fonts')
  ]
}

async function collectFontFiles(dir: string, depth = 0, out: string[] = []): Promise<string[]> {
  if (depth > MAX_DEPTH) return out
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      await collectFontFiles(path, depth + 1, out)
    } else if (
      entry.isFile() &&
      FONT_EXTS.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase())
    ) {
      out.push(path)
    }
  }
  return out
}

/** fontkit 异步打开：TTC 取集合内全部字体的 familyName */
async function openFamilies(path: string): Promise<string[]> {
  try {
    const opened = await fontkit.open(path)
    return extractFamilyNames(opened)
  } catch {
    return []
  }
}

/** 纯函数便于单测：字体对象/集合 → 去重后的 familyName 列表 */
export function extractFamilyNames(opened: unknown): string[] {
  if (!opened || typeof opened !== 'object') return []
  const collection = opened as { fonts?: unknown[]; familyName?: unknown }
  const fonts = Array.isArray(collection.fonts) ? collection.fonts : [opened]
  const names: string[] = []
  for (const font of fonts) {
    if (!font || typeof font !== 'object') continue
    const family = (font as { familyName?: unknown }).familyName
    if (typeof family === 'string' && family.trim()) names.push(family.trim())
  }
  return [...new Set(names)]
}

async function scan(): Promise<string[]> {
  const files = new Set<string>()
  for (const dir of systemFontDirs()) {
    for (const file of await collectFontFiles(dir)) files.add(file)
  }
  const list = [...files]
  const families = new Set<string>()
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < list.length) {
      const path = list[cursor++]
      for (const family of await openFamilies(path)) families.add(family)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker))
  return [...families].sort((a, b) => a.localeCompare(b))
}

/** 列出系统字体族（带缓存与并发合并） */
export async function listInstalledFontFamilies(): Promise<string[]> {
  const now = Date.now()
  if (cache && now - cache.at < CACHE_TTL_MS) return cache.families
  if (inflight) return inflight
  inflight = scan()
    .then((families) => {
      cache = { at: Date.now(), families }
      return families
    })
    .catch(() => cache?.families ?? [])
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** 测试/设置页强制刷新用 */
export function clearSystemFontCache(): void {
  cache = null
}
