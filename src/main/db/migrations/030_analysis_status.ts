import type Database from 'better-sqlite3'

/** E-10：per-asset 分析状态（thumb/ocr/doc/vector/vision），JSON 存错误与时间 */
export const m030_analysis_status: {
  version: number
  name: string
  up(db: Database.Database): void
} = {
  version: 30,
  name: 'analysis_status',
  up(db) {
    const cols = db.prepare(`PRAGMA table_info(photo_photos)`).all() as Array<{ name: string }>
    if (!cols.some((c) => c.name === 'analysis_status')) {
      db.exec(`ALTER TABLE photo_photos ADD COLUMN analysis_status TEXT NOT NULL DEFAULT '{}'`)
    }
  }
}
