/**
 * 素材网格 · 布局与卡片文案（从 PhotoGrid.vue 拆出）：宽高比、masonry/justified 计算与缓存、
 * 网格列类、缩略图底色、卡片简介/名称/tooltip/扩展名标签。
 */
import { computed, type Ref } from 'vue'
import { isAudioAsset, isBookmarkAsset, isFontAsset, isVideoAsset } from '@shared/assetVisuals'
import type { Photo } from '../../../types/photo'
import type { DisplayOptions, ThumbSize } from '@renderer/stores/libraryTabs'

export interface JustifiedRow {
  photos: Photo[]
  height: number
}

export interface PhotoGridModelProps {
  thumbSize: ThumbSize
  layout: 'grid' | 'waterfall' | 'auto'
  display: DisplayOptions
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoGridModel(
  props: PhotoGridModelProps,
  containerW: Ref<number>,
  cutPhotoIds: Ref<string[]>
) {
  /** 素材宽高比（缺尺寸按 1:1） */
  function aspectOf(photo: Photo): number {
    return photo.width && photo.height && photo.height > 0 ? photo.width / photo.height : 1
  }

  // —— 网格列（Tailwind JIT 需源码字面量；computed 响应 TitleBar 滑块切档）——
  const GRID_COLS: Record<ThumbSize, string> = {
    sm: 'grid-cols-[repeat(auto-fill,minmax(110px,1fr))]',
    md: 'grid-cols-[repeat(auto-fill,minmax(150px,1fr))]',
    lg: 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]',
    xl: 'grid-cols-[repeat(auto-fill,minmax(260px,1fr))]'
  }
  const gridColsClass = computed(() => `grid ${GRID_COLS[props.thumbSize]} gap-1.5`)

  // —— 瀑布流 masonry：目标列宽定列数，逐张放入最矮列（Eagle 同形态）——
  const MASONRY_COL_W: Record<ThumbSize, number> = { sm: 110, md: 150, lg: 200, xl: 260 }
  /** 列内卡片纵向估高（缩略图外的名称/简介区），用于「最矮列」判定；名称/简介隐藏时仅剩列间距 */
  function masonryMetaH(): number {
    return props.display.showName || props.display.showSummary !== 'none' ? 42 : 6
  }

  function masonryColumns(photos: Photo[]): Photo[][] {
    const w = containerW.value
    if (w <= 0) return [photos]
    const n = Math.max(1, Math.floor(w / MASONRY_COL_W[props.thumbSize]))
    const colW = (w - (n - 1) * 6) / n
    const cols: Photo[][] = Array.from({ length: n }, () => [])
    const heights = new Array(n).fill(0)
    for (const p of photos) {
      let idx = 0
      for (let i = 1; i < n; i++) if (heights[i] < heights[idx]) idx = i
      cols[idx].push(p)
      heights[idx] += colW / aspectOf(p) + masonryMetaH()
    }
    return cols
  }

  // —— 布局缓存（审查 P2-28）：布局函数在模板内直调，任意选中变化（selectedSet
  // 每次都是新 Set）都会全量重跑 O(N) 布局 + 整树 diff。按「数组身份 + 内容签名 +
  // 布局参数」记忆化，签名含宽高之和以覆盖 replacePhotoLocal 就地替换宽高的场景。
  const masonryCache = new WeakMap<Photo[], { sig: string; value: Photo[][] }>()
  const justifiedCache = new WeakMap<Photo[], { sig: string; value: JustifiedRow[] }>()
  function layoutSig(photos: Photo[]): string {
    let sum = 0
    for (const p of photos) sum += (p.width ?? 0) * 31 + (p.height ?? 0)
    return [
      containerW.value,
      props.thumbSize,
      props.layout,
      props.display.showName ? 1 : 0,
      props.display.showSummary,
      photos.length,
      photos[0]?.id ?? '',
      photos[photos.length - 1]?.id ?? '',
      sum
    ].join('|')
  }

  function cachedMasonryColumns(photos: Photo[]): Photo[][] {
    const sig = layoutSig(photos)
    const hit = masonryCache.get(photos)
    if (hit && hit.sig === sig) return hit.value
    const value = masonryColumns(photos)
    masonryCache.set(photos, { sig, value })
    return value
  }

  function cachedJustifiedRows(photos: Photo[]): JustifiedRow[] {
    const sig = layoutSig(photos)
    const hit = justifiedCache.get(photos)
    if (hit && hit.sig === sig) return hit.value
    const value = justifiedRows(photos)
    justifiedCache.set(photos, { sig, value })
    return value
  }

  /** 剪切态 Set 化（审查 P2-28）：模板逐卡片 includes 是 O(cut) 线性查找 */
  const cutIdsSet = computed(() => new Set(cutPhotoIds.value))

  // —— 自适应 justified：贪心成行，行高按填充比缩放（限制放大倍率防稀疏行过高）——
  const JUSTIFY_H: Record<ThumbSize, number> = { sm: 100, md: 140, lg: 180, xl: 240 }
  interface JustifiedRow {
    photos: Photo[]
    height: number
  }

  function justifiedRows(photos: Photo[]): JustifiedRow[] {
    const w = containerW.value
    if (w <= 0) return []
    const baseH = JUSTIFY_H[props.thumbSize]
    const rows: JustifiedRow[] = []
    let cur: Photo[] = []
    let curW = 0
    for (const p of photos) {
      cur.push(p)
      curW += baseH * aspectOf(p)
      if (curW >= w) {
        rows.push({ photos: cur, height: Math.round(Math.min(baseH * (w / curW), baseH * 1.3)) })
        cur = []
        curW = 0
      }
    }
    // 末行不强制填满：保持基准行高，左对齐（Eagle 同行为）
    if (cur.length) rows.push({ photos: cur, height: baseH })
    return rows
  }

  /** 二十三轮 P3：缩略图背景类（Eagle 缩略图背景子菜单）——类名须为源码字面量供 Tailwind JIT 扫描 */
  const THUMB_BG: Record<NonNullable<DisplayOptions['thumbBackground']>, string> = {
    auto: 'bg-surface-hover',
    white: 'bg-white',
    dark: 'bg-[linear-gradient(45deg,#333_25%,transparent_25%),linear-gradient(-45deg,#333_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#333_75%),linear-gradient(-45deg,transparent_75%,#333_75%)] bg-[length:12px_12px] bg-[position:0_0,0_6px,6px_-6px,-6px_0] bg-gray-700',
    transparent: 'bg-transparent'
  }
  const thumbBgClass = computed(() => THUMB_BG[props.display?.thumbBackground ?? 'auto'])

  /** 卡片简介单行（四轮对齐 Eagle：内容随显示开关「简介」切换——尺寸/大小/日期） */
  function fmtCardSize(bytes: number | null | undefined): string {
    if (!bytes || bytes <= 0) return '—'
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${bytes.toFixed(1)} bytes`
  }

  function fmtCardDate(ms: number | null | undefined): string {
    if (!ms) return '—'
    const d = new Date(ms)
    const p = (n: number): string => String(n).padStart(2, '0')
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`
  }

  function summaryText(p: Photo): string {
    switch (props.display.showSummary) {
      case 'size':
        return fmtCardSize(p.fileSize)
      case 'added':
        return fmtCardDate(p.importedAt)
      case 'modified':
        return fmtCardDate(p.fsModifiedAt ?? p.modifiedAt)
      case 'created':
        return fmtCardDate(p.fsCreatedAt ?? p.createdAt)
      case 'dimensions':
      default:
        if (isVideoAsset(p) || isAudioAsset(p)) {
          if (!p.durationMs) return '—'
          const total = Math.round(p.durationMs / 1000)
          return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
        }
        if (isBookmarkAsset(p)) {
          try {
            return new URL(p.sourceUrl ?? '').hostname
          } catch {
            return '书签'
          }
        }
        if (isFontAsset(p)) return '字体'
        if (p.width && p.height) return `${p.width} × ${p.height}`
        return fmtCardSize(p.fileSize)
    }
  }

  /** 二十一轮：可见名（显示扩展名开=完整名；关=纯名）；Eagle 卡片名单色渲染，选中整名进蓝条 */
  function visibleName(p: Photo): string {
    const i = p.fileName.lastIndexOf('.')
    if (i > 0 && !props.display.showExtension) return p.fileName.slice(0, i)
    return p.fileName
  }

  /** 六轮：原生悬停 tooltip（Eagle：格式/尺寸/文件大小/修改日期/创建日期，无尺寸段则省略） */
  function cardTooltip(p: Photo): string {
    const rows = [`格式: ${extBadge(p).toLowerCase()}`]
    if (p.width && p.height) rows.push(`尺寸: ${p.width} × ${p.height}`)
    rows.push(`文件大小: ${fmtCardSize(p.fileSize)}`)
    rows.push(`修改日期: ${fmtCardDate(p.fsModifiedAt ?? p.modifiedAt)}`)
    rows.push(`创建日期: ${fmtCardDate(p.fsCreatedAt ?? p.createdAt)}`)
    return rows.join('\n')
  }

  /** 扩展名标签（Eagle「显示扩展名标签」） */
  function extBadge(p: Photo): string {
    const i = p.fileName.lastIndexOf('.')
    if (i >= 0 && i < p.fileName.length - 1) return p.fileName.slice(i + 1).toUpperCase()
    if (isBookmarkAsset(p)) return 'WEB'
    if (isFontAsset(p)) return 'FONT'
    return 'FILE'
  }

  return {
    aspectOf,
    gridColsClass,
    masonryMetaH,
    masonryColumns,
    cachedMasonryColumns,
    cachedJustifiedRows,
    cutIdsSet,
    justifiedRows,
    thumbBgClass,
    fmtCardSize,
    fmtCardDate,
    summaryText,
    visibleName,
    cardTooltip,
    extBadge,
    MASONRY_COL_W
  }
}
