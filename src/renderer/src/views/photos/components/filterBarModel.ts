/**
 * FilterBar 纯模型：多选行三态、形状/比例/评分常量与标签格式化。
 */
import type { OrientationValue } from '@renderer/stores/libraryTabs'

export type RowState = 'off' | 'include' | 'exclude'

export function arrayRowState(
  include: readonly string[],
  exclude: readonly string[],
  key: string
): RowState {
  if (include.includes(key)) return 'include'
  if (exclude.includes(key)) return 'exclude'
  return 'off'
}

export const ORIENTATIONS: Array<{ key: OrientationValue; label: string }> = [
  { key: 'landscape', label: '横图' },
  { key: 'portrait', label: '竖图' },
  { key: 'square', label: '方形' },
  { key: 'panoramic', label: '细长横图' },
  { key: 'panoramicPortrait', label: '细长竖图' }
]
export const SHAPE_LABEL: Record<OrientationValue, string> = Object.fromEntries(
  ORIENTATIONS.map((o) => [o.key, o.label])
) as Record<OrientationValue, string>

/** 比例预设（Eagle 形状弹层「3:4」行形态；仅显示命中当前视图的比例行） */
export const RATIO_PRESETS: Array<{ label: string; ratio: [number, number] }> = [
  { label: '1:1', ratio: [1, 1] },
  { label: '4:3', ratio: [4, 3] },
  { label: '3:4', ratio: [3, 4] },
  { label: '3:2', ratio: [3, 2] },
  { label: '2:3', ratio: [2, 3] },
  { label: '16:9', ratio: [16, 9] },
  { label: '9:16', ratio: [9, 16] }
]

export const RATING_OPTIONS = [1, 2, 3, 4, 5, 0]
export function ratingLabel(r: number): string {
  if (r === 0) return '尚未评分'
  return '★'.repeat(r) + '☆'.repeat(5 - r)
}
