/**
 * 网格真虚拟滚动的纯计算部分（H-01）。
 *
 * 这里只负责「行模型 / 列数 / 可视窗口」三件事，不碰 DOM，便于单测；
 * PhotoGrid 负责测量、滚动与渲染。行 = 网格的一整排卡片，虚拟化后
 * DOM 只保留视口附近的行，行高由实测值回填，未测过的行先用估算值占位。
 */

export interface GridSectionLike<T> {
  dateSection: string
  photos: T[]
}

export interface GridRow<T> {
  /** 稳定 key：日期分组 + 组内偏移；列数变化时整体重建 */
  key: string
  photos: T[]
  /** 是否为一个日期分组的首行（渲染时补分组间距） */
  sectionStart: boolean
}

/** 与 Tailwind `repeat(auto-fill, minmax(minWidth,1fr))` 同口径的列数 */
export function gridColumnCount(width: number, minWidth: number, gap = 6): number {
  if (!Number.isFinite(width) || width <= 0 || minWidth <= 0) return 0
  return Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
}

/** 列宽（内容区宽 - 列间距后均分） */
export function gridColumnWidth(width: number, columns: number, gap = 6): number {
  if (columns <= 0) return 0
  return Math.max(0, (width - gap * (columns - 1)) / columns)
}

/**
 * 按「日期分组各自起新行」切片。日期分组之间没有标题，但网格不会跨组
 * 续排——这与现有 `v-for section` + 独立 grid 的布局一致。
 */
export function buildGridRows<T>(
  sections: readonly GridSectionLike<T>[],
  columns: number
): GridRow<T>[] {
  if (columns <= 0) return []
  const rows: GridRow<T>[] = []
  sections.forEach((section, sectionIndex) => {
    for (let offset = 0; offset < section.photos.length; offset += columns) {
      rows.push({
        key: `${section.dateSection}:${sectionIndex}:${offset}`,
        photos: section.photos.slice(offset, offset + columns),
        sectionStart: offset === 0 && sectionIndex > 0
      })
    }
  })
  return rows
}

/** 未测量行的估算高度：缩略图列宽 + 卡片元信息 + 行间距 */
export function estimateGridRowHeight(colWidth: number, metaHeight: number, gap = 6): number {
  return Math.max(1, colWidth + metaHeight + gap)
}

export interface VirtualWindow {
  /** 起始行（含） */
  start: number
  /** 结束行（不含） */
  end: number
}

/**
 * 二分查找可视窗口。`offsets` 长度 = 行数 + 1，offsets[0] = 0。
 * viewportTop 是相对虚拟容器顶部的滚动偏移（可为负：容器还在视口下方）。
 */
export function findVirtualWindow(
  offsets: readonly number[],
  viewportTop: number,
  viewportHeight: number,
  overscan = 0
): VirtualWindow {
  const rowCount = Math.max(0, offsets.length - 1)
  if (rowCount === 0) return { start: 0, end: 0 }
  const top = viewportTop - Math.max(0, overscan)
  const bottom = viewportTop + Math.max(1, viewportHeight) + Math.max(0, overscan)
  // 容器整体还在视口下方：先渲染首行，避免首帧空白（滚动后再正常取窗）
  if (bottom <= 0) return { start: 0, end: Math.min(1, rowCount) }

  // 第一个「行底 > top」的行
  let lo = 0
  let hi = rowCount
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid + 1] > top) hi = mid
    else lo = mid + 1
  }
  const start = Math.min(lo, rowCount)

  // 第一个「行顶 >= bottom」的行，作为结束（不含）
  lo = start
  hi = rowCount
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid] >= bottom) hi = mid
    else lo = mid + 1
  }
  return { start, end: Math.min(rowCount, Math.max(start, lo)) }
}
