/**
 * PhotoPreview 元数据行格式化：文件大小、日期与底部摘要。
 */
import { computed } from 'vue'
import type { Photo } from '../../../types/photo'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewMeta(deps: { props: { photo: Photo | null } }) {
  const { props } = deps
  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
  }

  const formatDate = (timestamp: number): string => {
    const date = new Date(timestamp)
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  /** 底部常驻的那一行元数据摘要：尺寸 · 大小 · 格式 · 时间（完整信息与 EXIF 收在 ⓘ 之后） */
  const metaLine = computed((): string => {
    const p = props.photo
    if (!p) return ''
    const bits: string[] = []
    if (p.width && p.height) bits.push(`${p.width}×${p.height}`)
    bits.push(formatFileSize(p.fileSize))
    const ext = p.fileName.includes('.')
      ? (p.fileName.split('.').pop() as string).toUpperCase()
      : ''
    if (ext) bits.push(ext)
    bits.push(formatDate(p.takenAt ?? p.createdAt))
    return bits.join(' · ')
  })

  return { formatFileSize, formatDate, metaLine }
}
