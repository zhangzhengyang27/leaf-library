/**
 * Leaf · OcrService（F12：图片文字识别，对齐 Eagle 图片内文字搜索）
 *
 * - 开关存 pref_preferences（key `ocr:enabled`，默认关）
 * - tesseract.js 在 node 环境自管 worker 线程；单并发 + 间隙让出，
 *   语言包首次使用时下载并缓存 userData/tessdata（失败静默，不影响导入主流程）
 * - 识别前 sharp 预处理：EXIF 自动旋转、长边 ≤1600、灰度、白底
 * - D-12：多语种/竖排语言可选；首次识别置信度低且文本很少时，
 *   自动尝试 90/180/270 度旋转，取置信度最高的一次；置信度落库供 UI 提示
 * - 识别结果写 photo_photos.ocr_text：NULL=未识别（待处理），''=已识别但无文字
 */
import { app } from 'electron'
import { join } from 'path'
import { readFile } from 'fs/promises'
import { prefRepository } from '../db/repos/PrefRepository'
import type { PrefRepository } from '../db/repos/PrefRepository'
import { photoRepository, type PhotoRepository } from '../db/repos/PhotoRepository'
import { withImageDecode } from '../utils/decodeSemaphore'

const PREF_KEY = 'ocr:enabled'
const LANG_PREF_KEY = 'ocr:languages'
const MIN_CONF_PREF_KEY = 'ocr:minConfidence'
const IDLE_YIELD_MS = 0
const DEFAULT_LANGUAGES = 'chi_sim+eng'
const DEFAULT_MIN_CONFIDENCE = 60
/** 低于此置信度且文本很少才试旋转；正常图不付 4 倍识别成本 */
const ROTATE_RETRY_BELOW = 55
const ROTATE_RETRY_MAX_CHARS = 8

/** D-12：可选语言；tesseract 语言码 + 竖排变体 */
export const OCR_LANGUAGE_OPTIONS = [
  { id: 'chi_sim', label: '简体中文' },
  { id: 'chi_tra', label: '繁体中文' },
  { id: 'eng', label: 'English' },
  { id: 'jpn', label: '日本語' },
  { id: 'kor', label: '한국어' },
  { id: 'chi_sim_vert', label: '简体竖排' },
  { id: 'jpn_vert', label: '日文竖排' }
] as const

export type OcrLanguage = (typeof OCR_LANGUAGE_OPTIONS)[number]['id']
const VALID_LANGUAGES = new Set<string>(OCR_LANGUAGE_OPTIONS.map((o) => o.id))

/** 归一化语言串：只保留已知语言、去重；空/非法回默认 `chi_sim+eng` */
export function normalizeOcrLanguages(raw: unknown): string {
  const parts =
    typeof raw === 'string'
      ? raw.split('+')
      : Array.isArray(raw)
        ? raw.filter((x): x is string => typeof x === 'string')
        : []
  const out: string[] = []
  for (const p of parts) {
    const id = p.trim()
    if (VALID_LANGUAGES.has(id) && !out.includes(id)) out.push(id)
  }
  return out.length > 0 ? out.join('+') : DEFAULT_LANGUAGES
}

export function normalizeMinConfidence(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_MIN_CONFIDENCE
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_MIN_CONFIDENCE
  return Math.max(0, Math.min(100, Math.round(n)))
}

type TesseractWorker = Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>
type OcrRepo = Pick<
  PhotoRepository,
  'getPhotoById' | 'updateOcrText' | 'listOcrPending' | 'setAnalysisStage'
>

interface OcrResult {
  text: string
  confidence: number
}

export class OcrService {
  private worker: TesseractWorker | null = null
  private workerLang = ''
  private queue: string[] = []
  private draining = false

  constructor(
    private readonly prefs: Pick<PrefRepository, 'get' | 'set'> = prefRepository,
    private readonly photos: OcrRepo = photoRepository
  ) {}

  isEnabled(): boolean {
    return this.prefs.get(PREF_KEY) === '1'
  }

  setEnabled(on: boolean): void {
    this.prefs.set(PREF_KEY, on ? '1' : '0')
    if (!on) {
      this.queue = []
      void this.terminate()
    }
  }

  getLanguages(): string {
    return normalizeOcrLanguages(this.prefs.get(LANG_PREF_KEY))
  }

  setLanguages(raw: unknown): void {
    const next = normalizeOcrLanguages(raw)
    if (next === this.getLanguages()) return
    this.prefs.set(LANG_PREF_KEY, next)
    void this.terminate()
  }

  getMinConfidence(): number {
    return normalizeMinConfidence(this.prefs.get(MIN_CONF_PREF_KEY))
  }

  setMinConfidence(raw: unknown): void {
    this.prefs.set(MIN_CONF_PREF_KEY, String(normalizeMinConfidence(raw)))
  }

  status(): {
    enabled: boolean
    pending: number
    ready: boolean
    languages: string[]
    minConfidence: number
  } {
    return {
      enabled: this.isEnabled(),
      pending: this.queue.length,
      ready: this.worker !== null,
      languages: this.getLanguages().split('+'),
      minConfidence: this.getMinConfidence()
    }
  }

  /** 缩略图完成的图片入队（未开启时忽略） */
  enqueue(photoId: string): void {
    if (!this.isEnabled() || this.queue.includes(photoId)) return
    this.queue.push(photoId)
    void this.drain()
  }

  /** 手动批量识别：把当前所有待识别图片入队，返回入队数 */
  runPending(limit = 500): number {
    if (!this.isEnabled()) return 0
    const items = this.photos.listOcrPending(limit)
    for (const it of items) this.enqueue(it.id)
    return items.length
  }

  async terminate(): Promise<void> {
    const w = this.worker
    this.worker = null
    this.workerLang = ''
    try {
      await w?.terminate()
    } catch {
      /* ignore */
    }
  }

  private async drain(): Promise<void> {
    if (this.draining) return
    this.draining = true
    try {
      while (this.queue.length > 0) {
        const id = this.queue.shift()
        if (id === undefined) break
        await this.recognize(id)
        // 让出事件循环：缩略图/导入永远优先
        await new Promise((res) => setTimeout(res, IDLE_YIELD_MS))
      }
    } finally {
      this.draining = false
    }
  }

  private async preprocess(filePath: string, angle = 0): Promise<Buffer> {
    const sharp = (await import('sharp')).default
    const input = await readFile(filePath)
    const base = sharp(input).flatten({ background: '#ffffff' })
    // 无角度时按 EXIF 自动旋转（手机竖拍最常见）；试旋转时用显式角度
    const rotated = angle ? base.rotate(angle) : base.rotate()
    return rotated
      .greyscale()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()
  }

  private async recognizeBuffer(buf: Buffer): Promise<OcrResult> {
    await this.ensureWorker()
    const { data } = await this.worker!.recognize(buf)
    return {
      text: (data.text ?? '').trim(),
      confidence:
        typeof data.confidence === 'number' && Number.isFinite(data.confidence)
          ? Math.max(0, Math.min(100, Math.round(data.confidence)))
          : 0
    }
  }

  /** D-13：扫描 PDF 逐页 OCR 复用同一个 worker；只入内存，不落 photo_ocr 队列 */
  async recognizeImageBuffer(buf: Buffer): Promise<OcrResult> {
    return this.recognizeBuffer(buf)
  }

  /** D-12：低置信且几乎没字时试 90/180/270，取最高置信度；结果是纯函数语义，可单测 */
  static bestOf(results: OcrResult[]): OcrResult {
    let best: OcrResult = { text: '', confidence: -1 }
    for (const r of results) {
      if (r.confidence > best.confidence) best = r
    }
    return best.confidence < 0 ? { text: '', confidence: 0 } : best
  }

  private async recognize(photoId: string): Promise<void> {
    const photo = this.photos.getPhotoById(photoId)
    if (!photo) return
    this.photos.setAnalysisStage(photoId, 'ocr', 'running')
    let workerReady = false
    try {
      const buf = await withImageDecode(() => this.preprocess(photo.filePath))
      await this.ensureWorker()
      workerReady = true
      let result = await this.recognizeBuffer(buf)
      if (result.confidence < ROTATE_RETRY_BELOW && result.text.length < ROTATE_RETRY_MAX_CHARS) {
        const candidates = [result]
        for (const angle of [90, 180, 270]) {
          const rotated = await withImageDecode(() => this.preprocess(photo.filePath, angle))
          candidates.push(await this.recognizeBuffer(rotated))
        }
        result = OcrService.bestOf(candidates)
      }
      this.photos.updateOcrText(photoId, result.text, result.text ? result.confidence : null)
      this.photos.setAnalysisStage(photoId, 'ocr', 'done')
    } catch (err) {
      console.warn('[Ocr] recognize failed:', photoId, err)
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500)
      this.photos.setAnalysisStage(photoId, 'ocr', 'failed', message)
      // 区分错误类别（审查 P2-26）：worker 创建/语言包下载失败是瞬时错误（离线首次启用），
      // 保留 ocr_text IS NULL 让下次重试；仅识别执行失败才落 '' 防止反复重试
      if (workerReady) {
        this.photos.updateOcrText(photoId, '')
      } else {
        console.warn('[Ocr] worker 初始化失败，保留待识别状态以便重试')
      }
    }
  }

  private async ensureWorker(): Promise<TesseractWorker> {
    const lang = this.getLanguages()
    if (this.worker && this.workerLang === lang) return this.worker
    await this.terminate()
    const { createWorker } = await import('tesseract.js')
    this.worker = await createWorker(lang, 1, {
      cachePath: join(app.getPath('userData'), 'tessdata'),
      logger: () => {}
    })
    this.workerLang = lang
    return this.worker
  }
}

export const ocrService = new OcrService()
