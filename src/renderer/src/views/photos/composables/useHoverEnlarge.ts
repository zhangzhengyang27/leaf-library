/**
 * 悬停放大（Eagle 对齐）：
 * - 鼠标停在卡片右下角放大镜按钮上约 350ms → 在卡片侧边浮出 1024 缩略放大预览
 * - 按住 Z 键并悬停任意卡片 → 立即放大预览；松开 Z 或移出卡片关闭
 * 状态集中在模块级单例，避免每张卡片各自持有计时器；仅渲染一个浮层。
 */
import { ref, shallowRef } from 'vue'
import type { Photo } from '../../../types/photo'
import { loadHoverEnlargeEnabled, saveHoverEnlargeEnabled } from '../constants/appPreferences'

export type HoverEnlargeSource = 'magnifier' | 'z'

export interface HoverEnlargeRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export interface HoverEnlargeSession {
  photo: Photo
  anchor: HoverEnlargeRect
  source: HoverEnlargeSource
}

export const HOVER_ENLARGE_DELAY_MS = 350
const HIDE_DELAY_MS = 80

const enabled = ref(loadHoverEnlargeEnabled())
const session = shallowRef<HoverEnlargeSession | null>(null)
const zHeld = ref(false)
const hovered = shallowRef<{ photo: Photo; anchor: HoverEnlargeRect } | null>(null)
let showTimer: number | undefined
let hideTimer: number | undefined

function clearShowTimer(): void {
  if (showTimer !== undefined) {
    window.clearTimeout(showTimer)
    showTimer = undefined
  }
}

function clearHideTimer(): void {
  if (hideTimer !== undefined) {
    window.clearTimeout(hideTimer)
    hideTimer = undefined
  }
}

export function isEnlargeablePhoto(photo: Photo): boolean {
  return photo.kind === 'image' || photo.kind === 'video'
}

export function rectOf(el: Element): HoverEnlargeRect {
  const r = el.getBoundingClientRect()
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height
  }
}

/**
 * 计算放大浮层位置：优先贴卡片右侧，空间不足翻到左侧；
 * 左右都不够（窄窗）时居中；垂直以卡片中线对齐并夹在视口内。
 */
export function computeHoverEnlargePosition(
  anchor: HoverEnlargeRect,
  viewport: { width: number; height: number },
  panelWidth: number,
  panelHeight: number,
  margin = 12
): { left: number; top: number; width: number } {
  const width = Math.max(160, Math.min(panelWidth, viewport.width - margin * 2))
  const rightCandidate = anchor.right + margin
  const leftCandidate = anchor.left - width - margin
  let left: number
  if (rightCandidate + width <= viewport.width - margin) left = rightCandidate
  else if (leftCandidate >= margin) left = leftCandidate
  else left = Math.max(margin, (viewport.width - width) / 2)

  const height = Math.min(panelHeight, viewport.height - margin * 2)
  let top = anchor.top + anchor.height / 2 - height / 2
  top = Math.min(Math.max(margin, top), Math.max(margin, viewport.height - height - margin))
  return { left, top, width }
}

export function hideHoverEnlarge(): void {
  clearShowTimer()
  clearHideTimer()
  session.value = null
}

export function showHoverEnlargeNow(
  photo: Photo,
  anchor: HoverEnlargeRect,
  source: HoverEnlargeSource
): void {
  if (!enabled.value || !isEnlargeablePhoto(photo)) return
  clearShowTimer()
  clearHideTimer()
  session.value = { photo, anchor, source }
}

export function scheduleHoverEnlarge(
  photo: Photo,
  anchor: HoverEnlargeRect,
  source: HoverEnlargeSource,
  delay = HOVER_ENLARGE_DELAY_MS
): void {
  if (!enabled.value || !isEnlargeablePhoto(photo)) return
  clearShowTimer()
  clearHideTimer()
  showTimer = window.setTimeout(() => {
    showTimer = undefined
    showHoverEnlargeNow(photo, anchor, source)
  }, delay)
}

export function cancelScheduledHoverEnlarge(): void {
  clearShowTimer()
}

/** 离开触发源时稍作延迟再关闭，允许鼠标移入放大浮层继续查看 */
export function scheduleHideHoverEnlarge(): void {
  clearShowTimer()
  clearHideTimer()
  hideTimer = window.setTimeout(() => {
    hideTimer = undefined
    session.value = null
  }, HIDE_DELAY_MS)
}

export function cancelHideHoverEnlarge(): void {
  clearHideTimer()
}

export function setHoveredForEnlarge(photo: Photo, anchor: HoverEnlargeRect | null): void {
  if (anchor) {
    hovered.value = { photo, anchor }
    if (zHeld.value) showHoverEnlargeNow(photo, anchor, 'z')
    return
  }
  if (hovered.value?.photo.id === photo.id) {
    hovered.value = null
    if (session.value?.source === 'z') hideHoverEnlarge()
  }
}

export function setZHeld(held: boolean): void {
  zHeld.value = held
  if (held) {
    const current = hovered.value
    if (current) showHoverEnlargeNow(current.photo, current.anchor, 'z')
    return
  }
  if (session.value?.source === 'z') hideHoverEnlarge()
}

export function setHoverEnlargeEnabled(next: boolean): void {
  enabled.value = next
  saveHoverEnlargeEnabled(next)
  if (!next) hideHoverEnlarge()
}

export function useHoverEnlarge(): {
  enabled: typeof enabled
  session: typeof session
  zHeld: typeof zHeld
} {
  return { enabled, session, zHeld }
}
