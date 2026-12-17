/**
 * PhotoRepository · keyset 分页与排序键定义（从 PhotoRepository.ts 拆出）。
 */
import type Database from 'better-sqlite3'
import { decodePageCursor, encodePageCursor } from '../pageCursor'
import type { Photo, PhotoPage, PhotoRow } from './photoTypes'

/**
 * 分页排序键（docs/PAGINATION_DESIGN.md §3）。
 * COLLATE 与游标比较一致（BINARY）；
 * taken_at 可空，keyset 下 NULL 比较是坑，未开放。
 * deleted_at 仅在 `deleted_at IS NOT NULL` 的 where 下使用（回收站），
 * 非空约束由查询侧保证（m015 部分索引配契约注释）。
 */
export type PageSortCol =
  | 'imported_at'
  | 'file_name'
  | 'file_size'
  | 'deleted_at'
  | 'rating'
  | 'modified'
  | 'created'
  | 'taken'
  | 'extension'
  | 'dimensions'
  | 'duration'

/** 阶段 3：排序键 → 非空键表达式（keyset 无 NULL 分组坑；extension 带名称次序键） */
const PAGE_SORT_KEYS: Record<PageSortCol, string[]> = {
  imported_at: ['imported_at'],
  file_name: ['file_name'],
  file_size: ['file_size'],
  deleted_at: ['deleted_at'],
  rating: ['rating'],
  modified: ['COALESCE(fs_modified_at, updated_at)'],
  // 表上没有 created_at（Photo.createdAt 映射自 imported_at），别照模型字段名写列名
  created: ['COALESCE(fs_created_at, taken_at, imported_at)'],
  // D-10：拍摄时间单独排序；NULL 归到 0（无 EXIF）不参与 keyset 的 NULL 比较
  taken: ['COALESCE(taken_at, 0)'],
  extension: ['file_ext', 'file_name'],
  dimensions: ['(COALESCE(width, 0) * COALESCE(height, 0))'],
  duration: ['COALESCE(duration_ms, 0)']
}

/** 置顶分组表达式（元组首位；Eagle 行为置顶恒在最前） */
const PAGE_PIN_EXPR = '(pinned_at IS NOT NULL)'

/** 泛化键链：字典序续页条件。exprs=[k0,k1..] vals 与之一一对应，rowidVal 为末位并列键值 */
function buildKeyChainCond(
  exprs: string[],
  vals: Array<string | number | null>,
  rowidVal: number,
  cmp: string
): { sql: string; params: unknown[] } {
  let sql = ''
  const params: unknown[] = []
  for (let i = exprs.length; i >= 0; i--) {
    const isRowid = i === exprs.length
    const expr = isRowid ? 'rowid' : exprs[i]!
    const val = isRowid ? rowidVal : vals[i]!
    if (i === exprs.length) {
      sql = `(${expr} ${cmp} ?)`
      params.unshift(val)
    } else {
      params.unshift(val, val)
      sql = `(${expr} ${cmp} ? OR (${expr} = ? AND ${sql}))`
    }
  }
  return { sql, params }
}

export function getPhotosPageQuery(
  db: Database.Database,
  loadPhotos: (rows: PhotoRow[]) => Photo[],
  opts: {
    where: string
    params?: unknown[]
    sort?: PageSortCol
    desc?: boolean
    cursor?: string | null
    limit?: number
  }
): PhotoPage {
  const sortCol = opts.sort ?? 'imported_at'
  const sortExprs = PAGE_SORT_KEYS[sortCol] ?? PAGE_SORT_KEYS['imported_at']
  const desc = opts.desc ?? true
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 100), 1), 500)
  const dir = desc ? 'DESC' : 'ASC'
  const cmp = desc ? '<' : '>'

  const conds = [opts.where]
  const params = [...(opts.params ?? [])]
  const decoded = opts.cursor ? decodePageCursor(opts.cursor) : null
  if (opts.cursor && !decoded) {
    console.warn('[PhotoRepository] invalid page cursor ignored, restart from first page')
  }
  if (decoded) {
    // 元组 = (pinned, k0, [k1], rowid)；旧游标无 ks → 主键单分量，p=0。
    // 键表达式一律取自 PAGE_SORT_KEYS[sortCol]（主进程查表），渲染层游标只携带值。
    const pinVal = decoded.p ?? 0
    const keyVals = (decoded.ks ?? (decoded.c != null ? [decoded.c] : [])).filter(
      (v): v is string | number | null =>
        v === null || typeof v === 'string' || typeof v === 'number'
    )
    if (keyVals.length !== sortExprs.length) {
      // 键值数量与排序键数量不符（旧格式游标 / 跨 sort 复用 / 篡改）：丢弃游标回到首页
      console.warn('[PhotoRepository] cursor key count mismatch, restart from first page')
    } else {
      const chain = buildKeyChainCond(sortExprs, keyVals, decoded.r, cmp)
      // 置顶分组恒在未置顶之前（DESC），不随 desc=false 翻转；组内/组间排序键仍按 dir
      conds.push(`((${PAGE_PIN_EXPR} < ?) OR (${PAGE_PIN_EXPR} = ? AND ${chain.sql}))`)
      params.push(pinVal, pinVal, ...chain.params)
    }
  }

  const baseParams = opts.params ?? []
  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM photo_photos WHERE ${opts.where}`).get(...baseParams) as {
      n: number
    }
  ).n

  const keySelects = sortExprs.map((e, i) => `, ${e} AS __k${i}`).join('')
  const orderBy = [
    `${PAGE_PIN_EXPR} DESC`,
    ...sortExprs.map((e) => `${e} ${dir}`),
    `rowid ${dir}`
  ].join(', ')

  const rows = db
    .prepare(
      `SELECT photo_photos.*, photo_photos.rowid AS __page_rowid${keySelects}, ${PAGE_PIN_EXPR} AS __pin
         FROM photo_photos
         WHERE ${conds.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT ?`
    )
    .all(...params, limit + 1) as (PhotoRow & {
    __page_rowid: number
    __pin: number
    __k0?: string | number
    __k1?: string | number
  })[]

  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const items = loadPhotos(pageRows)
  const last = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1] : null
  return {
    items,
    nextCursor:
      last && typeof last.__page_rowid === 'number'
        ? encodePageCursor({
            p: last.__pin ? 1 : 0,
            ks: sortExprs.map(
              (_, i) => (last as unknown as Record<string, string | number>)[`__k${i}`] ?? null
            ),
            r: last.__page_rowid
          })
        : null,
    total
  }
}
