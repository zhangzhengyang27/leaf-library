/**
 * Frond · 本地文件索引（轻量持久化实现）
 *
 * 按目录递归收集文件名与路径，跳过 node_modules/.git 等噪音目录与符号链接，限制深度与总数；
 * 索引落盘到 <userData>/frond-file-index.json，查询走「文件名包含 > 路径包含 > 子序列」打分。
 * 后续 Phase 3 如需十万级目录可替换为 utilityProcess + SQLite FTS5，对外接口保持不变。
 */
import { existsSync, readdirSync, renameSync, writeFileSync, mkdirSync } from 'fs'
import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { app } from 'electron'

export interface FileIndexItem {
  path: string
  name: string
  dir: string
  ext: string
  size: number
  mtimeMs: number
}

export interface FileIndexHit extends FileIndexItem {
  score: number
}

export interface FileIndexStatus {
  roots: string[]
  indexedCount: number
  updatedAt: number
  indexing: boolean
}

interface PersistedIndex {
  version: 1
  roots: string[]
  updatedAt: number
  items: FileIndexItem[]
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '$RECYCLE.BIN',
  'System Volume Information',
  'AppData',
  'Windows',
  'Program Files',
  'Program Files (x86)'
])

const MAX_DEPTH = 5
const MAX_FILES = 8000
const MAX_QUERY = 50

function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\\/g, '/')
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (!needle) return true
  let j = 0
  for (let i = 0; i < haystack.length && j < needle.length; i++) {
    if (haystack[i] === needle[j]) j++
  }
  return j === needle.length
}

function scoreItem(item: FileIndexItem, q: string): number {
  const name = item.name.toLowerCase()
  const lowerPath = item.path.toLowerCase().replace(/\\/g, '/')
  if (name === q) return 100
  if (name.startsWith(q)) return 85
  if (name.includes(q)) return 70
  if (lowerPath.includes(q)) return 50
  if (isSubsequence(q, name)) return 30
  return 0
}

export class FileIndexService {
  private roots: string[] = []
  private items: FileIndexItem[] = []
  private updatedAt = 0
  private indexing = false
  private loaded = false

  constructor(private readonly indexFile?: string) {}

  private get filePath(): string {
    return this.indexFile ?? join(app.getPath('userData'), 'frond-file-index.json')
  }

  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    try {
      if (!existsSync(this.filePath)) return
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as PersistedIndex
      if (parsed.version === 1 && Array.isArray(parsed.items)) {
        this.roots = Array.isArray(parsed.roots) ? parsed.roots : []
        this.items = parsed.items.filter(
          (i) => i && typeof i.path === 'string' && typeof i.name === 'string'
        )
        this.updatedAt = Number(parsed.updatedAt) || 0
      }
    } catch {
      this.roots = []
      this.items = []
      this.updatedAt = 0
    }
  }

  private persist(): void {
    const target = this.filePath
    mkdirSync(dirname(target), { recursive: true })
    const tmp = `${target}.tmp`
    const payload: PersistedIndex = {
      version: 1,
      roots: this.roots,
      updatedAt: this.updatedAt,
      items: this.items
    }
    writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    renameSync(tmp, target)
  }

  status(): FileIndexStatus {
    this.ensureLoaded()
    return {
      roots: [...this.roots],
      indexedCount: this.items.length,
      updatedAt: this.updatedAt,
      indexing: this.indexing
    }
  }

  /** 重新索引给定目录（自动去重）；返回索引状态。同步实现，单目录上限 8000 项。 */
  indexRoots(roots: string[]): FileIndexStatus {
    this.ensureLoaded()
    if (this.indexing) return this.status()
    this.indexing = true
    try {
      const uniqueRoots = Array.from(new Set(roots.filter((r) => r && existsSync(r))))
      const collected: FileIndexItem[] = []
      for (const root of uniqueRoots) {
        this.walk(root, 0, collected)
      }
      this.roots = uniqueRoots
      this.items = collected.slice(0, MAX_FILES)
      this.updatedAt = Date.now()
      this.persist()
      return this.status()
    } finally {
      this.indexing = false
    }
  }

  private walk(dir: string, depth: number, out: FileIndexItem[]): void {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
    let entries: import('fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (out.length >= MAX_FILES) return
      const name = entry.name
      if (name.startsWith('.') && name !== '.env') continue
      const full = join(dir, name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name)) continue
        this.walk(full, depth + 1, out)
      } else if (entry.isFile()) {
        const dot = name.lastIndexOf('.')
        out.push({
          path: full,
          name,
          dir,
          ext: dot > 0 ? name.slice(dot + 1).toLowerCase() : '',
          size: 0,
          mtimeMs: 0
        })
      }
    }
  }

  search(query: string, limit = 20): FileIndexHit[] {
    this.ensureLoaded()
    const q = normalizeQuery(query)
    const max = Math.max(1, Math.min(limit, MAX_QUERY))
    if (!q) return this.items.slice(0, max).map((item) => ({ ...item, score: 0 }))
    const hits: FileIndexHit[] = []
    for (const item of this.items) {
      const score = scoreItem(item, q)
      if (score > 0) hits.push({ ...item, score })
    }
    hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    return hits.slice(0, max)
  }

  hasPath(target: string): boolean {
    this.ensureLoaded()
    return this.items.some((i) => i.path === target)
  }

  clear(): void {
    this.ensureLoaded()
    this.roots = []
    this.items = []
    this.updatedAt = Date.now()
    this.persist()
  }
}

export const fileIndexService = new FileIndexService()