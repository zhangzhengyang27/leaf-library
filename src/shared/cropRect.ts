/** F-12：归一化裁切框（0–1）；main 与 renderer 共用，保证 UI 预校验与落库口径一致 */
export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

const MIN_SIDE = 0.01

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

export function normalizeCropRect(input: unknown): CropRect {
  const raw = (input ?? {}) as Partial<CropRect>
  const x = clamp01(Number(raw.x))
  const y = clamp01(Number(raw.y))
  const w = Math.min(clamp01(Number(raw.w)), 1 - x)
  const h = Math.min(clamp01(Number(raw.h)), 1 - y)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < MIN_SIDE || h < MIN_SIDE) {
    throw new Error('裁切区域太小或坐标不合法')
  }
  return { x, y, w, h }
}
