/**
 * Frond · 剪贴板历史（文件式加密存储）
 *
 * 设计取舍：不引入新的轮询器，避免与 Leaf 既有 ClipboardWatcherService 双重监听；
 * 本服务只负责「存 / 查 / 删 / 清」与落盘加密，写入入口由 IPC / watcher 调用。
 *
 * 存储位置：
 * - <userData>/clipboard-history/index.json：文本、富文本 flavor、OCR 文本均 AES-256-GCM 加密（enc: 前缀）
 * - <userData>/clipboard-history/images/<id>.png：图片条目文件（随条目删除/淘汰清理）
 *
 * 兼容性：历史 version 1 条目没有 kind 字段，读取时按 text 处理；写回 version 2。
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { decryptText, encryptText } from '../utils/crypto'
import type {
  ClipboardEntry,
  ClipboardEntryKind,
  ClipboardOcrStatus
} from '@shared/frond/wire/workspace'

export type { ClipboardEntry, ClipboardEntryKind, ClipboardOcrStatus }

interface PersistedEntry {
  id: string
  /** 文本条目为密文；图片条目为空字符串 */
  cipher: string
  createdAt: number
  charCount: number
  pinned: boolean
  kind?: ClipboardEntryKind
  htmlCipher?: string
  rtfCipher?: string
  imageFile?: string
  width?: number
  height?: number
  ocrCipher?: string
  ocrStatus?: ClipboardOcrStatus
}

interface PersistedFile {
  version: 1 | 2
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
export const MAX_CLIPBOARD_IMAGE_BYTES = 20 * 1024 * 1024
export const MAX_RICH_FLAVOR_LENGTH = 100_000
export const MAX_OCR_TEXT_LENGTH = 20_000

function kindOf(p: PersistedEntry): ClipboardEntryKind {
  return p.kind === 'image' ? 'image' : 'text'
}

function boundedFlavor(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  if (raw.trim().length === 0) return undefined
  return raw.length > MAX_RICH_FLAVOR_LENGTH ? raw.slice(0, MAX_RICH_FLAVOR_LENGTH) : raw
}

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

  private get baseDir(): string {
    return this.options.dir ?? join(app.getPath('userData'), 'clipboard-history')
  }

  private get filePath(): string {
    return join(this.baseDir, 'index.json')
  }

  private get imagesDir(): string {
    return join(this.baseDir, 'images')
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
    const payload: PersistedFile = { version: 2, entries }
    writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    renameSync(tmp, target)
  }

  /** 仅接受 images 目录下的纯文件名，拒绝路径分隔符与 .. 穿越 */
  private safeImagePath(imageFile: string | undefined): string | null {
    if (!imageFile || imageFile === '.' || imageFile === '..') return null
    if (imageFile.includes('/') || imageFile.includes('\\') || imageFile.includes('..')) {
      return null
    }
    return join(this.imagesDir, imageFile)
  }

  private unlinkImageOf(p: PersistedEntry): void {
    if (kindOf(p) !== 'image') return
    const path = this.safeImagePath(p.imageFile)
    if (!path) return
    try {
      if (existsSync(path)) unlinkSync(path)
    } catch {
      /* 清理失败不影响主流程 */
    }
  }

  private toEntry(p: PersistedEntry): ClipboardEntry {
    const kind = kindOf(p)
    const entry: ClipboardEntry = {
      id: p.id,
      kind,
      text: kind === 'text' && p.cipher ? this.decrypt(p.cipher) : '',
      createdAt: p.createdAt,
      charCount: p.charCount,
      pinned: p.pinned === true
    }
    if (p.htmlCipher) {
      try {
        entry.html = this.decrypt(p.htmlCipher)
      } catch {
        /* 损坏 flavor 忽略 */
      }
    }
    if (p.rtfCipher) {
      try {
        entry.rtf = this.decrypt(p.rtfCipher)
      } catch {
        /* 损坏 flavor 忽略 */
      }
    }
    if (kind === 'image') {
      if (p.imageFile) {
        const path = this.safeImagePath(p.imageFile)
        if (path) entry.filePath = path
      }
      if (typeof p.width === 'number' && p.width > 0) entry.width = p.width
      if (typeof p.height === 'number' && p.height > 0) entry.height = p.height
      if (p.ocrStatus) entry.ocrStatus = p.ocrStatus
      if (p.ocrCipher) {
        try {
          entry.ocrText = this.decrypt(p.ocrCipher)
        } catch {
          /* 损坏 OCR 文本忽略 */
        }
      }
    }
    return entry
  }

  private sort(entries: PersistedEntry[]): PersistedEntry[] {
    return [...entries].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return b.createdAt - a.createdAt
    })
  }

  /** 超出容量时优先淘汰未置顶最旧条目，并清理被淘汰图片文件 */
  private evictOverflow(entries: PersistedEntry[]): void {
    if (entries.length <= this.maxItems) return
    for (let i = entries.length - 1; i >= 0 && entries.length > this.maxItems; i--) {
      if (!entries[i]!.pinned) {
        const [removed] = entries.splice(i, 1)
        if (removed) this.unlinkImageOf(removed)
      }
    }
    while (entries.length > this.maxItems) {
      const removed = entries.pop()
      if (removed) this.unlinkImageOf(removed)
    }
  }

  list(query = '', limit = 50): ClipboardEntry[] {
    const q = query.trim().toLowerCase()
    const max = Math.max(1, Math.min(limit, this.maxItems))
    const result: ClipboardEntry[] = []
    for (const p of this.sort(this.load())) {
      const entry = this.toEntry(p)
      if (q) {
        const hay = `${entry.text}\n${entry.ocrText ?? ''}`.toLowerCase()
        if (!hay.includes(q)) continue
      }
      result.push(entry)
      if (result.length >= max) break
    }
    return result
  }

  get(id: string): ClipboardEntry | null {
    const p = this.load().find((e) => e.id === id)
    return p ? this.toEntry(p) : null
  }

  addText(
    text: string,
    opts: { pinned?: boolean; html?: string; rtf?: string } = {}
  ): ClipboardEntry | null {
    const trimmed = text.trim()
    if (!trimmed) return null
    const bounded =
      trimmed.length > this.maxTextLength ? trimmed.slice(0, this.maxTextLength) : trimmed
    const entries = this.load()
    // 重复文本提升到最前，避免历史刷屏（保留原置顶状态）
    const existingIdx = entries.findIndex((e) => {
      if (kindOf(e) !== 'text') return false
      try {
        return this.decrypt(e.cipher) === bounded
      } catch {
        return false
      }
    })
    let existingId: string | null = null
    let existingPinned = false
    if (existingIdx >= 0) {
      const old = entries[existingIdx]!
      existingId = old.id
      existingPinned = old.pinned === true
      entries.splice(existingIdx, 1)
    }
    const now = Date.now()
    const id =
      existingId ?? createHash('sha1').update(`${now}:${bounded}`).digest('hex').slice(0, 16)
    const html = boundedFlavor(opts.html)
    const rtf = boundedFlavor(opts.rtf)
    const next: PersistedEntry = {
      id,
      cipher: this.encrypt(bounded),
      createdAt: now,
      charCount: bounded.length,
      pinned: existingPinned || opts.pinned === true,
      kind: 'text',
      ...(html ? { htmlCipher: this.encrypt(html) } : {}),
      ...(rtf ? { rtfCipher: this.encrypt(rtf) } : {})
    }
    entries.unshift(next)
    this.evictOverflow(entries)
    this.save()
    return this.toEntry(next)
  }

  /**
   * 写入图片条目：PNG 落盘到 images 目录，内容哈希去重并提升到最前。
   * 重复复制同一张图不会重置既有 OCR 结果；新条目 ocrStatus 为 pending。
   */
  addImage(
    png: Buffer,
    meta: { width?: number; height?: number; pinned?: boolean } = {}
  ): ClipboardEntry | null {
    if (!Buffer.isBuffer(png) || png.length === 0 || png.length > MAX_CLIPBOARD_IMAGE_BYTES) {
      return null
    }
    const hash = createHash('sha1').update(png).digest('hex')
    const id = `img-${hash.slice(0, 16)}`
    const entries = this.load()
    const existingIdx = entries.findIndex((e) => e.id === id && kindOf(e) === 'image')
    let existing: PersistedEntry | undefined
    if (existingIdx >= 0) existing = entries.splice(existingIdx, 1)[0]
    const imageFile = `${id}.png`
    const targetPath = this.safeImagePath(imageFile)
    if (!targetPath) return null
    try {
      mkdirSync(this.imagesDir, { recursive: true })
      writeFileSync(targetPath, png)
    } catch {
      return null
    }
    const next: PersistedEntry = {
      id,
      cipher: '',
      createdAt: Date.now(),
      charCount: 0,
      pinned: existing ? existing.pinned === true : meta.pinned === true,
      kind: 'image',
      imageFile,
      ...(typeof meta.width === 'number' && meta.width > 0 ? { width: meta.width } : {}),
      ...(typeof meta.height === 'number' && meta.height > 0 ? { height: meta.height } : {}),
      ocrStatus: existing?.ocrStatus ?? 'pending',
      ...(existing?.ocrCipher ? { ocrCipher: existing.ocrCipher } : {})
    }
    entries.unshift(next)
    this.evictOverflow(entries)
    this.save()
    return this.toEntry(next)
  }

  /** 回填图片 OCR 结果（空文本表示识别成功但图中无字） */
  setOcr(id: string, status: ClipboardOcrStatus, text?: string): ClipboardEntry | null {
    const target = this.load().find((e) => e.id === id && kindOf(e) === 'image')
    if (!target) return null
    target.ocrStatus = status
    if (status === 'done' && text && text.trim()) {
      const bounded = text.trim().slice(0, MAX_OCR_TEXT_LENGTH)
      target.ocrCipher = this.encrypt(bounded)
    } else if (status !== 'done' || !text || !text.trim()) {
      delete target.ocrCipher
    }
    this.save()
    return this.toEntry(target)
  }

  /** 待（或中断未完成）OCR 的图片条目，用于启动时续跑 */
  pendingOcr(limit = 10): ClipboardEntry[] {
    const result: ClipboardEntry[] = []
    for (const p of this.sort(this.load())) {
      if (kindOf(p) !== 'image') continue
      if (p.ocrStatus === 'done') continue
      if (!p.imageFile) continue
      const path = this.safeImagePath(p.imageFile)
      if (!path || !existsSync(path)) continue
      result.push(this.toEntry(p))
      if (result.length >= limit) break
    }
    return result
  }

  /** 图片条目的本地文件绝对路径（仅限 images 目录内且文件存在） */
  resolveImagePath(id: string): string | null {
    const p = this.load().find((e) => e.id === id && kindOf(e) === 'image')
    if (!p) return null
    const path = this.safeImagePath(p.imageFile)
    if (!path || !existsSync(path)) return null
    return path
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
      if (kindOf(e) !== 'text') continue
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
        pinned: item.pinned === true,
        kind: 'text'
      })
      added += 1
    }
    if (added === 0) return 0
    const sorted = this.sort(entries)
    const kept = sorted.slice(0, this.maxItems)
    for (const removed of sorted.slice(this.maxItems)) this.unlinkImageOf(removed)
    this.entries = kept
    this.save()
    return added
  }

  remove(id: string): boolean {
    const entries = this.load()
    const idx = entries.findIndex((e) => e.id === id)
    if (idx < 0) return false
    const [removed] = entries.splice(idx, 1)
    if (removed) this.unlinkImageOf(removed)
    this.save()
    return true
  }

  clear(keepPinned = true): number {
    const entries = this.load()
    const before = entries.length
    const kept = keepPinned ? entries.filter((e) => e.pinned) : []
    for (const e of entries) {
      if (!kept.includes(e)) this.unlinkImageOf(e)
    }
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

  stats(): { total: number; pinned: number; bytes: number; images: number; ocrDone: number } {
    const entries = this.load()
    let bytes = 0
    let images = 0
    let ocrDone = 0
    for (const e of entries) {
      bytes +=
        e.cipher.length +
        (e.htmlCipher?.length ?? 0) +
        (e.rtfCipher?.length ?? 0) +
        (e.ocrCipher?.length ?? 0)
      if (kindOf(e) === 'image') {
        images += 1
        if (e.ocrStatus === 'done') ocrDone += 1
      }
    }
    return {
      total: entries.length,
      pinned: entries.filter((e) => e.pinned).length,
      bytes,
      images,
      ocrDone
    }
  }
}

export const CLIPBOARD_HISTORY_ENABLED_KEY = 'frond.clipboardHistory.enabled'

export const clipboardHistoryService = new ClipboardHistoryStore()
