/**
 * Leaf × Frond · 截图索引 OCR 回填服务
 *
 * 复用 Leaf 既有 OCR 引擎（`src/main/services/OcrService.ts`，tesseract.js 离线识别），
 * 对 `frond_shot_index` 中 ocr_status = 'pending' 的行逐张识别并回填 ocr_text。
 * 识别失败标记为 failed，不阻塞启动器检索。
 */
import { readFile } from 'node:fs/promises'
import { ocrService } from '../../services/OcrService'
import { shotIndexRepository } from '../db/repos/ShotIndexRepository'

export interface ShotOcrBackfillResult {
  processed: number
  done: number
  failed: number
  pending: number
}

let running = false

export async function backfillShotOcr(limit = 5): Promise<ShotOcrBackfillResult> {
  if (running)
    return { processed: 0, done: 0, failed: 0, pending: shotIndexRepository.stats().pending }
  running = true
  let done = 0
  let failed = 0
  let processed = 0
  try {
    const batch = shotIndexRepository.getPending(Math.max(1, Math.min(limit, 20)))
    for (const item of batch) {
      processed += 1
      try {
        const buf = await readFile(item.filePath)
        const result = await ocrService.recognizeImageBuffer(buf)
        const text = result.text.trim()
        if (text.length > 0) {
          shotIndexRepository.updateOcr(item.filePath, 'done', text.slice(0, 20000))
          done += 1
        } else {
          shotIndexRepository.updateOcr(item.filePath, 'failed', null)
          failed += 1
        }
      } catch {
        shotIndexRepository.updateOcr(item.filePath, 'failed', null)
        failed += 1
      }
    }
  } finally {
    running = false
  }
  return {
    processed,
    done,
    failed,
    pending: shotIndexRepository.stats().pending
  }
}
