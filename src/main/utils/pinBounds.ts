/** C-12：把贴图窗口约束在显示器工作区内，避免拖到屏幕外。 */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export function clampToWorkArea(
  x: number,
  y: number,
  w: number,
  h: number,
  workArea: Rect
): { x: number; y: number } {
  const maxX = workArea.x + workArea.width - w
  const maxY = workArea.y + workArea.height - h
  return {
    x: Math.round(Math.max(workArea.x, Math.min(x, maxX))),
    y: Math.round(Math.max(workArea.y, Math.min(y, maxY)))
  }
}
