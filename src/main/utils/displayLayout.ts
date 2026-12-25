/**
 * C-11 · 多显示器布局摘要（截图排障用）
 *
 * 截图库 electron-screenshots 自己按 display.bounds 建窗；混合 DPI/负坐标/HDR 出问题时，
 * 光看“截出来歪了”无法定位。这里把 Electron `screen.getAllDisplays()` 的关键事实
 * 归一成一行日志：显示器数、联合边界（可能为负）、缩放是否混合、主屏是谁。
 * 不参与截图合成，纯诊断，失败也不阻断。
 */
export interface DisplayLike {
  id: number
  bounds: { x: number; y: number; width: number; height: number }
  scaleFactor?: number
  rotation?: number
  internal?: boolean
}

export interface DisplaySummary {
  count: number
  /** 所有显示器 bounds 的并集（左上可能为负，Windows 副屏在主屏左侧就是负坐标） */
  union: { x: number; y: number; width: number; height: number }
  scales: number[]
  mixedScale: boolean
  hasNegativeOrigin: boolean
  rotations: number[]
  ids: number[]
}

export function summarizeDisplays(displays: DisplayLike[]): DisplaySummary {
  if (displays.length === 0) {
    return {
      count: 0,
      union: { x: 0, y: 0, width: 0, height: 0 },
      scales: [],
      mixedScale: false,
      hasNegativeOrigin: false,
      rotations: [],
      ids: []
    }
  }
  const minX = Math.min(...displays.map((d) => d.bounds.x))
  const minY = Math.min(...displays.map((d) => d.bounds.y))
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width))
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height))
  const scales = [...new Set(displays.map((d) => Number(d.scaleFactor ?? 1)))].sort((a, b) => a - b)
  return {
    count: displays.length,
    union: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    scales,
    mixedScale: scales.length > 1,
    hasNegativeOrigin: minX < 0 || minY < 0,
    rotations: [...new Set(displays.map((d) => Number(d.rotation ?? 0)))].sort((a, b) => a - b),
    ids: displays.map((d) => d.id)
  }
}

/** 联合坐标 → 落在哪块屏的本地坐标；不在任何屏返回 null（缩放/负坐标换算的纯函数部分） */
export function locatePoint(
  point: { x: number; y: number },
  displays: DisplayLike[]
): { id: number; localX: number; localY: number; scaleFactor: number } | null {
  for (const d of displays) {
    const { x, y, width, height } = d.bounds
    if (point.x >= x && point.x < x + width && point.y >= y && point.y < y + height) {
      return {
        id: d.id,
        localX: point.x - x,
        localY: point.y - y,
        scaleFactor: d.scaleFactor ?? 1
      }
    }
  }
  return null
}
