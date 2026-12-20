/**
 * Frond · 剪贴板历史（文件式加密存储）
 *
 * 设计取舍：不引入新的轮询器，避免与 Leaf 既有 ClipboardWatcherService 双重监听；
 * 本服务只负责「存 / 查 / 删 / 清」与落盘加密，写入入口由 IPC / 后续 watcher 调用。
 * 存储位置：<userData>/clipboard-history/index.json，正文用 AES-256-GCM 加密（enc: 前缀）。
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { decryptText, encryptText } from '../utils/crypto'

export interface ClipboardEntry {
  id: string
  text: string
  createdAt: number
  charCount: number
  pinned: boolean
}

interface PersistedEntry {
  id: string
  cipher: string
  createdAt: number
  charCount: number
  pinned: boolean
}

interface PersistedFile {
  version: 1
  entries: PersistedEntry[]
}

export interface ClipboardHistoryOptions {
  dir?: string
  maxItems?: number
  maxTextLength?: number
  encrypt?: (text: string) => string
  decrypt?: (cipher: string) => string
}

const DEFAULT_MAX_ITEMS = 200
const DEFAULT_MAX_TEXT_LENGTH = 100_000

export class ClipboardHistoryStore {
  private readonly maxItems: number
  private readonly maxTextLength: number
  private readonly encrypt: (text: string) => string
  private readonly decrypt: (cipher: string) => string
  private entries: PersistedEntry[] | null = null

  constructor(private readonly options: ClipboardHistoryOptions = {}) {
    this.maxItems = options.maxItems ?? DEFAULT_MAX_ITEMS
    this.maxTextLength = options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH
    this.encrypt = options.encrypt ?? encryptText
    this.decrypt = options.decrypt ?? decryptText
  }

  private get filePath(): string {
    const dir = this.options.dir ?? join(app.getPath('userData'), 'clipboard-history')
    return join(dir, 'index.json')
  }

  private load(): PersistedEntry[] {
    if (this.entries) return this.entries
    try {
      if (existsSync(this.filePath)) {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as PersistedFile
        this.entries = Array.isArray(parsed.entries)
          ? parsed.entries.filter(
              (e) => e && typeof e.id === 'string' && typeof e.cipher === 'string'
            )
          : []
      } else {
        this.entries = []
      }
    } catch {
      this.entries = []
    }
    return this.entries
  }

  private save(): void {
    const entries = this.load()
    const target = this.filePath
    mkdirSync(dirname(target), { recursive: true })
    const tmp = `${target}.tmp`
    const payload: PersistedFile = { version: 1, entries }
    writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    renameSync(tmp, target)
  }

  private toEntry(p: PersistedEntry): ClipboardEntry {
    return {
      id: p.id,
      text: this.decrypt(p.cipher),
      createdAt: p.createdAt,
      charCount: p.charCount,
      pinned: p.pinned === true
    }
  }

  private sort(entries: PersistedEntry[]): PersistedEntry[] {
    return [...entries].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return b.createdAt - a.createdAt
    })
  }

  list(query = '', limit = 50): ClipboardEntry[] {
    const q = query.trim().toLowerCase()
    const max = Math.max(1, Math.min(limit, this.maxItems))
    const result: ClipboardEntry[] = []
    for (const p of this.sort(this.load())) {
      const entry = this.toEntry(p)
      if (q && !entry.text.toLowerCase().includes(q)) continue
      result.push(entry)
      if (result.length >= max) break
    }
    return result
  }

  addText(text: string, opts: { pinned?: boolean } = {}): ClipboardEntry | null {
    const trimmed = text.trim()
    if (!trimmed) return null
    const bounded =
      trimmed.length > this.maxTextLength ? trimmed.slice(0, this.maxTextLength) : trimmed
    const entries = this.load()
    // 重复文本提升到最前，避免历史刷屏
    const existingIdx = entries.findIndex((e) => {
      try {
        return this.decrypt(e.cipher) === bounded
      } catch {
        return false
      }
    })
    let existingId: string | null = null
    if (existingIdx >= 0) existingId = entries[existingIdx]!.id
    if (existingIdx >= 0) entries.splice(existingIdx, 1)
    const now = Date.now()
    const id =
      existingId ?? createHash('sha1').update(`${now}:${bounded}`).digest('hex').slice(0, 16)
    const next: PersistedEntry = {
      id,
      cipher: this.encrypt(bounded),
      createdAt: now,
      charCount: bounded.length,
      pinned: opts.pinned === true
    }
    entries.unshift(next)
    const overflow = entries.length - this.maxItems
    if (overflow > 0) {
      // 优先淘汰未置顶的旧条目
      for (let i = entries.length - 1; i >= 0 && entries.length > this.maxItems; i--) {
        if (!entries[i]!.pinned) entries.splice(i, 1)
      }
      if (overflow > 0) entries.length = Math.min(entries.length, this.maxItems)
    }
    this.save()
    return this.toEntry(next)
  }

  /**
   * 批量导入外部历史（旧版 Frond 迁移用）：按文本去重、保留原时间与置顶标记，
   * 统一使用当前密钥重新加密，返回新增条数。
   */
  importEntries(items: Array<{ text: string; pinned?: boolean; createdAt?: number }>): number {
    if (items.length === 0) return 0
    const entries = this.load()
    const known = new Set<string>()
    for (const e of entries) {
      try {
        known.add(this.decrypt(e.cipher))
      } catch {
        /* 损坏条目跳过 */
      }
    }
    let added = 0
    for (const item of items) {
      const trimmed = item.text.trim()
      if (!trimmed) continue
      const bounded =
        trimmed.length > this.maxTextLength ? trimmed.slice(0, this.maxTextLength) : trimmed
      if (known.has(bounded)) continue
      known.add(bounded)
      const createdAt = typeof item.createdAt === 'number' ? item.createdAt : Date.now()
      entries.push({
        id: createHash('sha1').update(`${createdAt}:${bounded}`).digest('hex').slice(0, 16),
        cipher: this.encrypt(bounded),
        createdAt,
        charCount: bounded.length,
        pinned: item.pinned === true
      })
      added += 1
    }
    if (added === 0) return 0
    const sorted = this.sort(entries)
    this.entries = sorted.slice(0, this.maxItems)
    this.save()
    return added
  }

  remove(id: string): boolean {
    const entries = this.load()
    const idx = entries.findIndex((e) => e.id === id)
    if (idx < 0) return false
    entries.splice(idx, 1)
    this.save()
    return true
  }

  clear(keepPinned = true): number {
    const entries = this.load()
    const before = entries.length
    const kept = keepPinned ? entries.filter((e) => e.pinned) : []
    this.entries = kept
    this.save()
    return before - kept.length
  }

  togglePin(id: string): ClipboardEntry | null {
    const entries = this.load()
    const target = entries.find((e) => e.id === id)
    if (!target) return null
    target.pinned = !target.pinned
    this.save()
    return this.toEntry(target)
  }

  stats(): { total: number; pinned: number; bytes: number } {
    const entries = this.load()
    let bytes = 0
    for (const e of entries) bytes += e.cipher.length
    return {
      total: entries.length,
      pinned: entries.filter((e) => e.pinned).length,
      bytes
    }
  }
}

export const CLIPBOARD_HISTORY_ENABLED_KEY = 'frond.clipboardHistory.enabled'

export const clipboardHistoryService = new ClipboardHistoryStore()
