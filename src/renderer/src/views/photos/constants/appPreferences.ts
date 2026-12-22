/**
 * 二十八轮：设置页「操控」偏好（localStorage 持久化）。
 * PhotoGrid / PhotoListView 双击时读取，设置页写入。
 */

export type DoubleClickAction = 'preview' | 'system'

const DBL_CLICK_KEY = 'leaf.pref.double-click-action'

export function loadDoubleClickAction(): DoubleClickAction {
  try {
    return localStorage.getItem(DBL_CLICK_KEY) === 'system' ? 'system' : 'preview'
  } catch {
    return 'preview'
  }
}

/** 悬停放大（Eagle 对齐：鼠标停在卡片右下角放大镜上自动放大预览，默认开启） */
const HOVER_ENLARGE_KEY = 'leaf.pref.hover-enlarge'

export function loadHoverEnlargeEnabled(): boolean {
  try {
    return localStorage.getItem(HOVER_ENLARGE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveHoverEnlargeEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HOVER_ENLARGE_KEY, enabled ? 'true' : 'false')
  } catch {
    /* ignore */
  }
}
