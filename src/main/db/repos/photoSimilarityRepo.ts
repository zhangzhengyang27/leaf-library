import type Database from 'better-sqlite3'
import { chunkIds } from '../repo'
import { clusterDuplicates, findSimilar, type PhashItem } from '../photoSimilarity'
import type { Photo } from './photoTypes'

export function getAllPhashItemsQuery(db: Database.Database): PhashItem[] {
  return db
    .prepare(`SELECT id, phash FROM photo_photos WHERE deleted_at IS NULL AND phash IS NOT NULL`)
    .all() as PhashItem[]
}

export function findSimilarPhotosQuery(
  db: Database.Database,
  getPhotoById: (id: string) => Photo | undefined,
  photoId: string,
  threshold = 10
): Array<{ photo: Photo; distance: number }> {
  const items = getAllPhashItemsQuery(db)
  if (!items.some((it) => it.id === photoId)) return []
  const matches = findSimilar(items, photoId, threshold)
  const out: Array<{ photo: Photo; distance: number }> = []
  for (const m of matches) {
    const photo = getPhotoById(m.id)
    if (photo) out.push({ photo, distance: m.distance })
  }
  return out
}

/**
 * 查重（F5，对齐 Eagle「扫描相似图片/扫描相同文件」+ 范围）：
 * - mode 'phash'（默认）：感知哈希汉明距离 ≤ threshold 聚类
 * - mode 'hash'：md5 精确分组
 * - photoIds：范围限定（当前视图/已选快照），缺省 = 全库
 * 返回 ≥2 张的组，大组优先。
 */
export function getDuplicatePhotoGroupsQuery(
  db: Database.Database,
  getPhotoById: (id: string) => Photo | undefined,
  threshold = 10,
  opts?: { mode?: 'phash' | 'hash'; photoIds?: string[] }
): Photo[][] {
  const mode = opts?.mode ?? 'phash'
  const scopeIds = opts?.photoIds

  if (mode === 'hash') {
    const params = scopeIds && scopeIds.length > 0 ? scopeIds : null
    const rows: Array<{ id: string; hash: string }> = []
    if (params) {
      for (const chunk of chunkIds(params)) {
        const placeholders = chunk.map(() => '?').join(',')
        rows.push(
          ...(db
            .prepare(
              `SELECT id, hash FROM photo_photos
               WHERE deleted_at IS NULL AND hash IS NOT NULL
                 AND id IN (${placeholders})`
            )
            .all(...chunk) as Array<{ id: string; hash: string }>)
        )
      }
    } else {
      rows.push(
        ...(db
          .prepare(
            `SELECT id, hash FROM photo_photos WHERE deleted_at IS NULL AND hash IS NOT NULL`
          )
          .all() as Array<{ id: string; hash: string }>)
      )
    }
    const byHash = new Map<string, string[]>()
    for (const r of rows) {
      const list = byHash.get(r.hash) ?? []
      list.push(r.id)
      byHash.set(r.hash, list)
    }
    const out: Photo[][] = []
    for (const ids of byHash.values()) {
      if (ids.length < 2) continue
      const photos = ids.map((id) => getPhotoById(id)).filter((p): p is Photo => p !== undefined)
      if (photos.length >= 2) out.push(photos)
    }
    return out.sort((a, b) => b.length - a.length)
  }

  let items = getAllPhashItemsQuery(db)
  if (scopeIds && scopeIds.length > 0) {
    const allow = new Set(scopeIds)
    items = items.filter((it) => allow.has(it.id))
  }
  if (items.length < 2) return []
  const groups = clusterDuplicates(items, threshold)
  const out: Photo[][] = []
  for (const group of groups) {
    const photos = group.map((id) => getPhotoById(id)).filter((p): p is Photo => p !== undefined)
    if (photos.length >= 2) out.push(photos)
  }
  // 大组优先
  return out.sort((a, b) => b.length - a.length)
}
