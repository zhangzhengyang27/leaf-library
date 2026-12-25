import type Database from 'better-sqlite3'
import type { Migration } from '.'

/**
 * 034（D-12）：OCR 置信度。
 *
 * tesseract 的 `data.confidence` 是 0–100；旧行保持 NULL（未记录，不误判为低置信）。
 * UI 用它给“识别结果可能不准，建议核对”的提示，不改变 ocr_text 的可搜索语义。
 */
export const m034_ocr_confidence: Migration = {
  version: 34,
  name: 'ocr_confidence',
  up(db: Database.Database) {
    db.exec(`ALTER TABLE photo_photos ADD COLUMN ocr_confidence INTEGER`)
  }
}
