/**
 * F-02 · 相机 RAW 预览：优先抽内嵌 JPEG，再回退系统预览
 *
 * 相机 RAW（ARW/CR3/NEF/RAF/DNG/CR2/ORF/RW2…）不是“不能解”，而是传感器数据
 * 需要 demosaic；但文件名/缩略图只需要相机自己写进去的那张 JPEG。所有主流 RAW
 * 容器都至少带 160×120 缩略图，多数带全尺寸或 1616×1080 预览。
 *
 * 做法：在文件里找 JPEG SOI/EOI 段，用 sharp 实际解一遍，按像素面积取最大。
 * - 不依赖 libraw/dcraw，Windows/Linux/macOS 同一套；
 * - 候选可能很多（EXIF 缩略图、全尺寸预览），只保留能解码且 ≥ 8KB 的；
 * - 方向交给 sharp.rotate() 按 EXIF 处理，避免“图对了但横竖反了”。
 * 抽不到（极少数只存 RAW 的机位）再由调用方回退 macOS sips/QuickLook。
 */
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

export interface RawPreviewResult {
  ok: boolean
  width?: number
  height?: number
  /** 选中的内嵌 JPEG 原始字节数，便于日志区分“真预览”与“缩略图放大” */
  sourceBytes?: number
  error?: string
}

const MIN_JPEG_BYTES = 8 * 1024
const MAX_JPEG_BYTES = 48 * 1024 * 1024
const MAX_CANDIDATES = 64

/** 扫出所有看起来完整的 JPEG 段；不在压缩数据里误判 FFD9 依赖 JPEG 的字节填充规则 */
export function findEmbeddedJpegs(buf: Buffer): Buffer[] {
  const out: Buffer[] = []
  let from = 0
  while (out.length < MAX_CANDIDATES) {
    const start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]), from)
    if (start < 0) break
    const end = buf.indexOf(Buffer.from([0xff, 0xd9]), start + 3)
    if (end < 0) break
    const len = end + 2 - start
    if (len >= MIN_JPEG_BYTES && len <= MAX_JPEG_BYTES) out.push(buf.subarray(start, end + 2))
    from = end + 2
  }
  return out
}

/** RAF 的 JPEG 没有 EOI，不能靠 FFD9 扫；头里 offset/length 才是准的（FUJIFILMCCD-RAW） */
export function findRafJpeg(buf: Buffer): Buffer | null {
  if (buf.length < 120 || buf.subarray(0, 15).toString('latin1') !== 'FUJIFILMCCD-RAW') return null
  const offset = buf.readUInt32BE(84)
  const length = buf.readUInt32BE(88)
  if (offset < 100 || length < MIN_JPEG_BYTES || offset + length > buf.length) return null
  const data = buf.subarray(offset, offset + length)
  return data[0] === 0xff && data[1] === 0xd8 ? data : null
}

/**
 * 抽最大内嵌预览并转成 ≤maxPx 的 JPEG。
 * @returns ok=false 时 outPath 不会留下半成品；调用方可继续走系统预览
 */
export async function extractRawPreview(
  filePath: string,
  outPath: string,
  maxPx = 1024
): Promise<RawPreviewResult> {
  let buf: Buffer
  try {
    buf = readFileSync(filePath)
  } catch (err) {
    return { ok: false, error: `读取失败: ${(err as Error).message}` }
  }
  const candidates = findEmbeddedJpegs(buf)
  const raf = findRafJpeg(buf)
  if (raf) candidates.push(raf)
  if (candidates.length === 0) return { ok: false, error: '没有找到内嵌 JPEG' }

  let best: { data: Buffer; width: number; height: number } | null = null
  for (const data of candidates) {
    try {
      const meta = await sharp(data).metadata()
      const width = meta.width ?? 0
      const height = meta.height ?? 0
      if (width < 64 || height < 64) continue
      // 关键：DNG 的 lossless JPEG 也以 FFD8 开头，metadata 能读但解码才报
      // “Bogus Huffman table”；先真解一次 64px，坏候选直接淘汰，别留到最后转码失败
      await sharp(data).resize({ width: 64, height: 64, fit: 'inside' }).toBuffer()
      if (!best || width * height > best.width * best.height) best = { data, width, height }
    } catch {
      /* 候选是坏段/非基线 JPEG，继续试下一个 */
    }
  }
  if (!best) return { ok: false, error: '内嵌 JPEG 均无法解码' }

  try {
    await sharp(best.data)
      .rotate() // EXIF Orientation
      .resize({ width: maxPx, height: maxPx, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toFile(outPath)
    return { ok: true, width: best.width, height: best.height, sourceBytes: best.data.length }
  } catch (err) {
    return { ok: false, error: `转码失败: ${(err as Error).message}` }
  }
}
