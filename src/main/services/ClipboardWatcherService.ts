/**
 * Leaf · ClipboardWatcherService（F8：剪贴板常驻监听自动导入，对齐 Eagle）
 *
 * 1s 轮询剪贴板，内容指纹（文本 md5 / 图片 PNG md5）变化才处理：
 * - 文本：逐行解析绝对路径 / file:// URL（existsSync 过滤）→ 走 addPhotos 管线
 * - 文件复制：Windows 资源管理器只给 text/uri-list，同样解析其中的 file:// URL
 * - 图片位图：写 userData/clips/clipboard-<ts>-<rand>.png → 入库
 * 防回环：自身导入后 2s 内冻结轮询并刷新指纹（应用内「复制文件」不会二次导入）。
 *
 * 开关存 pref_preferences（key `clipboard:watch`，'1'/'0'，默认关）。
 * 接线自包含：registerClipboardWatchIpcHandlers() 内完成启动恢复与 will-quit 清理，
 * main/index.ts 无需感知（避免与并行开发的其他服务互相踩）。
 */
import { app, clipboard } from 'electron'
import { createHash, randomUUID } from 'crypto'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { NotificationService, NotificationType } from './NotificationService'
import { getAssetProcessingRef } from './assetProcessingRef'
import { activeSubdir } from '../modules/libraryRegistry'
import { photoStore } from '../stores'
import type { PhotoDataStore } from '../stores/PhotoDataStore'
import { prefRepository } from '../db/repos/PrefRepository'
import type { PrefRepository } from '../db/repos/PrefRepository'
import { extractPathsFromText } from '../utils/clipboardPaths'
import { getForegroundAppName, isAppExcluded, parseExcludedApps } from '../utils/foregroundApp'

const PREF_KEY = 'clipboard:watch'
/** C-09：全局暂停（监听仍开启，但不读取/导入新内容） */
const PAUSED_KEY = 'clipboard:paused'
/** C-09：前台应用命中这些名字时，本次剪贴板变化不导入（换行/逗号分隔） */
const EXCLUDED_APPS_KEY = 'clipboard:excludedApps'
const POLL_MS = 1000
/** 导入后冻结窗口（防回环） */
const FREEZE_MS = 2500
/** 单次文本解析路径上限 */
const MAX_PATHS = 200
/** C-09：单张剪贴板图片上限（避免超大截图长期占内存/磁盘） */
const MAX_IMAGE_BYTES = 50 * 1024 * 1024
/** 富文本 flavor 单条上限（与 ClipboardHistoryStore 的 MAX_RICH_FLAVOR_LENGTH 对齐） */
const MAX_RICH_FLAVOR_LENGTH = 100_000

export interface ClipboardRichFlavors {
  html?: string
  rtf?: string
}

export interface ClipboardHistorySink {
  /** 是否自动把新复制的文本/图片写入剪贴板历史 */
  enabled: () => boolean
  /** P-3 Paste-as：rich 为剪贴板里的 text/html、text/rtf flavor（可能缺省） */
  record: (text: string, rich?: ClipboardRichFlavors) => void
  /** 图片历史：PNG 原始字节（仅当 historySink 支持且历史开关开启时调用） */
  recordImage?: (png: Buffer) => void
}

export class ClipboardWatcherService {
  private timer: ReturnType<typeof setInterval> | null = null
  private lastFingerprint = ''
  private frozenUntil = 0
  private ticking = false
  private historySink: ClipboardHistorySink | null = null

  constructor(
    private readonly prefs: Pick<PrefRepository, 'get' | 'set'> = prefRepository,
    private readonly photos: Pick<PhotoDataStore, 'addPhotos'> = photoStore
  ) {}

  /** 注入剪贴板历史接收器（Frond 剪贴板历史）；注入/清空后自动调整轮询状态 */
  setHistorySink(sink: ClipboardHistorySink | null): void {
    this.historySink = sink
    this.refresh()
  }

  private isHistoryEnabled(): boolean {
    try {
      return this.historySink?.enabled() === true
    } catch {
      return false
    }
  }

  private shouldPoll(): boolean {
    return this.isEnabled() || this.isHistoryEnabled()
  }

  /** 按当前开关重建轮询：任一能力（素材自动导入 / 剪贴板历史）开启即运行 */
  refresh(): void {
    if (this.shouldPoll()) this.start()
    else this.stop()
  }

  isEnabled(): boolean {
    return this.prefs.get(PREF_KEY) === '1'
  }

  isPaused(): boolean {
    return this.prefs.get(PAUSED_KEY) === '1'
  }

  /** C-09：全局暂停/继续；继续时刷新基线，暂停期间复制的旧内容不会补导入 */
  setPaused(paused: boolean): void {
    this.prefs.set(PAUSED_KEY, paused ? '1' : '0')
    if (!paused) void this.refreshBaseline()
  }

  getState(): { enabled: boolean; paused: boolean } {
    return { enabled: this.isEnabled(), paused: this.isPaused() }
  }

  /** C-09：按应用排除；存原始文本，读取时再归一 */
  getExcludedApps(): string {
    return this.prefs.get(EXCLUDED_APPS_KEY) ?? ''
  }

  setExcludedApps(raw: string): string {
    const cleaned = [...new Set(parseExcludedApps(raw))].join('\n')
    this.prefs.set(EXCLUDED_APPS_KEY, cleaned)
    return cleaned
  }

  /** 当前剪贴板变化是否应跳过（前台应用在排除清单里） */
  async shouldSkipForForeground(): Promise<boolean> {
    const excluded = parseExcludedApps(this.getExcludedApps())
    if (excluded.length === 0) return false
    const app = await getForegroundAppName()
    return isAppExcluded(app, excluded)
  }

  setEnabled(on: boolean): void {
    this.prefs.set(PREF_KEY, on ? '1' : '0')
    if (on) this.start()
    else if (!this.isHistoryEnabled()) this.stop()
  }

  /** 启动时按偏好恢复 */
  init(): void {
    if (this.shouldPoll()) this.start()
  }

  start(): void {
    if (this.timer) return
    // 以启动瞬间的剪贴板为基线，避免开启瞬间把历史内容整个导入
    void this.refreshBaseline()
    this.timer = setInterval(() => void this.tick(), POLL_MS)
  }

  private async refreshBaseline(): Promise<void> {
    this.lastFingerprint = (await this.snapshot()).fingerprint
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Electron 44 剪贴板异步化+MIME 化：readImage/readBuffer 移除，图片统一走 image/png。
   *  指纹取「大小 + 头尾 64KB」分片哈希：平台 PNG 每次轮询都会全量给到，全量 md5 在
   *  大截图下每秒可到几十 ms（P2-27 审查关注点），分片对变更检测足够。
   *
   *  一次 snapshot 同时返回内容与指纹：tick 检测到变化后直接复用这份 buffer/text，
   *  不再为了入库二次读取剪贴板（原实现变化时会读 2~3 次）。 */
  private async snapshot(): Promise<{ fingerprint: string; text: string; png: Buffer | null }> {
    const text = await clipboard.readText()
    if (text) {
      return {
        fingerprint: 'text:' + createHash('md5').update(text).digest('hex'),
        text,
        png: null
      }
    }

    // 无纯文本时再读 MIME 列表：文件复制（Windows 资源管理器）只有 text/uri-list，
    // macOS Finder 还可能只给 public.file-url；两者一次 read() 拿全，避免同一轮多次访问剪贴板。
    let uriText = ''
    let png: Buffer | null = null
    try {
      for (const item of await clipboard.read()) {
        try {
          if (!uriText && item.types.includes('text/uri-list')) {
            const blob = (await item.getType('text/uri-list')) as Blob
            uriText = await blob.text()
          }
          // C-10：macOS Finder 多选复制走 public.file-url（每个 item 一条），
          // Chromium 在某些版本不给 text/uri-list；补读并合并。
          if (item.types.includes('public.file-url')) {
            const blob = (await item.getType('public.file-url')) as Blob
            const one = (await blob.text()).trim()
            if (one) uriText = uriText ? `${uriText}\n${one}` : one
          }
          if (!png && item.types.includes('image/png')) {
            const blob = (await item.getType('image/png')) as Blob
            const buf = Buffer.from(await blob.arrayBuffer())
            if (buf.length > 0) png = buf
          }
        } catch {
          // 单个 MIME 读失败不影响其它类型（macOS promise 尚未落盘时会抛）
        }
      }
    } catch {
      /* 无文本 / 图片内容 */
    }

    if (uriText.trim()) {
      return {
        fingerprint: 'uri:' + createHash('md5').update(uriText).digest('hex'),
        text: uriText,
        png: null
      }
    }
    if (!png) return { fingerprint: '', text: '', png: null }
    const head = png.subarray(0, 65536)
    const tail = png.length > 65536 ? png.subarray(png.length - 65536) : Buffer.alloc(0)
    const h = createHash('md5').update(head).update(tail).digest('hex')
    return { fingerprint: 'img:' + png.length + ':' + h, text: '', png }
  }

  private freeze(): void {
    this.frozenUntil = Date.now() + FREEZE_MS
    void this.refreshBaseline()
  }

  /**
   * 应用自身回写剪贴板（复制历史条目 / 粘贴直达 / 二维码解码）后调用：
   * 刷新基线并短时冻结，避免把自己的回写当成一次新复制。
   */
  markInternalWrite(): void {
    this.freeze()
  }

  /** 读取富文本 flavor（text/html、text/rtf）；超长/读取失败忽略 */
  private async readRichFlavors(): Promise<ClipboardRichFlavors> {
    const out: ClipboardRichFlavors = {}
    try {
      for (const item of await clipboard.read()) {
        for (const [mime, key] of [
          ['text/html', 'html'],
          ['text/rtf', 'rtf']
        ] as const) {
          if (out[key] || !item.types.includes(mime)) continue
          try {
            const blob = (await item.getType(mime)) as Blob
            const text = await blob.text()
            if (text && text.length <= MAX_RICH_FLAVOR_LENGTH) out[key] = text
          } catch {
            /* 单个 flavor 读失败忽略 */
          }
        }
      }
    } catch {
      /* 剪贴板不支持富文本读取 */
    }
    return out
  }

  private async tick(): Promise<void> {
    if (this.isPaused()) return
    if (Date.now() < this.frozenUntil || this.ticking) return
    this.ticking = true
    try {
      const snap = await this.snapshot()
      if (!snap.fingerprint || snap.fingerprint === this.lastFingerprint) return
      this.lastFingerprint = snap.fingerprint

      // C-09：前台应用在排除清单（如密码管理器/聊天工具）时丢弃这次变化
      if (await this.shouldSkipForForeground()) return

      // Frond 剪贴板历史：文本（含富文本 flavor）与图片均入历史，不依赖素材自动导入开关
      const historyOn = this.isHistoryEnabled()
      if (snap.text && historyOn) {
        try {
          const rich = await this.readRichFlavors()
          this.historySink?.record(snap.text, rich)
        } catch (err) {
          console.error('[ClipboardWatcher] history record failed:', err)
        }
      }
      if (snap.png && historyOn) {
        try {
          this.historySink?.recordImage?.(snap.png)
        } catch (err) {
          console.error('[ClipboardWatcher] history image record failed:', err)
        }
      }
      // 素材自动导入未开启时到此为止
      if (!this.isEnabled()) return

      const paths = snap.text ? extractPathsFromText(snap.text, existsSync, MAX_PATHS) : []
      if (paths.length > 0) {
        this.import(paths, `剪贴板 ${paths.length} 个文件`)
        return
      }
      if (snap.png) {
        if (snap.png.length > MAX_IMAGE_BYTES) {
          this.freeze()
          NotificationService.getInstance().show(
            NotificationType.WARNING,
            '剪贴板图片过大',
            `图片超过 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB，已跳过自动导入`
          )
          return
        }
        const file = this.saveImage(snap.png)
        this.import([file], '剪贴板图片')
      }
    } finally {
      this.ticking = false
    }
  }

  private saveImage(png: Buffer): string {
    const dir = activeSubdir('clips')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `clipboard-${Date.now()}-${randomUUID().slice(0, 8)}.png`)
    writeFileSync(file, png)
    return file
  }

  private import(paths: string[], label: string): void {
    try {
      const added = this.photos.addPhotos(paths)
      const processing = getAssetProcessingRef()
      for (const p of added) processing?.enqueue(p.id)
      this.freeze()
      if (added.length > 0) {
        NotificationService.getInstance().show(
          NotificationType.SUCCESS,
          '剪贴板自动导入',
          `已从${label}导入 ${added.length} 项`
        )
      }
    } catch (err) {
      console.error('[ClipboardWatcher] import failed:', err)
    }
  }
}

export const clipboardWatcherService = new ClipboardWatcherService()

// 应用退出清理（自包含，不依赖 main/index.ts 的 will-quit 链）
app.on('will-quit', () => {
  clipboardWatcherService.stop()
})
