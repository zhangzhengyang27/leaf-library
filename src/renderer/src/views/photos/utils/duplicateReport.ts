/**
 * B-14：查重结果的忽略规则与报告导出（纯函数，便于单测）。
 *
 * 忽略键用每张图的 SHA-256（没有哈希时退回 id）排序后拼接：
 * 同组图片重新扫描、重新导入后 id 会变，但内容哈希不变，忽略规则仍然有效。
 */
import type { Photo } from '@renderer/types/photo'

export interface DuplicateReportGroup {
  photos: Photo[]
  keepId: string
}

export function duplicateGroupSignature(group: DuplicateReportGroup): string {
  return group.photos
    .map((p) => (p.hash ? `h:${p.hash}` : `id:${p.id}`))
    .sort()
    .join('|')
}

export function filterIgnoredGroups<T extends DuplicateReportGroup>(
  groups: T[],
  ignored: Set<string>
): { visible: T[]; ignoredCount: number } {
  if (ignored.size === 0) return { visible: groups, ignoredCount: 0 }
  const visible: T[] = []
  let ignoredCount = 0
  for (const group of groups) {
    if (ignored.has(duplicateGroupSignature(group))) ignoredCount++
    else visible.push(group)
  }
  return { visible, ignoredCount }
}

const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export interface DuplicateReportRow {
  group: number
  keep: boolean
  id: string
  fileName: string
  filePath: string
  fileSize: number
  width: number | ''
  height: number | ''
  hash: string
  rating: number
  tags: string
  importedAt: number
}

export function buildDuplicateReportRows(groups: DuplicateReportGroup[]): DuplicateReportRow[] {
  const rows: DuplicateReportRow[] = []
  groups.forEach((group, index) => {
    for (const p of group.photos) {
      rows.push({
        group: index + 1,
        keep: p.id === group.keepId,
        id: p.id,
        fileName: p.fileName,
        filePath: p.filePath,
        fileSize: p.fileSize,
        width: p.width ?? '',
        height: p.height ?? '',
        hash: p.hash ?? '',
        rating: p.rating,
        tags: (p.tags ?? []).join(' / '),
        importedAt: p.importedAt
      })
    }
  })
  return rows
}

export function buildDuplicateReportCsv(groups: DuplicateReportGroup[]): string {
  const header = [
    'group',
    'keep',
    'id',
    'fileName',
    'filePath',
    'fileSize',
    'width',
    'height',
    'hash',
    'rating',
    'tags',
    'importedAt'
  ]
  const lines = [header.join(',')]
  for (const row of buildDuplicateReportRows(groups)) {
    lines.push(
      [
        row.group,
        row.keep ? '1' : '0',
        row.id,
        row.fileName,
        row.filePath,
        row.fileSize,
        row.width,
        row.height,
        row.hash,
        row.rating,
        row.tags,
        row.importedAt
      ]
        .map(csvCell)
        .join(',')
    )
  }
  // BOM：Windows Excel 直接双击不乱码
  return '\uFEFF' + lines.join('\r\n')
}

export function buildDuplicateReportJson(groups: DuplicateReportGroup[]): string {
  return JSON.stringify(
    {
      version: 1,
      generatedAt: new Date().toISOString(),
      groups: groups.map((group, index) => ({
        group: index + 1,
        keepId: group.keepId,
        photos: group.photos.map((p) => ({
          id: p.id,
          fileName: p.fileName,
          filePath: p.filePath,
          fileSize: p.fileSize,
          width: p.width ?? null,
          height: p.height ?? null,
          hash: p.hash ?? null,
          rating: p.rating,
          tags: p.tags ?? [],
          importedAt: p.importedAt
        }))
      }))
    },
    null,
    2
  )
}
