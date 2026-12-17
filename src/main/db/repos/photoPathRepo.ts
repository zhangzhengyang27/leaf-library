/**
 * 按路径查询与回收站同路径恢复（路径白名单 / 重复导入判定 / 回收站预览）。
 * 由 PhotoRepository 转发。
 */
import type Database from 'better-sqlite3'
import { now } from '../repo'
import { PHOTO_SELECT, type Photo, type PhotoRow } from './photoTypes'
import { fromRow, getTagsForPhoto } from './photoRowMapper'

export function getPhotoByPath(db: Database.Database, filePath: string): Photo | undefined {
  const rows = db
    .prepare(`${PHOTO_SELECT} WHERE file_path = ? AND deleted_at IS NULL LIMIT 1`)
    .all(filePath) as PhotoRow[]
  return rows.length ? fromRow(rows[0], getTagsForPhoto(db, rows[0].id)) : undefined
}

/**
 * 路径是否已登记（含回收站软删行，且是 O(1) 索引式查询）。
 * 供 openPath/showInFolder/openWith 白名单使用：软删素材仍是用户导入过的文件，
 * 回收站右键「在访达中打开」必须继续可用（getPhotoByPath 会漏掉它们）。
 */
export function hasPhotoByPath(db: Database.Database, filePath: string): boolean {
  return !!db.prepare(`SELECT 1 FROM photo_photos WHERE file_path = ? LIMIT 1`).get(filePath)
}

/**
 * 这条路径是否是某条素材的**出处**（source_path，D-020 拷贝入库时记下）。
 * 白名单需要它：检查器「在访达中显示原件」跳的是这里，而拷贝行的 file_path 已经是库内副本，
 * 只查 hasPhotoByPath 会让那颗键点了没反应。025 迁移正好给 source_path 建了索引。
 */
export function hasPhotoBySourcePath(db: Database.Database, sourcePath: string): boolean {
  return !!db.prepare(`SELECT 1 FROM photo_photos WHERE source_path = ? LIMIT 1`).get(sourcePath)
}

/** 按路径取行，含回收站软删行（回收站素材预览 image://video://rawfile:// 用） */
export function getPhotoByPathIncludingDeleted(
  db: Database.Database,
  filePath: string
): Photo | undefined {
  const rows = db.prepare(`${PHOTO_SELECT} WHERE file_path = ? LIMIT 1`).all(filePath) as PhotoRow[]
  return rows.length ? fromRow(rows[0], getTagsForPhoto(db, rows[0].id)) : undefined
}

/**
 * 按「导入时的原始路径」查已入库素材，含回收站软删行。
 * 拷贝式入库的重复导入判定只能走这条：入库后 file_path 是库内那个副本路径，
 * 与用户再选一次的原路径对不上，光按 file_path 去重会拷出两份、建出两行。
 */
export function getPhotoBySourcePathIncludingDeleted(
  db: Database.Database,
  sourcePath: string
): Photo | undefined {
  // 同一 source_path 理论上可以有多行（先 add 成引用行、再导入、再迁移）。
  // 不写 ORDER BY 就是"命中哪行看 rowid 心情"，优先活跃行、其次最近导入的那条
  const rows = db
    .prepare(
      `${PHOTO_SELECT} WHERE source_path = ?
         ORDER BY (deleted_at IS NULL) DESC, imported_at DESC LIMIT 1`
    )
    .all(sourcePath) as PhotoRow[]
  return rows.length ? fromRow(rows[0], getTagsForPhoto(db, rows[0].id)) : undefined
}

/** 把回收站里的同路径素材恢复为活跃行（重新导入已软删路径时避免双行并存） */
export function restoreDeletedByPath(
  db: Database.Database,
  loadPhoto: (id: string) => Photo | undefined,
  filePath: string
): Photo | undefined {
  const row = db
    .prepare(`SELECT id FROM photo_photos WHERE file_path = ? AND deleted_at IS NOT NULL LIMIT 1`)
    .get(filePath) as { id: string } | undefined
  if (!row) return undefined
  db.prepare(`UPDATE photo_photos SET deleted_at = NULL, updated_at = ? WHERE id = ?`).run(
    now(),
    row.id
  )
  return loadPhoto(row.id)
}
