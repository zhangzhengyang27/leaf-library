/**
 * PhotoPreview 图片缩放与平移：适应窗口基准、滚轮/按钮缩放、拖拽平移。
 */
import { computed, ref, watch } from 'vue'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewZoom(deps: { isAnnotationMode: () => boolean }) {
  const { isAnnotationMode } = deps
  const MAX_UPSCALE = 4
  const MIN_USER_ZOOM = 0.2
  const MAX_USER_ZOOM = 12

  const stageEl = ref<HTMLElement | null>(null)
  /** 实际加载资源的自然尺寸：缩略图兜底时与 photo.width/height 不一致，只信 img 元素 */
  const nat = ref({ w: 0, h: 0 })
  const stageSize = ref({ w: 0, h: 0 })
  const userZoom = ref(1)
  const pan = ref({ x: 0, y: 0 })
  const panning = ref(false)

  const naturalKnown = computed(
    () => nat.value.w > 0 && nat.value.h > 0 && stageSize.value.w > 0 && stageSize.value.h > 0
  )
  const fitScale = computed(() => {
    if (!naturalKnown.value) return 1
    return Math.min(stageSize.value.w / nat.value.w, stageSize.value.h / nat.value.h, MAX_UPSCALE)
  })
  const displayScale = computed(() => fitScale.value * userZoom.value)
  const isFit = computed(() => userZoom.value === 1 && pan.value.x === 0 && pan.value.y === 0)
  const isActualSize = computed(
    () => naturalKnown.value && Math.abs(displayScale.value - 1) < 0.005
  )
  const canPan = computed(() => {
    if (!naturalKnown.value) return false
    return (
      nat.value.w * displayScale.value > stageSize.value.w + 1 ||
      nat.value.h * displayScale.value > stageSize.value.h + 1
    )
  })
  const imgStyle = computed(() => {
    if (!naturalKnown.value) return {}
    return {
      width: `${nat.value.w}px`,
      height: `${nat.value.h}px`,
      // translate 在 scale 之前 → 平移量按舞台像素计，不随缩放倍率放大
      transform: `translate(${pan.value.x}px, ${pan.value.y}px) scale(${displayScale.value})`
    }
  })

  function clampPan(): void {
    if (!naturalKnown.value) return
    const maxX = Math.max(0, (nat.value.w * displayScale.value - stageSize.value.w) / 2)
    const maxY = Math.max(0, (nat.value.h * displayScale.value - stageSize.value.h) / 2)
    pan.value = {
      x: Math.min(maxX, Math.max(-maxX, pan.value.x)),
      y: Math.min(maxY, Math.max(-maxY, pan.value.y))
    }
  }

  function resetView(): void {
    userZoom.value = 1
    pan.value = { x: 0, y: 0 }
  }

  /** @param anchor 以舞台中心为原点的指针位置；给定则缩放到光标处，否则以中心缩放 */
  function setUserZoom(next: number, anchor?: { x: number; y: number }): void {
    const clamped = Math.min(MAX_USER_ZOOM, Math.max(MIN_USER_ZOOM, next))
    if (clamped === userZoom.value) return
    if (anchor) {
      const ratio = clamped / userZoom.value
      pan.value = {
        x: anchor.x - (anchor.x - pan.value.x) * ratio,
        y: anchor.y - (anchor.y - pan.value.y) * ratio
      }
    }
    userZoom.value = clamped
    clampPan()
  }

  function onStageWheel(e: WheelEvent): void {
    if (!naturalKnown.value) return
    const rect = stageEl.value?.getBoundingClientRect()
    const anchor = rect
      ? { x: e.clientX - (rect.left + rect.width / 2), y: e.clientY - (rect.top + rect.height / 2) }
      : undefined
    // exp 让每格倍率恒定，且触控板捏合（ctrlKey+wheel）与滚轮共用一条曲线
    setUserZoom(userZoom.value * Math.exp(-e.deltaY * 0.0018), anchor)
  }

  function zoomBy(dir: 1 | -1): void {
    setUserZoom(userZoom.value * (dir > 0 ? 1.25 : 0.8))
  }

  function zoomToFit(): void {
    resetView()
  }

  function zoomToActualSize(): void {
    if (!naturalKnown.value) return
    setUserZoom(1 / fitScale.value)
  }

  /** 双击：适应 ⇄ 实际像素 */
  function toggleActualSize(): void {
    if (isActualSize.value) zoomToFit()
    else zoomToActualSize()
  }

  function onImgLoad(e: Event): void {
    const el = e.target as HTMLImageElement | null
    if (!el?.naturalWidth) return
    nat.value = { w: el.naturalWidth, h: el.naturalHeight }
    resetView()
  }

  function onPanStart(e: MouseEvent): void {
    if (!canPan.value || e.button !== 0) return
    // 标注模式开着时左键归框选 overlay（它盖在 img 正上方），平移让路；滚轮缩放不受影响
    if (isAnnotationMode()) return
    const startX = e.clientX
    const startY = e.clientY
    const base = { ...pan.value }
    panning.value = true
    const onMove = (ev: MouseEvent): void => {
      pan.value = { x: base.x + (ev.clientX - startX), y: base.y + (ev.clientY - startY) }
      clampPan()
    }
    const onUp = (): void => {
      panning.value = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // 舞台尺寸变化（窗口缩放 / 信息面板高度变化）跟随重算；元素随分支切换重建
  let stageObserver: ResizeObserver | null = null
  watch(stageEl, (el) => {
    stageObserver?.disconnect()
    stageObserver = null
    if (!el) {
      stageSize.value = { w: 0, h: 0 }
      return
    }
    stageSize.value = { w: el.clientWidth, h: el.clientHeight }
    if (typeof ResizeObserver === 'undefined') return
    stageObserver = new ResizeObserver(() => {
      stageSize.value = { w: el.clientWidth, h: el.clientHeight }
      clampPan()
    })
    stageObserver.observe(el)
  })

  return {
    MAX_UPSCALE,
    MIN_USER_ZOOM,
    MAX_USER_ZOOM,
    stageEl,
    nat,
    stageSize,
    userZoom,
    pan,
    panning,
    naturalKnown,
    fitScale,
    displayScale,
    isFit,
    isActualSize,
    canPan,
    imgStyle,
    clampPan,
    resetView,
    setUserZoom,
    onStageWheel,
    zoomBy,
    zoomToFit,
    zoomToActualSize,
    toggleActualSize,
    onImgLoad,
    onPanStart,
    stageObserver
  }
}
