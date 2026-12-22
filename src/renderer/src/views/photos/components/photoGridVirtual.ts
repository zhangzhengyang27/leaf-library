/**
 * 素材网格 · 虚拟滚动（从 PhotoGrid.vue 拆出）：网格行 / justified 行 / 瀑布流列内窗口化、
 * 行高实测回填、滚动监听、触底加载更多与定位滚动。
 */
import { computed, nextTick, ref, watch, type Ref } from 'vue'
import type { Photo, PhotoFolder, PhotoSection } from '../../../types/photo'
import type { DisplayOptions, ThumbSize } from '@renderer/stores/libraryTabs'
import {
  buildGridRows,
  estimateGridRowHeight,
  findVirtualWindow,
  gridColumnCount,
  gridColumnWidth
} from '../composables/virtualGrid'
import type { JustifiedRow } from './photoGridModel'

export interface PhotoGridVirtualProps {
  sections: PhotoSection[]
  layout: 'grid' | 'waterfall' | 'auto'
  thumbSize: ThumbSize
  display: DisplayOptions
  hasMore?: boolean
  folders: PhotoFolder[]
}

export interface PhotoGridVirtualDeps {
  props: PhotoGridVirtualProps
  emit: (e: 'load-more') => void
  gridEl: Ref<HTMLElement | null>
  containerW: Ref<number>
  aspectOf: (photo: Photo) => number
  masonryMetaH: () => number
  MASONRY_COL_W: Record<ThumbSize, number>
  cachedMasonryColumns: (photos: Photo[]) => Photo[][]
  cachedJustifiedRows: (photos: Photo[]) => JustifiedRow[]
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoGridVirtual(deps: PhotoGridVirtualDeps) {
  const {
    props,
    emit,
    gridEl,
    containerW,
    aspectOf,
    masonryMetaH,
    MASONRY_COL_W,
    cachedMasonryColumns,
    cachedJustifiedRows
  } = deps
  // —— ③ 窗口化渲染：大库下只挂载前 N 张，触底经 IntersectionObserver 增量加载，避免万级 DOM 常驻 ——
  const RENDER_STEP = 300
  const visibleCount = ref(RENDER_STEP)
  const sentinel = ref<HTMLElement | null>(null)

  const totalCount = computed(() => props.sections.reduce((n, s) => n + s.photos.length, 0))
  const cappedSections = computed<PhotoSection[]>(() => {
    let budget = visibleCount.value
    const out: PhotoSection[] = []
    for (const s of props.sections) {
      if (budget <= 0) break
      const take = Math.min(s.photos.length, budget)
      out.push({ dateSection: s.dateSection, photos: s.photos.slice(0, take) })
      budget -= take
    }
    return out
  })

  // ── H-01：网格布局真虚拟滚动 ──
  // 只渲染视口附近的行；行高先按列宽/元信息估算，渲染后用实测值回填。
  // 瀑布流/自适应仍走上面的 300 张增量窗口（变高布局不适合按固定行虚拟化）。
  const VIRTUAL_GRID_MIN_COL: Record<ThumbSize, number> = {
    sm: 110,
    md: 150,
    lg: 200,
    xl: 260
  }
  const VIRTUAL_GRID_GAP = 6
  const VIRTUAL_GRID_OVERSCAN = 800
  const virtualGridSwitchOn = (): boolean => {
    try {
      return localStorage.getItem('leaf:use-virtual-grid') !== '0'
    } catch {
      return true
    }
  }
  const virtualGridEnabled = computed(() => props.layout === 'grid' && virtualGridSwitchOn())
  const gridColumns = computed(() =>
    gridColumnCount(containerW.value, VIRTUAL_GRID_MIN_COL[props.thumbSize], VIRTUAL_GRID_GAP)
  )
  const gridColWidth = computed(() =>
    gridColumnWidth(containerW.value, gridColumns.value, VIRTUAL_GRID_GAP)
  )
  /** 卡片元信息估算高度：名称按常见单行 16 + 根间距 7 + 简介 20；两行名称由实测值修正 */
  const gridMetaHeight = computed(() => {
    if (!props.display.showName && props.display.showSummary === 'none') return 0
    return (props.display.showName ? 23 : 0) + (props.display.showSummary !== 'none' ? 20 : 0)
  })
  const gridRowEstimate = computed(() =>
    estimateGridRowHeight(gridColWidth.value, gridMetaHeight.value, VIRTUAL_GRID_GAP)
  )
  const gridRows = computed(() => buildGridRows(props.sections, gridColumns.value))

  /** 行高缓存：key = 行 key，避免分页追加后行索引变化导致高度错位 */
  const rowHeights = new Map<string, number>()
  const rowHeightRev = ref(0)
  const rowEls = new Map<string, HTMLElement>()
  watch(gridRowEstimate, () => {
    rowHeights.clear()
    rowHeightRev.value++
  })

  const gridOffsets = computed<number[]>(() => {
    void rowHeightRev.value
    const rows = gridRows.value
    const out = new Array<number>(rows.length + 1)
    out[0] = 0
    for (let i = 0; i < rows.length; i++) {
      out[i + 1] = out[i] + (rowHeights.get(rows[i].key) ?? gridRowEstimate.value)
    }
    return out
  })
  const virtualTotalSize = computed(() => gridOffsets.value[gridOffsets.value.length - 1] ?? 0)

  const virtualHost = ref<HTMLElement | null>(null)
  const gridScrollTop = ref(0)
  const gridViewportH = ref(0)
  const virtualHostTop = ref(0)
  const virtualGridActive = computed(
    () => virtualGridEnabled.value && gridRows.value.length > 0 && gridColumns.value > 0
  )
  const virtualWindow = computed(() =>
    findVirtualWindow(
      gridOffsets.value,
      gridScrollTop.value - virtualHostTop.value,
      gridViewportH.value,
      VIRTUAL_GRID_OVERSCAN
    )
  )
  const virtualRows = computed(() => {
    const { start, end } = virtualWindow.value
    const offsets = gridOffsets.value
    return gridRows.value.slice(start, end).map((row, i) => ({
      ...row,
      index: start + i,
      start: offsets[start + i] ?? 0
    }))
  })

  // ── H-01（自适应）：justified 行也是固定行高，同样按行虚拟化 ──
  // 默认布局是 auto/waterfall；auto 的每行高度由 justifiedRows 直接给出，
  // 因此可以精确算总高度，只有名称换行等细节靠实测修正。
  interface AutoVirtualRow {
    key: string
    photos: Photo[]
    height: number
    sectionStart: boolean
  }

  const autoVirtualModel = computed<AutoVirtualRow[]>(() => {
    if (props.layout !== 'auto' || containerW.value <= 0) return []
    const rows: AutoVirtualRow[] = []
    props.sections.forEach((section, sectionIndex) => {
      const justified = cachedJustifiedRows(section.photos)
      justified.forEach((row, rowIndex) => {
        rows.push({
          key: `${section.dateSection}:${sectionIndex}:${rowIndex}`,
          photos: row.photos,
          height: row.height,
          sectionStart: rowIndex === 0 && sectionIndex > 0
        })
      })
    })
    return rows
  })
  const autoRowHeights = new Map<string, number>()
  const autoHeightRev = ref(0)
  const autoRowEls = new Map<string, HTMLElement>()
  const autoRowEstimate = (row: AutoVirtualRow): number =>
    row.height + gridMetaHeight.value + VIRTUAL_GRID_GAP + (row.sectionStart ? 32 : 0)
  const autoOffsets = computed<number[]>(() => {
    void autoHeightRev.value
    const rows = autoVirtualModel.value
    const out = new Array<number>(rows.length + 1)
    out[0] = 0
    for (let i = 0; i < rows.length; i++) {
      out[i + 1] = out[i] + (autoRowHeights.get(rows[i].key) ?? autoRowEstimate(rows[i]))
    }
    return out
  })
  const virtualAutoTotalSize = computed(() => autoOffsets.value[autoOffsets.value.length - 1] ?? 0)
  const virtualAutoHost = ref<HTMLElement | null>(null)
  const virtualAutoActive = computed(
    () =>
      props.layout === 'auto' &&
      virtualGridSwitchOn() &&
      containerW.value > 0 &&
      autoVirtualModel.value.length > 0
  )
  const virtualAutoWindow = computed(() =>
    findVirtualWindow(
      autoOffsets.value,
      gridScrollTop.value - virtualHostTop.value,
      gridViewportH.value,
      VIRTUAL_GRID_OVERSCAN
    )
  )
  const virtualAutoRows = computed(() => {
    const { start, end } = virtualAutoWindow.value
    const offsets = autoOffsets.value
    return autoVirtualModel.value.slice(start, end).map((row, i) => ({
      ...row,
      index: start + i,
      start: offsets[start + i] ?? 0
    }))
  })

  function measureAutoRow(key: string, el: HTMLElement): void {
    if (!el.isConnected) return
    const h = el.getBoundingClientRect().height
    if (h <= 0) return
    const old = autoRowHeights.get(key)
    if (old === undefined || Math.abs(old - h) > 0.5) {
      autoRowHeights.set(key, h)
      autoHeightRev.value++
    }
  }

  function setAutoRowEl(key: string, el: HTMLElement | null): void {
    if (el) {
      autoRowEls.set(key, el)
      measureAutoRow(key, el)
    } else {
      autoRowEls.delete(key)
    }
  }

  function measureAutoVirtualRows(): void {
    for (const [key, el] of autoRowEls) {
      if (!el.isConnected) {
        autoRowEls.delete(key)
        continue
      }
      measureAutoRow(key, el)
    }
  }

  // ── H-01（瀑布流）：列内绝对定位 + 可视段窗口 ──
  // 瀑布流列高不齐，不能按整行虚拟化；这里先按列累计每张卡的高度，
  // 再把每个可见列切成「视口附近的一段」，上下未挂载部分由段偏移自然留白。
  interface WaterfallItem {
    photo: Photo
    top: number
    height: number
    thumbHeight: number
  }
  interface WaterfallColumn {
    key: string
    total: number
    offsets: number[]
    items: WaterfallItem[]
  }
  interface WaterfallSection {
    key: string
    top: number
    height: number
    columns: WaterfallColumn[]
  }

  const virtualWaterfallActive = computed(
    () =>
      props.layout === 'waterfall' &&
      virtualGridSwitchOn() &&
      containerW.value > 0 &&
      props.sections.some((s) => s.photos.length > 0)
  )

  const waterfallModel = computed<WaterfallSection[]>(() => {
    if (!virtualWaterfallActive.value) return []
    const w = containerW.value
    const n = Math.max(1, Math.floor(w / MASONRY_COL_W[props.thumbSize]))
    const colW = (w - (n - 1) * 6) / n
    const sections: WaterfallSection[] = []
    let top = 0
    props.sections.forEach((section, sectionIndex) => {
      const cols = cachedMasonryColumns(section.photos)
      const columns: WaterfallColumn[] = cols.map((photos, colIndex) => {
        let offset = 0
        const items: WaterfallItem[] = []
        const offsets = [0]
        for (const photo of photos) {
          const thumbHeight = colW / aspectOf(photo)
          const height = thumbHeight + masonryMetaH() + 6
          items.push({ photo, top: offset, height, thumbHeight })
          offset += height
          offsets.push(offset)
        }
        return { key: `${sectionIndex}:${colIndex}`, total: offset, offsets, items }
      })
      const height = Math.max(0, ...columns.map((c) => c.total))
      if (sectionIndex > 0) top += 32
      sections.push({ key: `${section.dateSection}:${sectionIndex}`, top, height, columns })
      top += height
    })
    return sections
  })

  const virtualWaterfallTotalSize = computed(() => {
    const sections = waterfallModel.value
    if (sections.length === 0) return 0
    const last = sections[sections.length - 1]
    return last.top + last.height
  })

  const waterfallHost = ref<HTMLElement | null>(null)

  const virtualWaterfallSections = computed(() => {
    const sections = waterfallModel.value
    if (sections.length === 0 || !virtualWaterfallActive.value) return []
    const top = gridScrollTop.value - virtualHostTop.value
    const bottom = top + Math.max(1, gridViewportH.value)
    // section 起点不重叠，直接线性找可见段（section 数量通常远小于照片数）
    const visible = sections.filter(
      (s) =>
        s.top + s.height >= top - VIRTUAL_GRID_OVERSCAN && s.top <= bottom + VIRTUAL_GRID_OVERSCAN
    )
    return visible.map((section) => {
      const sectionViewportTop = top - section.top
      return {
        ...section,
        columns: section.columns.map((column) => {
          const win = findVirtualWindow(
            column.offsets,
            sectionViewportTop,
            gridViewportH.value,
            VIRTUAL_GRID_OVERSCAN
          )
          return {
            ...column,
            items: column.items.slice(win.start, win.end).map((item, i) => ({
              ...item,
              index: win.start + i
            }))
          }
        })
      }
    })
  })

  const virtualActive = computed(
    () => virtualGridActive.value || virtualAutoActive.value || virtualWaterfallActive.value
  )

  function updateVirtualViewport(): void {
    const el = gridEl.value
    if (!el) return
    gridScrollTop.value = el.scrollTop
    gridViewportH.value = el.clientHeight
    // 用 rect 差值而非 offsetTop：space-y-8 的 margin 不计入 offsetTop，会把行整体上移
    const host = virtualHost.value ?? virtualAutoHost.value ?? waterfallHost.value
    if (host) {
      const hostRect = host.getBoundingClientRect()
      const gridRect = el.getBoundingClientRect()
      virtualHostTop.value = hostRect.top - gridRect.top + el.scrollTop
    } else {
      virtualHostTop.value = 0
    }
  }

  function measureRow(key: string, el: HTMLElement): void {
    if (!el.isConnected) return
    const h = el.getBoundingClientRect().height
    if (h <= 0) return
    const old = rowHeights.get(key)
    if (old === undefined || Math.abs(old - h) > 0.5) {
      rowHeights.set(key, h)
      rowHeightRev.value++
    }
  }

  function setRowEl(key: string, el: HTMLElement | null): void {
    if (el) {
      rowEls.set(key, el)
      measureRow(key, el)
    } else {
      rowEls.delete(key)
    }
  }

  function measureVirtualRows(): void {
    for (const [key, el] of rowEls) {
      if (!el.isConnected) {
        rowEls.delete(key)
        continue
      }
      measureRow(key, el)
    }
  }

  let gridScrollBound: HTMLElement | null = null
  let lastLoadMoreAt = 0
  function requestLoadMore(): void {
    if (!props.hasMore) return
    const now = Date.now()
    if (now - lastLoadMoreAt < 400) return
    lastLoadMoreAt = now
    emit('load-more')
  }

  function bindVirtualScroll(): void {
    const el = gridEl.value
    if (!el || gridScrollBound === el) return
    gridScrollBound?.removeEventListener('scroll', updateVirtualViewport)
    gridScrollBound = el
    el.addEventListener('scroll', updateVirtualViewport, { passive: true })
    updateVirtualViewport()
    void nextTick(measureVirtualRows)
  }

  watch(virtualHost, (el) => {
    if (!el) return
    void nextTick(() => {
      bindVirtualScroll()
      updateVirtualViewport()
      measureVirtualRows()
    })
  })
  watch(virtualAutoHost, (el) => {
    if (!el) return
    void nextTick(() => {
      bindVirtualScroll()
      updateVirtualViewport()
      measureAutoVirtualRows()
    })
  })
  watch(waterfallHost, (el) => {
    if (!el) return
    void nextTick(() => {
      bindVirtualScroll()
      updateVirtualViewport()
    })
  })
  watch(virtualRows, () => void nextTick(measureVirtualRows))
  watch(virtualAutoRows, () => void nextTick(measureAutoVirtualRows))
  watch([gridMetaHeight, containerW, () => props.thumbSize], () => {
    autoRowHeights.clear()
    autoHeightRev.value++
  })
  watch(
    () => props.sections,
    () => {
      void nextTick(() => {
        updateVirtualViewport()
        measureVirtualRows()
        measureAutoVirtualRows()
      })
    },
    { flush: 'post' }
  )
  watch(
    () => props.folders.length,
    () => {
      void nextTick(() => {
        updateVirtualViewport()
        measureVirtualRows()
        measureAutoVirtualRows()
      })
    },
    { flush: 'post' }
  )

  /** 键盘导航/父层定位：把目标行滚进视口，目标未挂载也可定位 */
  function scrollToPhoto(id: string): void {
    const el = gridEl.value
    if (!el) {
      gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
        block: 'nearest'
      })
      return
    }
    if (virtualWaterfallActive.value) {
      for (const section of waterfallModel.value) {
        for (const column of section.columns) {
          const item = column.items.find((it) => it.photo.id === id)
          if (item) {
            updateVirtualViewport()
            el.scrollTo({
              top: Math.max(0, virtualHostTop.value + section.top + item.top - 24),
              behavior: 'auto'
            })
            updateVirtualViewport()
            void nextTick(() => {
              el.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
                block: 'nearest'
              })
            })
            return
          }
        }
      }
    }
    const auto = virtualAutoActive.value
    const rows = auto ? autoVirtualModel.value : gridRows.value
    const offsets = auto ? autoOffsets.value : gridOffsets.value
    const rowIndex = rows.findIndex((row) => row.photos.some((p) => p.id === id))
    if (rowIndex < 0) {
      gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
        block: 'nearest'
      })
      return
    }
    if (!virtualActive.value) {
      gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
        block: 'nearest'
      })
      return
    }
    updateVirtualViewport()
    const top = virtualHostTop.value + (offsets[rowIndex] ?? 0)
    el.scrollTo({ top: Math.max(0, top - 24), behavior: 'auto' })
    updateVirtualViewport()
    void nextTick(() => {
      gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
        block: 'nearest'
      })
    })
  }

  /** 组件卸载时解绑滚动监听并清理行高缓存（虚拟滚动内部状态） */
  function dispose(): void {
    gridScrollBound?.removeEventListener('scroll', updateVirtualViewport)
    gridScrollBound = null
    rowEls.clear()
    rowHeights.clear()
    autoRowEls.clear()
    autoRowHeights.clear()
  }

  return {
    RENDER_STEP,
    dispose,
    visibleCount,
    sentinel,
    totalCount,
    cappedSections,
    gridMetaHeight,
    gridColumns,
    gridColWidth,
    gridRowEstimate,
    gridRows,
    virtualTotalSize,
    virtualHost,
    virtualGridActive,
    virtualRows,
    virtualAutoTotalSize,
    virtualAutoHost,
    virtualAutoActive,
    virtualAutoRows,
    measureAutoRow,
    setAutoRowEl,
    measureAutoVirtualRows,
    virtualWaterfallActive,
    waterfallModel,
    virtualWaterfallTotalSize,
    waterfallHost,
    virtualWaterfallSections,
    virtualActive,
    updateVirtualViewport,
    measureRow,
    setRowEl,
    measureVirtualRows,
    requestLoadMore,
    bindVirtualScroll,
    scrollToPhoto
  }
}
