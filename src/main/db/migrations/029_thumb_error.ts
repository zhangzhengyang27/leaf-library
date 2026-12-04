import type Database from 'better-sqlite3'

/** B-20：记录缩略图/解码失败的机器可读原因，配合 thumb_status=2 供筛选与提示 */
export const m029_thumb_error: { version: number; name: string; up(db: Database.Database): void } = {
  version: 29,
  name: 'thumb_error',
  up(db) {
    const cols = db.prepare(`PRAGMA table_info(photo_photos)`).all() as Array<{ name: string }>
    if (!cols.some((c) => c.name === 'thumb_error')) {
      db.exec(`ALTER TABLE photo_photos ADD COLUMN thumb_error TEXT`)
    }
  }
}
