/**
 * 素材网格 · 触底加载与双向渲染窗口（从 PhotoGrid.vue 拆出）。
 * 非虚拟模式下经 IntersectionObserver 扩 visibleCount / 请求下一页；
 * 滚回顶部时收缩窗口，避免「只增不减」导致大量 DOM 常驻。
 */
import { watch, type Ref } from 'vue'

export interface PhotoGridSentinelDeps {
  sentinel: Ref<HTMLElement | null>
  visibleCount: Ref<number>
  totalCount: Ref<number>
  virtualActive: Ref<boolean>
  requestLoadMore: () => void
  emitLoadMore: () => void
  hasMore: () => boolean
  renderStep: number
}

function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return null
}

export function createPhotoGridSentinel(deps: PhotoGridSentinelDeps): { dispose: () => void } {
  const {
    sentinel,
    visibleCount,
    totalCount,
    virtualActive,
    requestLoadMore,
    emitLoadMore,
    hasMore,
    renderStep
  } = deps
  let io: IntersectionObserver | null = null
  let scrollEl: HTMLElement | null = null
  let scrollCleanup: (() => void) | null = null

  watch(
    () => sentinel.value,
    (el) => {
      io?.disconnect()
      io = null
      if (!el) return
      const scroller = scrollParentOf(el)
      io = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return
          if (virtualActive.value) {
            // 虚拟网格/自适应的总高度已经是整池高度：触底直接请求下一页，不再扩 visibleCount
            requestLoadMore()
            return
          }
          if (visibleCount.value < totalCount.value) {
            visibleCount.value += renderStep
          } else if (hasMore()) {
            // 已渲染完已加载项但数据源还有下一页：请求父级追加
            emitLoadMore()
          }
        },
        { root: scroller, rootMargin: '800px' }
      )
      io.observe(el)
      // 代码审查 S7：双向窗口——滚到底再回顶时收缩窗口
      if (scroller && scroller !== scrollEl) {
        scrollEl = scroller
        const onScroll = (): void => {
          if (visibleCount.value <= renderStep) return
          if (scroller.scrollTop < scroller.clientHeight * 2) {
            visibleCount.value = renderStep
          }
        }
        scroller.addEventListener('scroll', onScroll, { passive: true })
        scrollCleanup = () => {
          scroller.removeEventListener('scroll', onScroll)
          scrollCleanup = null
        }
      }
    },
    { immediate: true }
  )

  function dispose(): void {
    io?.disconnect()
    io = null
    scrollCleanup?.()
  }

  return { dispose }
}
