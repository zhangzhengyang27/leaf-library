import type Database from 'better-sqlite3'

/**
 * D-10/H-03：拍摄时间 keyset 排序专用表达式索引。
 *
 * 查询用 `COALESCE(taken_at, 0)` 把无 EXIF 的行归到 0（keyset 不做 NULL 比较），
 * 普通 `taken_at DESC` 索引用不上表达式；这里补 partial 索引，覆盖活跃素材的
 * 「拍摄日期」排序。ASC 通过反向扫同一索引即可。
 */
export const m031_taken_sort_index = {
  version: 31,
  name: 'taken_sort_index',
  up(db: Database.Database): void {
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_photo_photos_taken_sort
         ON photo_photos(COALESCE(taken_at, 0), imported_at)
       WHERE deleted_at IS NULL`
    )
  }
}
