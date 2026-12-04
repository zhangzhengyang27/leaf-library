import type { Photo } from '../db/repos/PhotoRepository'

/**
 * M-04：元数据清单导出/导入（CSV/JSON）。
 *
 * 与 B-23 交付包 manifest 的区别：这里不搬文件，只搬“能找到同一素材”的元数据，
 * 供迁移/审计/外部表格改完回填。匹配顺序 id → 绝对路径 → 唯一文件名；匹配不到
 * 的行不会新建素材，只进未匹配报告。
 */
export type MetadataFormat = 'csv' | 'json'
export type MetadataImportStrategy = 'overwrite' | 'fill-empty'

export interface MetadataRow {
  id: string
  fileName: string
  filePath: string
  kind: string
  folder: string
  rating: string
  favorite: string
  description: string
  tags: string
  sourceUrl: string
  capturedAt: string
  importedAt: string
}

/** 可回填字段；folder/kind 只导出不回填（避免导入把素材挪走/改类型）。 */
export interface MetadataPatch {
  rating?: number
  isFavorite?: boolean
  description?: string
  tags?: string[]
}

export interface MetadataImportPlanItem {
  photo: Photo
  patch: MetadataPatch
  matchedBy: 'id' | 'path' | 'fileName'
}

export interface MetadataImportPlan {
  items: MetadataImportPlanItem[]
  unmatched: Array<{ row: number; id: string; fileName: string; reason: string }>
  ambiguous: Array<{ row: number; fileName: string; reason: string }>
  invalid: Array<{ row: number; reason: string }>
  /** 有值但无法解析的字段，按行报告；不阻塞其余字段 */
  fieldErrors: Array<{ row: number; field: string; value: string }>
}

export const METADATA_COLUMNS = [
  'id',
  'fileName',
  'filePath',
  'kind',
  'folder',
  'rating',
  'favorite',
  'description',
  'tags',
  'sourceUrl',
  'capturedAt',
  'importedAt'
] as const

const HEADER_ALIASES: Record<string, keyof MetadataRow> = {
  id: 'id',
  ID: 'id',
  fileName: 'fileName',
  filename: 'fileName',
  name: 'fileName',
  文件名: 'fileName',
  filePath: 'filePath',
  filepath: 'filePath',
  path: 'filePath',
  文件路径: 'filePath',
  kind: 'kind',
  类型: 'kind',
  folder: 'folder',
  文件夹: 'folder',
  rating: 'rating',
  评分: 'rating',
  favorite: 'favorite',
  isFavorite: 'favorite',
  收藏: 'favorite',
  description: 'description',
  描述: 'description',
  tags: 'tags',
  标签: 'tags',
  sourceUrl: 'sourceUrl',
  来源URL: 'sourceUrl',
  capturedAt: 'capturedAt',
  拍摄时间: 'capturedAt',
  importedAt: 'importedAt',
  添加日期: 'importedAt'
}

function fmtDate(ts?: number): string {
  return ts ? new Date(ts).toISOString().slice(0, 19).replace('T', ' ') : ''
}

function csvCell(value: unknown): string {
  const s = String(value ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function buildMetadataRows(
  photos: Photo[],
  folderNames: Map<string, string> = new Map()
): MetadataRow[] {
  return photos.map((p) => ({
    id: p.id,
    fileName: p.fileName,
    filePath: p.filePath,
    kind: p.kind,
    folder: p.folderId ? (folderNames.get(p.folderId) ?? p.folderId) : '',
    rating: String(p.rating ?? 0),
    favorite: p.isFavorite ? '1' : '0',
    description: p.description ?? '',
    tags: (p.tags ?? []).join('; '),
    sourceUrl: p.sourceUrl ?? '',
    capturedAt: fmtDate(p.takenAt ?? p.createdAt),
    importedAt: fmtDate(p.importedAt)
  }))
}

export function serializeMetadata(rows: MetadataRow[], format: MetadataFormat): string {
  if (format === 'json') {
    return `${JSON.stringify({ kind: 'leaf-metadata', version: 1, items: rows }, null, 2)}\n`
  }
  const header = METADATA_COLUMNS.join(',')
  const body = rows.map((r) => METADATA_COLUMNS.map((c) => csvCell(r[c])).join(','))
  // BOM 让 Excel 直接认出 UTF-8
  return `\uFEFF${header}\n${body.join('\n')}\n`
}

/** 逐字符 CSV 解析：支持引号内逗号/换行、"" 转义与 CRLF。 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1
      row.push(cell)
      // 丢掉末尾空行，但保留单列空值的有效数据行由调用方继续判断
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function normalizeHeader(raw: string): keyof MetadataRow | null {
  const key = raw.trim().replace(/^\uFEFF/, '')
  return HEADER_ALIASES[key] ?? HEADER_ALIASES[key.toLowerCase()] ?? null
}

function emptyRow(): MetadataRow {
  return {
    id: '',
    fileName: '',
    filePath: '',
    kind: '',
    folder: '',
    rating: '',
    favorite: '',
    description: '',
    tags: '',
    sourceUrl: '',
    capturedAt: '',
    importedAt: ''
  }
}

export function parseMetadata(text: string, format: MetadataFormat): MetadataRow[] {
  if (format === 'json') {
    const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
        ? (raw as { items: unknown[] }).items
        : null
    if (!list) throw new Error('JSON 需为数组或 { "items": [...] }')
    return list.map((item) => {
      const row = emptyRow()
      if (!item || typeof item !== 'object') return row
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        const field = normalizeHeader(k)
        if (!field) continue
        row[field] = v == null ? '' : String(v)
      }
      return row
    })
  }

  const table = parseCsv(text)
  if (table.length < 2) throw new Error('CSV 至少需要表头 + 一行数据')
  const fields = table[0].map(normalizeHeader)
  if (!fields.some((f) => f === 'id' || f === 'filePath' || f === 'fileName')) {
    throw new Error('CSV 表头缺少 id / filePath / fileName 任一匹配列')
  }
  return table.slice(1).map((cells) => {
    const row = emptyRow()
    fields.forEach((field, i) => {
      if (field) row[field] = cells[i] ?? ''
    })
    return row
  })
}

function parseRating(raw: string): number | undefined {
  if (raw.trim() === '') return undefined
  const n = Number(raw)
  if (!Number.isFinite(n)) return undefined
  return Math.max(0, Math.min(5, Math.round(n)))
}

function parseFavorite(raw: string): boolean | undefined {
  const s = raw.trim().toLowerCase()
  if (s === '') return undefined
  if (['1', 'true', 'yes', 'y', '是', '收藏', '★'].includes(s)) return true
  if (['0', 'false', 'no', 'n', '否', '未收藏'].includes(s)) return false
  return undefined
}

function parseTags(raw: string): string[] | undefined {
  if (raw.trim() === '') return undefined
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[;|]/)) {
    const tag = part.trim().slice(0, 50)
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(tag)
    if (out.length >= 50) break
  }
  return out
}

function normalizePath(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase()
}

/**
 * 生成导入计划：只匹配已有素材，不创建；同 id/路径命中优先于文件名。
 * fill-empty 只补空值（评分 0、未收藏、描述空、标签空），overwrite 用清单值覆盖。
 */
export function planMetadataImport(
  rows: MetadataRow[],
  photos: Photo[],
  strategy: MetadataImportStrategy
): MetadataImportPlan {
  const byId = new Map(photos.map((p) => [p.id, p]))
  const byPath = new Map(photos.map((p) => [normalizePath(p.filePath), p]))
  const byName = new Map<string, Photo[]>()
  for (const p of photos) {
    const key = p.fileName.trim().toLowerCase()
    const list = byName.get(key) ?? []
    list.push(p)
    byName.set(key, list)
  }

  const plan: MetadataImportPlan = {
    items: [],
    unmatched: [],
    ambiguous: [],
    invalid: [],
    fieldErrors: []
  }
  const claimed = new Map<string, MetadataImportPlanItem>()

  rows.forEach((row, index) => {
    const line = index + 1
    if (!row.id && !row.filePath && !row.fileName) {
      plan.invalid.push({ row: line, reason: '缺少 id / filePath / fileName' })
      return
    }
    let photo: Photo | undefined
    let matchedBy: MetadataImportPlanItem['matchedBy'] = 'id'
    if (row.id) photo = byId.get(row.id.trim())
    if (!photo && row.filePath) {
      photo = byPath.get(normalizePath(row.filePath))
      matchedBy = 'path'
    }
    if (!photo && row.fileName) {
      const candidates = byName.get(row.fileName.trim().toLowerCase()) ?? []
      if (candidates.length > 1) {
        plan.ambiguous.push({
          row: line,
          fileName: row.fileName,
          reason: `同名 ${candidates.length} 个，需补 id 或 filePath`
        })
        return
      }
      photo = candidates[0]
      matchedBy = 'fileName'
    }
    if (!photo) {
      plan.unmatched.push({
        row: line,
        id: row.id,
        fileName: row.fileName || row.filePath,
        reason: '库内无此素材'
      })
      return
    }

    const patch: MetadataPatch = {}
    const rating = parseRating(row.rating)
    if (row.rating.trim() !== '' && rating === undefined) {
      plan.fieldErrors.push({ row: line, field: 'rating', value: row.rating })
    }
    if (rating !== undefined) patch.rating = rating

    const favorite = parseFavorite(row.favorite)
    if (row.favorite.trim() !== '' && favorite === undefined) {
      plan.fieldErrors.push({ row: line, field: 'favorite', value: row.favorite })
    }
    if (favorite !== undefined) patch.isFavorite = favorite

    if (row.description !== '') patch.description = row.description
    const tags = parseTags(row.tags)
    if (tags !== undefined) patch.tags = tags

    // fill-empty：只补“当前为空”的字段
    if (strategy === 'fill-empty') {
      if (patch.rating !== undefined && photo.rating > 0) delete patch.rating
      if (patch.isFavorite !== undefined && photo.isFavorite) delete patch.isFavorite
      if (patch.description !== undefined && (photo.description ?? '').trim() !== '') {
        delete patch.description
      }
      if (patch.tags !== undefined && (photo.tags ?? []).length > 0) delete patch.tags
    }

    if (Object.keys(patch).length === 0) return
    const existing = claimed.get(photo.id)
    if (existing) {
      // 同一素材多行：后行覆盖前行，避免同一次导入多次写库
      Object.assign(existing.patch, patch)
      return
    }
    const item: MetadataImportPlanItem = { photo, patch, matchedBy }
    claimed.set(photo.id, item)
    plan.items.push(item)
  })

  return plan
}
