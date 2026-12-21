/**
 * Frond · 文件索引引擎（运行在 file-index-worker utilityProcess 内）
 *
 * - SQLite 主表 files + FTS5 trigram 外部内容表 files_fts（名字/路径中缀检索）
 * - 扫描使用 fs/promises 并在 worker 内执行，不阻塞主进程事件循环
 * - 兼容迁移旧版 <userData>/frond-file-index.json（version 1）
 * - 搜索打分与旧实现保持一致：精确名 100 > 前缀 85 > 名包含 70 > 路径包含 50 > 子序列 30
 */
import Database from 'better-sqlite3'
import { existsSync, mkdirSync, readFileSync, statSync } from 'fs'
import { readdir } from 'fs/promises'
import { dirname, join } from 'path'
import type {
  FileIndexHit,
  FileIndexItem,
  FileIndexStatus
} from '../../../shared/frond/wire/workspace'

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  '$RECYCLE.BIN',
  'System Volume Information',
  'AppData',
  'Windows',
  'Program Files',
  'Program Files (x86)'
])

const MAX_DEPTH = 12
const MAX_FILES = 200_000
const MAX_QUERY = 50
const MAX_ROOTS = 10

interface FileRow {
  path: string
  name: string
  dir: string
  ext: string
  size: number
  mtime_ms: number
}

interface LegacyIndex {
  version?: number
  roots?: unknown
  updatedAt?: unknown
  items?: unknown
}

export function normalizeFileQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\\/g, '/')
}

export function isFileSubsequence(needle: string, haystack: string): boolean {
  if (!needle) return true
  let j = 0
  for (let i = 0; i < haystack.length && j < needle.length; i++) {
    if (haystack[i] === needle[j]) j++
  }
  return j === needle.length
}

export function scoreFileItem(item: FileIndexItem, normalizedQuery: string): number {
  const q = normalizedQuery
  const name = item.name.toLowerCase()
  const lowerPath = item.path.toLowerCase().replace(/\\/g, '/')
  if (name === q) return 100
  if (name.startsWith(q)) return 85
  if (name.includes(q)) return 70
  if (lowerPath.includes(q)) return 50
  if (isFileSubsequence(q, name)) return 30
  return 0
}

function rowToItem(row: FileRow): FileIndexItem {
  return {
    path: row.path,
    name: row.name,
    dir: row.dir,
    ext: row.ext,
    size: row.size,
    mtimeMs: row.mtime_ms
  }
}

function escapeFtsQuery(q: string): string {
  return `"${q.replace(/"/g, '""')}"`
}

export class FileIndexEngine {
  private readonly db: Database.Database
  private indexing = false
  private closed = false

  constructor(dbPath = ':memory:', options: { legacyJsonPath?: string } = {}) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    this.db = new Database(dbPath)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS files (
        path TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        dir TEXT NOT NULL,
        ext TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        mtime_ms INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_files_name ON files(name);
      CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
        name,
        path,
        content='files',
        content_rowid='rowid',
        tokenize='trigram'
      );
    `)
    this.migrateLegacy(options.legacyJsonPath)
  }

  private migrateLegacy(legacyJsonPath?: string): void {
    if (!legacyJsonPath || this.getMeta('legacy_imported') === '1') return
    if (!existsSync(legacyJsonPath)) return
    try {
      const parsed = JSON.parse(readFileSync(legacyJsonPath, 'utf8')) as LegacyIndex
      if (parsed.version !== 1 || !Array.isArray(parsed.items)) {
        this.setMeta('legacy_imported', '1')
        return
      }
      const existing = this.countFiles()
      if (existing === 0) {
        const items = parsed.items
          .filter(
            (raw): raw is Record<string, unknown> =>
              !!raw &&
              typeof raw === 'object' &&
              typeof (raw as Record<string, unknown>).path === 'string' &&
              typeof (raw as Record<string, unknown>).name === 'string'
          )
          .slice(0, MAX_FILES)
          .map((raw) => ({
            path: String(raw.path),
            name: String(raw.name),
            dir: typeof raw.dir === 'string' ? raw.dir : '',
            ext: typeof raw.ext === 'string' ? raw.ext : '',
            size: Number.isFinite(Number(raw.size)) ? Number(raw.size) : 0,
            mtimeMs: Number.isFinite(Number(raw.mtimeMs)) ? Number(raw.mtimeMs) : 0
          }))
        const roots = Array.isArray(parsed.roots)
          ? parsed.roots.filter((r): r is string => typeof r === 'string').slice(0, MAX_ROOTS)
          : []
        const updatedAt = Number.isFinite(Number(parsed.updatedAt))
          ? Number(parsed.updatedAt)
          : Date.now()
        this.replaceAll(items, roots, updatedAt)
      }
      this.setMeta('legacy_imported', '1')
    } catch {
      /* 旧索引损坏不影响新库启动 */
    }
  }

  private getMeta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      { value: string } | undefined
    return row?.value
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(key, value)
  }

  private countFiles(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM files').get() as { n: number }
    return Number(row.n) || 0
  }

  private replaceAll(items: FileIndexItem[], roots: string[], updatedAt: number): void {
    const replace = this.db.transaction(() => {
      this.db.prepare('DELETE FROM files').run()
      const insert = this.db.prepare(
        'INSERT OR REPLACE INTO files (path, name, dir, ext, size, mtime_ms) VALUES (?, ?, ?, ?, ?, ?)'
      )
      for (const item of items) {
        insert.run(item.path, item.name, item.dir, item.ext, item.size, item.mtimeMs)
      }
      this.db.exec("INSERT INTO files_fts(files_fts) VALUES('rebuild')")
      this.setMeta('roots', JSON.stringify(roots))
      this.setMeta('updated_at', String(updatedAt))
    })
    replace()
  }

  status(): FileIndexStatus {
    let roots: string[] = []
    try {
      const raw = this.getMeta('roots')
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) roots = parsed.filter((r): r is string => typeof r === 'string')
      }
    } catch {
      roots = []
    }
    return {
      roots,
      indexedCount: this.countFiles(),
      updatedAt: Number(this.getMeta('updated_at')) || 0,
      indexing: this.indexing
    }
  }

  async indexRoots(rawRoots: string[]): Promise<FileIndexStatus> {
    if (this.indexing) return this.status()
    this.indexing = true
    try {
      const uniqueRoots = Array.from(
        new Set(
          rawRoots.filter((root): root is string => {
            if (typeof root !== 'string' || !root) return false
            try {
              return existsSync(root) && statSync(root).isDirectory()
            } catch {
              return false
            }
          })
        )
      ).slice(0, MAX_ROOTS)

      const collected: FileIndexItem[] = []
      for (const root of uniqueRoots) {
        await this.scanRoot(root, collected)
        if (collected.length >= MAX_FILES) break
      }
      const now = Date.now()
      this.replaceAll(collected.slice(0, MAX_FILES), uniqueRoots, now)
      return { ...this.status(), indexing: false }
    } finally {
      this.indexing = false
    }
  }

  private async scanRoot(root: string, out: FileIndexItem[]): Promise<void> {
    const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }]
    while (stack.length > 0 && out.length < MAX_FILES) {
      const current = stack.pop()
      if (!current) break
      let entries: import('fs').Dirent[]
      try {
        entries = await readdir(current.dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (out.length >= MAX_FILES) break
        const name = entry.name
        if (name.startsWith('.') && name !== '.env') continue
        const full = join(current.dir, name)
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(name)) continue
          if (current.depth < MAX_DEPTH) {
            stack.push({ dir: full, depth: current.depth + 1 })
          }
        } else if (entry.isFile()) {
          const dot = name.lastIndexOf('.')
          out.push({
            path: full,
            name,
            dir: current.dir,
            ext: dot > 0 ? name.slice(dot + 1).toLowerCase() : '',
            size: 0,
            mtimeMs: 0
          })
        }
      }
    }
  }

  search(query: string, limit = 20): FileIndexHit[] {
    const q = normalizeFileQuery(String(query ?? '').slice(0, 200))
    const requested = Number.isFinite(limit) ? Math.floor(limit) : 20
    const max = Math.max(1, Math.min(requested, MAX_QUERY))
    if (!q) {
      const rows = this.db
        .prepare(
          'SELECT path, name, dir, ext, size, mtime_ms FROM files ORDER BY name COLLATE NOCASE LIMIT ?'
        )
        .all(max) as FileRow[]
      return rows.map((row) => ({ ...rowToItem(row), score: 0 }))
    }

    const candidates = new Map<string, FileIndexItem>()
    if (q.length >= 3) {
      try {
        const rows = this.db
          .prepare(
            `SELECT f.path, f.name, f.dir, f.ext, f.size, f.mtime_ms
             FROM files_fts
             JOIN files f ON f.rowid = files_fts.rowid
             WHERE files_fts MATCH ?
             LIMIT 400`
          )
          .all(escapeFtsQuery(q)) as FileRow[]
        for (const row of rows) {
          const item = rowToItem(row)
          candidates.set(item.path, item)
        }
      } catch {
        /* FTS 查询语法异常时走全表兜底 */
      }
    }

    // trigram 不支持 <3 字符查询与子序列（fmp）查询：候选不足时扫描全表打分补齐
    if (candidates.size < max) {
      const rows = this.db
        .prepare('SELECT path, name, dir, ext, size, mtime_ms FROM files')
        .all() as FileRow[]
      for (const row of rows) {
        const item = rowToItem(row)
        if (!candidates.has(item.path)) candidates.set(item.path, item)
      }
    }

    const hits: FileIndexHit[] = []
    for (const item of candidates.values()) {
      const score = scoreFileItem(item, q)
      if (score > 0) hits.push({ ...item, score })
    }
    hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    return hits.slice(0, max)
  }

  hasPath(target: string): boolean {
    const row = this.db.prepare('SELECT 1 AS ok FROM files WHERE path = ? LIMIT 1').get(target) as
      { ok: number } | undefined
    return !!row
  }

  clear(): FileIndexStatus {
    const now = Date.now()
    this.replaceAll([], [], now)
    return { ...this.status(), indexing: false }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.db.close()
  }
}
