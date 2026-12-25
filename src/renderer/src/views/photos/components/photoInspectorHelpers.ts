/**
 * PhotoInspector · 纯展示格式化与标注导出（无组件状态）。
 * 从 PhotoInspector.vue 拆出。
 */
import { csvCell } from '@shared/csv'
import { isThumbableAsset } from '@shared/assetVisuals'
import type { PhotoAnnotation } from '@shared/annotations'
import type { Photo } from '../../../types/photo'

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function fmtDate(ms?: number, full = false): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  const ymd = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`
  const hms = `${p(d.getHours())}:${p(d.getMinutes())}${full ? `:${p(d.getSeconds())}` : ''}`
  return `${ymd} ${hms}`
}

export function fmtDuration(ms?: number): string {
  if (!ms) return '—'
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 十五轮 B6：Eagle 名称框只显纯名，扩展名在预览徽标上；保存时自动拼回 */
export function pureNameOf(fileName: string): string {
  const i = fileName.lastIndexOf('.')
  return i > 0 ? fileName.slice(0, i) : fileName
}

export function extWithDotOf(fileName: string): string {
  const i = fileName.lastIndexOf('.')
  return i > 0 ? fileName.slice(i) : ''
}

export function extLabel(p: Photo): string {
  const i = p.fileName.lastIndexOf('.')
  return i >= 0 ? p.fileName.slice(i + 1).toUpperCase() : '—'
}

export function hasGpsOf(p: Photo | null): boolean {
  if (p == null || !isThumbableAsset(p)) return false
  return p.latitude != null && p.longitude != null
}

/** EXIF 只属于图片/视频；且导入时缺省写入的 takenAt（=importedAt/fsCreatedAt）不算真实拍摄时间 */
function hasExifLikeFields(p: Photo): boolean {
  if (!isThumbableAsset(p)) return false
  const hasTakenAt = p.takenAt != null && p.takenAt !== p.importedAt && p.takenAt !== p.fsCreatedAt
  return Boolean(
    hasTakenAt ||
    p.cameraModel ||
    p.lensModel ||
    p.iso ||
    p.aperture ||
    p.shutter ||
    p.focalLength ||
    (p.latitude != null && p.longitude != null)
  )
}

export function buildExifRows(
  p: Photo | null,
  expanded: boolean
): Array<{ label: string; value: string }> {
  if (!p || !hasExifLikeFields(p)) return []
  const rows: Array<{ label: string; value: string }> = []
  if (p.takenAt && p.takenAt !== p.importedAt && p.takenAt !== p.fsCreatedAt) {
    rows.push({ label: '拍摄', value: fmtDate(p.takenAt, expanded) })
  }
  if (p.cameraModel) rows.push({ label: '相机', value: p.cameraModel })
  if (p.lensModel) rows.push({ label: '镜头', value: p.lensModel })
  if (p.iso) rows.push({ label: 'ISO', value: String(p.iso) })
  if (p.aperture) rows.push({ label: '光圈', value: `f/${p.aperture}` })
  if (p.shutter) rows.push({ label: '快门', value: p.shutter })
  if (p.focalLength) rows.push({ label: '焦距', value: `${p.focalLength}mm` })
  if (hasGpsOf(p)) {
    rows.push({
      label: 'GPS',
      value: `${p.latitude!.toFixed(expanded ? 6 : 4)}, ${p.longitude!.toFixed(expanded ? 6 : 4)}`
    })
  }
  return rows
}

/** R5 高级模式：250px 窄栏常态放不下、也不该占位的排障字段 */
export function buildAdvancedRows(
  p: Photo | null,
  expanded: boolean
): Array<{ label: string; value: string; reveal?: boolean }> {
  if (!p || !expanded) return []
  const rows: Array<{ label: string; value: string; reveal?: boolean }> = [
    { label: '文件路径', value: p.filePath }
  ]
  if (p.sourcePath) rows.push({ label: '原始路径', value: p.sourcePath, reveal: true })
  if (p.width && p.height) {
    rows.push({
      label: '像素总数',
      value: `${((p.width * p.height) / 1e6).toFixed(1)} MP`
    })
  }
  if (p.phash) rows.push({ label: '感知哈希', value: p.phash })
  if (p.hash) rows.push({ label: '内容哈希', value: p.hash })
  return rows
}

/** B-10：当前素材标注导出（JSON 归档 / CSV 给表格）；字段与 PhotoAnnotation 对齐 */
export function downloadAnnotations(
  photo: { id: string; fileName: string },
  annotations: PhotoAnnotation[],
  format: 'json' | 'csv'
): void {
  if (annotations.length === 0) return
  const base = photo.fileName.replace(/\.[^.]+$/, '') || 'photo'
  let body = ''
  let mime = 'application/json'
  if (format === 'json') {
    body = JSON.stringify(
      {
        photoId: photo.id,
        fileName: photo.fileName,
        exportedAt: new Date().toISOString(),
        annotations
      },
      null,
      2
    )
  } else {
    mime = 'text/csv;charset=utf-8'
    const rows: Array<Array<string | number>> = [
      ['id', 'body', 'rect', 'atMs', 'createdAt', 'updatedAt']
    ]
    for (const a of annotations) {
      rows.push([
        a.id,
        a.body,
        a.rect ? `${a.rect.x},${a.rect.y},${a.rect.w},${a.rect.h}` : '',
        a.atMs ?? '',
        new Date(a.createdAt).toISOString(),
        new Date(a.updatedAt).toISOString()
      ])
    }
    body =
      '\uFEFF' +
      rows.map((r) => r.map((v) => csvCell(v === '' ? '' : String(v))).join(',')).join('\r\n')
  }
  const url = URL.createObjectURL(new Blob([body], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${base}-annotations.${format}`
  a.click()
  URL.revokeObjectURL(url)
}
