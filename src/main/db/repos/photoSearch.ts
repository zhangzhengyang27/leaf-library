/**
 * PhotoRepository · 关键词搜索（FTS/bigram/LIKE 混合）与相关性排名分页。
 * 从 PhotoRepository.ts 拆出，仅通过 db + Photo 加载回调协作。
 */
import type Database from 'better-sqlite3'
import { now } from '../repo'
import { decodePageCursor, encodePageCursor } from '../pageCursor'
import { nearestWord, queryToken, synonymVariants, toSimplified } from '../searchAlias'
import type { Photo, PhotoPage, PhotoRow } from './photoTypes'

type GetBase = (where: string, order: string, params?: unknown[]) => Photo[]
type GetBaseIds = (where: string, order: string, params?: unknown[]) => string[]

export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** 合并多路检索结果：保留前一组顺序，后组只补 id 不重复的项 */
function mergePhotos(primary: Photo[], extra: Photo[]): Photo[] {
  if (extra.length === 0) return primary
  const seen = new Set(primary.map((p) => p.id))
  const out = primary.slice()
  for (const p of extra) {
    if (!seen.has(p.id)) {
      seen.add(p.id)
      out.push(p)
    }
  }
  return out
}

/** id 版 mergePhotos：保留前一组顺序，后组只补不重复的 id */
function mergeIds(primary: string[], extra: string[]): string[] {
  if (extra.length === 0) return primary
  const seen = new Set(primary)
  const out = primary.slice()
  for (const id of extra) {
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/**
 * 全文搜索（文件名 / 描述 / OCR 文本 / 标签名）。
 *
 * 混合策略：
 * - ≥3 字符：走 FTS5 trigram 索引（m014），子串语义与旧 LIKE 等价且对 CJK 有效，
 *   大库下把 O(n) 全表扫降为索引查找；标签名不在 FTS 内，保持 LIKE EXISTS 并联。
 * - 1-2 字符（中文短词常见）或 FTS 异常：回退旧 LIKE 路径（trigram 最短匹配 3 字符）。
 */
export function searchPhotosQuery(
  db: Database.Database,
  getBase: GetBase,
  query: string,
  opts?: { alias?: boolean }
): Photo[] {
  const kw = query.trim()
  if (kw === '') return []
  const primary = searchPhotosCore(getBase, kw, opts?.alias !== false)
  if (opts?.alias === false) return primary
  // D-04：繁体查询折简体再搜一次，结果按主查询优先合并。
  const simplified = toSimplified(kw)
  let merged = primary
  if (simplified !== kw) merged = mergePhotos(merged, searchPhotosCore(getBase, simplified))
  if (merged.length > 0) return merged
  // D-04：同义词（海报↔poster 等）只在零结果时兜底，避免扩张淹没原词。
  for (const variant of synonymVariants(kw)) {
    const extra = searchPhotosCore(getBase, variant)
    if (extra.length > 0) return mergePhotos(merged, extra)
  }
  // D-04：轻量拼写纠错（仅 ASCII、零结果、候选文件名 5,000 行内）。
  const corrected = suggestSearchCorrection(db, kw)
  if (corrected) return searchPhotosCore(getBase, corrected)
  return merged
}

/** 实际检索策略；别名包装只在 searchPhotos 外层做，避免递归扩张。 */
function searchPhotosCore(getBase: GetBase, kw: string, allowAlias = true): Photo[] {
  const len = [...kw].length
  const ascii = /^[a-z0-9]+$/i.test(kw)
  if ((len === 2 && allowAlias) || (allowAlias && ascii && len >= 3)) {
    const viaBigram = searchViaBigram(getBase, kw)
    if (viaBigram && viaBigram.length > 0) {
      // ASCII ≥3 同时跑 trigram：bigram 命中拼音别名，trigram 命中英文原名。
      if (!ascii) return viaBigram
      const viaFts = searchViaFts(getBase, kw)
      return viaFts ? mergePhotos(viaBigram, viaFts) : viaBigram
    }
  }
  if (len >= 3) {
    const viaFts = searchViaFts(getBase, kw)
    if (viaFts) return viaFts
  }
  return searchViaLike(getBase, kw)
}

/** 零结果时从文件名里找汉明距离 1 的 ASCII 词；读 5,000 行封顶，避免大库拖慢。 */
function suggestSearchCorrection(db: Database.Database, kw: string): string | null {
  if (!/^[a-z0-9]{4,}$/i.test(kw)) return null
  try {
    const rows = db
      .prepare(
        `SELECT file_name FROM photo_photos WHERE deleted_at IS NULL ORDER BY imported_at DESC LIMIT 5000`
      )
      .all() as Array<{ file_name: string }>
    const tokens = new Set<string>()
    for (const row of rows) {
      for (const token of String(row.file_name)
        .toLowerCase()
        .split(/[^a-z0-9]+/)) {
        if (token.length >= 4) tokens.add(token)
      }
    }
    return nearestWord(kw, tokens)
  } catch {
    return null
  }
}

/**
 * D-03：2 字查询走 bigram FTS。标签名仍用 LIKE 并联（标签不在 bigram 表里）。
 * 失败返回 null，由 searchPhotos 回退 LIKE，保证索引损坏时搜索不中断。
 */
function buildBigramWhere(kw: string): { where: string; params: unknown[] } | null {
  const token = queryToken(kw)
  if (!token) return null
  // ASCII 查询用前缀匹配：全拼 chengshi 命中 chengshiyejing，首字母 cs 命中 csyj。
  const escaped = token.replace(/"/g, '""')
  const match = /^[a-z0-9]+$/i.test(token) ? `"${escaped}"*` : `"${escaped}"`
  const likeKw = `%${escapeLike(kw)}%`
  return {
    where: `deleted_at IS NULL AND (
           rowid IN (SELECT rowid FROM photo_bigram_fts WHERE photo_bigram_fts MATCH ?)
           OR EXISTS (
             SELECT 1 FROM photo_tags pt
             JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
             WHERE pt.photo_id = photo_photos.id AND tt.name LIKE ? ESCAPE '\\'
           )
         )`,
    params: [match, likeKw]
  }
}

function searchViaBigram(getBase: GetBase, kw: string): Photo[] | null {
  try {
    const built = buildBigramWhere(kw)
    if (!built) return null
    return getBase(built.where, 'imported_at DESC', built.params)
  } catch (e) {
    console.warn('[PhotoRepository] bigram search failed, fallback to LIKE:', (e as Error).message)
    return null
  }
}

function searchIdsViaBigram(getBaseIds: GetBaseIds, kw: string): string[] | null {
  try {
    const built = buildBigramWhere(kw)
    if (!built) return null
    return getBaseIds(built.where, 'imported_at DESC', built.params)
  } catch (e) {
    console.warn('[PhotoRepository] bigram search failed, fallback to LIKE:', (e as Error).message)
    return null
  }
}

/** FTS 路径。MATCH 参数用短语转义（内部双引号翻倍），任何用户输入都不会构成 FTS 语法 */
function buildFtsWhere(kw: string): { where: string; params: unknown[] } {
  const match = `"${kw.replace(/"/g, '""')}"`
  const likeKw = `%${escapeLike(kw)}%`
  return {
    where: `deleted_at IS NULL AND (
           rowid IN (SELECT rowid FROM photo_fts WHERE photo_fts MATCH ?)
           OR EXISTS (
             SELECT 1 FROM photo_tags pt
             JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
             WHERE pt.photo_id = photo_photos.id AND tt.name LIKE ? ESCAPE '\\'
           )
         )`,
    params: [match, likeKw]
  }
}

function searchViaFts(getBase: GetBase, kw: string): Photo[] | null {
  try {
    const built = buildFtsWhere(kw)
    return getBase(built.where, 'imported_at DESC', built.params)
  } catch (e) {
    // 极端情况下索引损坏也不应让搜索功能失败：退回 LIKE
    console.warn('[PhotoRepository] FTS search failed, fallback to LIKE:', (e as Error).message)
    return null
  }
}

function searchIdsViaFts(getBaseIds: GetBaseIds, kw: string): string[] | null {
  try {
    const built = buildFtsWhere(kw)
    return getBaseIds(built.where, 'imported_at DESC', built.params)
  } catch (e) {
    console.warn('[PhotoRepository] FTS search failed, fallback to LIKE:', (e as Error).message)
    return null
  }
}

function buildLikeWhere(kw: string): { where: string; params: unknown[] } {
  const kwLike = `%${escapeLike(kw)}%`
  return {
    where: `deleted_at IS NULL AND (
         file_name LIKE ? ESCAPE '\\'
         OR (description IS NOT NULL AND description LIKE ? ESCAPE '\\')
         OR (ocr_text IS NOT NULL AND ocr_text LIKE ? ESCAPE '\\')
         OR (doc_text IS NOT NULL AND doc_text LIKE ? ESCAPE '\\')
         OR EXISTS (
           SELECT 1 FROM photo_tags pt
           JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
           WHERE pt.photo_id = photo_photos.id AND tt.name LIKE ? ESCAPE '\\'
         )
       )`,
    params: [kwLike, kwLike, kwLike, kwLike, kwLike]
  }
}

function searchViaLike(getBase: GetBase, kw: string): Photo[] {
  const built = buildLikeWhere(kw)
  return getBase(built.where, 'imported_at DESC', built.params)
}

function searchIdsViaLike(getBaseIds: GetBaseIds, kw: string): string[] {
  const built = buildLikeWhere(kw)
  return getBaseIds(built.where, 'imported_at DESC', built.params)
}

/** 与 searchPhotos 同口径，只返回 id（排名分页只需要 id，避免加载并映射整批 Photo） */
function searchIdsCore(getBaseIds: GetBaseIds, kw: string, allowAlias = true): string[] {
  const len = [...kw].length
  const ascii = /^[a-z0-9]+$/i.test(kw)
  if ((len === 2 && allowAlias) || (allowAlias && ascii && len >= 3)) {
    const viaBigram = searchIdsViaBigram(getBaseIds, kw)
    if (viaBigram && viaBigram.length > 0) {
      if (!ascii) return viaBigram
      const viaFts = searchIdsViaFts(getBaseIds, kw)
      return viaFts ? mergeIds(viaBigram, viaFts) : viaBigram
    }
  }
  if (len >= 3) {
    const viaFts = searchIdsViaFts(getBaseIds, kw)
    if (viaFts) return viaFts
  }
  return searchIdsViaLike(getBaseIds, kw)
}

export function searchPhotoIdsQuery(
  db: Database.Database,
  getBaseIds: GetBaseIds,
  query: string,
  opts?: { alias?: boolean }
): string[] {
  const kw = query.trim()
  if (kw === '') return []
  const primary = searchIdsCore(getBaseIds, kw, opts?.alias !== false)
  if (opts?.alias === false) return primary
  const simplified = toSimplified(kw)
  let merged = primary
  if (simplified !== kw) merged = mergeIds(merged, searchIdsCore(getBaseIds, simplified))
  if (merged.length > 0) return merged
  for (const variant of synonymVariants(kw)) {
    const extra = searchIdsCore(getBaseIds, variant)
    if (extra.length > 0) return mergeIds(merged, extra)
  }
  const corrected = suggestSearchCorrection(db, kw)
  if (corrected) return searchIdsCore(getBaseIds, corrected)
  return merged
}

/**
 * D-02：搜索相关性排序（置顶 + 评分 + 时间衰减）。
 *
 * 关键词权重：文件名精确 > 文件名前缀 > 文件名包含 > 标签 > 备注 > OCR > 文档正文 > URL；
 * 置顶 + 最近 30 天导入作为加分项。动态分数不适合 keyset 游标，排名搜索用
 * 偏移游标（ks[0] = offset，仅在本路径内解释）翻页；非法游标降级回首页。
 */
export function getSearchPageRankedQuery(
  db: Database.Database,
  getBaseIds: GetBaseIds,
  loadPhotos: (rows: PhotoRow[]) => Photo[],
  opts: {
    where: string
    params?: unknown[]
    query: string
    limit?: number
    alias?: boolean
    cursor?: string | null
  }
): PhotoPage {
  const q = opts.query.trim().toLowerCase()
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 100), 1), 500)
  if (!q) return { items: [], nextCursor: null, total: 0 }
  const offsetRaw = opts.cursor ? decodePageCursor(opts.cursor)?.ks?.[0] : 0
  const offset =
    typeof offsetRaw === 'number' && Number.isInteger(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0
  // D-04：先用别名检索收窄候选集（拼音/繁简/同义词/纠错都在 searchPhotos 口径内），
  // 再做相关性打分；只查 id，避免为排名分页加载并映射整批 Photo（含标签 JOIN）。
  const matchedIds = searchPhotoIdsQuery(db, getBaseIds, q, { alias: opts.alias !== false }).slice(
    0,
    5000
  )
  if (matchedIds.length === 0) return { items: [], nextCursor: null, total: 0 }
  const idPlaceholders = matchedIds.map(() => '?').join(',')
  const where = `(${opts.where}) AND photo_photos.id IN (${idPlaceholders})`
  const like = `%${escapeLike(q)}%`
  const prefix = `${escapeLike(q)}%`
  const recentCutoff = now() - 30 * 24 * 60 * 60 * 1000
  const scoreParams = [q, prefix, like, like, like, like, like, like, recentCutoff]
  const scoreSql = `(
      CASE WHEN LOWER(file_name) = ? THEN 120
           WHEN LOWER(file_name) LIKE ? ESCAPE '\\' THEN 80
           WHEN LOWER(file_name) LIKE ? ESCAPE '\\' THEN 45
           ELSE 0 END
      + CASE WHEN EXISTS (
          SELECT 1 FROM photo_tags pt JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
          WHERE pt.photo_id = photo_photos.id AND LOWER(tt.name) LIKE ? ESCAPE '\\'
        ) THEN 55 ELSE 0 END
      + CASE WHEN LOWER(COALESCE(description, '')) LIKE ? ESCAPE '\\' THEN 20 ELSE 0 END
      + CASE WHEN LOWER(COALESCE(ocr_text, '')) LIKE ? ESCAPE '\\' THEN 10 ELSE 0 END
      + CASE WHEN LOWER(COALESCE(doc_text, '')) LIKE ? ESCAPE '\\' THEN 6 ELSE 0 END
      + CASE WHEN LOWER(COALESCE(source_url, '')) LIKE ? ESCAPE '\\' THEN 3 ELSE 0 END
      + CASE WHEN pinned_at IS NOT NULL THEN 25 ELSE 0 END
      + CASE WHEN imported_at > ? THEN 5 ELSE 0 END
    )`
  const whereParams = [...(opts.params ?? []), ...matchedIds]
  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM photo_photos WHERE ${where}`).get(...whereParams) as {
      n: number
    }
  ).n
  const rows = db
    .prepare(
      `SELECT photo_photos.* FROM photo_photos
         WHERE ${where}
         ORDER BY (pinned_at IS NOT NULL) DESC, ${scoreSql} DESC, imported_at DESC,
                  photo_photos.rowid DESC
         LIMIT ? OFFSET ?`
    )
    .all(...whereParams, ...scoreParams, limit + 1, offset) as PhotoRow[]
  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  return {
    items: loadPhotos(pageRows),
    nextCursor: hasMore ? encodePageCursor({ r: 0, ks: [offset + limit] }) : null,
    total
  }
}
