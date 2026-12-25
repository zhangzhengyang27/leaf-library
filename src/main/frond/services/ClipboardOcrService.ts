/**
 * Frond · 剪贴板图片 OCR 队列
 *
 * 复用 Leaf 既有 Tesseract 引擎（`src/main/services/OcrService.ts`），对剪贴板图片条目
 * 串行异步识别并回填 `ocrText / ocrStatus`；失败标记 failed 不阻塞历史列表。
 * 同一 id 合并等待者，启动时可续跑上次中断的 pending 条目。
 */
import { readFile } from 'node:fs/promises'
import { ocrService } from '../../services/OcrService'
import {
  clipboardHistoryService,
  MAX_OCR_TEXT_LENGTH,
  type ClipboardEntry
} from './ClipboardHistoryService'

export class ClipboardOcrService {
  private readonly queue: string[] = []
  private readonly waiters = new Map<string, Array<(entry: ClipboardEntry | null) => void>>()
  private processing = false

  /** 入队并返回识别完成后的条目；同一 id 重复调用会复用同一次任务结果 */
  enqueue(id: string): Promise<ClipboardEntry | null> {
    const existing = this.waiters.get(id)
    if (existing) {
      return new Promise((resolve) => existing.push(resolve))
    }
    return new Promise((resolve) => {
      this.waiters.set(id, [resolve])
      this.queue.push(id)
      void this.drain()
    })
  }

  /** 后台入队（不等待结果） */
  enqueueInBackground(id: string): void {
    void this.enqueue(id)
  }

  /** 续跑历史中未完成的图片条目（应用重启后恢复 pending / failed 手动重试前的自动补偿） */
  resumePending(): void {
    for (const entry of clipboardHistoryService.pendingOcr(20)) {
      this.enqueueInBackground(entry.id)
    }
  }

  private async drain(): Promise<void> {
    if (this.processing) return
    this.processing = true
    try {
      while (this.queue.length > 0) {
        const id = this.queue.shift()!
        let entry: ClipboardEntry | null = null
        try {
          entry = await this.process(id)
        } catch {
          entry = clipboardHistoryService.setOcr(id, 'failed')
        } finally {
          const list = this.waiters.get(id) ?? []
          this.waiters.delete(id)
          for (const resolve of list) resolve(entry)
        }
      }
    } finally {
      this.processing = false
    }
  }

  private async process(id: string): Promise<ClipboardEntry | null> {
    const entry = clipboardHistoryService.get(id)
    if (!entry || entry.kind !== 'image') return entry
    const path = clipboardHistoryService.resolveImagePath(id)
    if (!path) return clipboardHistoryService.setOcr(id, 'failed')
    try {
      const buf = await readFile(path)
      const result = await ocrService.recognizeImageBuffer(buf)
      const text = result.text.trim().slice(0, MAX_OCR_TEXT_LENGTH)
      return clipboardHistoryService.setOcr(id, 'done', text || undefined)
    } catch {
      return clipboardHistoryService.setOcr(id, 'failed')
    }
  }
}

export const clipboardOcrService = new ClipboardOcrService()
