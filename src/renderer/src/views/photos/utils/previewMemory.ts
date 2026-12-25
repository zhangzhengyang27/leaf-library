/**
 * F-15：预览解码内存闸。
 *
 * 60MP 以上默认只加载 2048 缩略图；用户明确要求时才解码原图。
 * 阈值按像素总数而非文件大小：100MP JPEG 与 100MP TIFF 的内存风险一致。
 */
export const OVERSIZE_PIXEL_LIMIT = 60_000_000

export function shouldDownsamplePreview(width?: number | null, height?: number | null): boolean {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false
  return w * h > OVERSIZE_PIXEL_LIMIT
}
