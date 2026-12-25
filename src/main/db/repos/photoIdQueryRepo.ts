/**
 * 按 id 批量取、按标签名筛选、收藏入口。
 * getBase/getAll/loadPhoto/updatePhoto 由 PhotoRepository 以回调注入。
 */
import type Database from 'better-sqlite3'
import { chunkIds } from '../repo'
import { PHOTO_SELECT, type Photo, type PhotoRow } from './photoTypes'
import { fromRow, getTagsForIds } from './photoRowMapper'

type GetBase = (where: string, orderBy: string, params?: unknown[]) => Photo[]

/** 按 id 批量取（导出/拖出等），保持入参顺序，标签一次批量解析；分块防参数超限 */
export function getPhotosByIds(db: Database.Database, ids: string[]): Photo[] {
  if (ids.length === 0) return []
  const byId = new Map<string, PhotoRow>()
  for (const chunk of chunkIds(ids)) {
    const placeholders = chunk.map(() => '?').join(',')
    const rows = db
      .prepare(`${PHOTO_SELECT} WHERE id IN (${placeholders})`)
      .all(chunk) as PhotoRow[]
    for (const r of rows) byId.set(r.id, r)
  }
  const tagMap = getTagsForIds(db, ids)
  return ids
    .map((id) => {
      const r = byId.get(id)
      return r ? fromRow(r, tagMap.get(r.id) ?? []) : undefined
    })
    .filter((p): p is Photo => !!p)
}

/** 按标签名筛选（全部包含）——Set 交集，避免 O(n×m) includes（审查修复） */
export function filterPhotosByTags(
  db: Database.Database,
  getAll: () => Photo[],
  getBase: GetBase,
  tags: string[]
): Photo[] {
  if (tags.length === 0) return getAll()
  let result: Set<string> | null = null
  const byTag = db.prepare(
    `SELECT pt.photo_id AS id
       FROM photo_tags pt
       JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
       WHERE LOWER(tt.name) = LOWER(?)`
  )
  for (const name of tags) {
    const ids = new Set((byTag.all(name) as Array<{ id: string }>).map((r) => r.id))
    if (result === null) {
      result = ids
    } else {
      const prev = result
      result = new Set([...prev].filter((id) => ids.has(id)))
    }
    if (result.size === 0) break
  }
  if (!result || result.size === 0) return []
  // 结果集分块取（防 IN 参数超限）；块内各自有序，拼接后需统一按
  // imported_at DESC 重排，否则跨块整体顺序错乱（分块拼接的常见坑）
  const resultIds = Array.from(result)
  const out: Photo[] = []
  for (const chunk of chunkIds(resultIds)) {
    const placeholders = chunk.map(() => '?').join(',')
    out.push(
      ...getBase(`deleted_at IS NULL AND id IN (${placeholders})`, 'imported_at DESC', chunk)
    )
  }
  out.sort((a, b) => b.importedAt - a.importedAt)
  return out
}

export function getFavoritePhotos(getBase: GetBase): Photo[] {
  return getBase('deleted_at IS NULL AND is_favorite = 1', 'imported_at DESC')
}

export function toggleFavorite(
  loadPhoto: (id: string) => Photo | undefined,
  updatePhoto: (id: string, updates: { isFavorite: boolean }) => Photo | undefined,
  id: string
): Photo | undefined {
  const existing = loadPhoto(id)
  if (!existing) return undefined
  return updatePhoto(id, { isFavorite: !existing.isFavorite })
}
