/**
 * jxl / hdr 专用解码档。
 *
 * 现有通道分工：
 * - sharp：主流位图；
 * - HEIC：sips / heic-decode wasm；
 * - RASTER_EXTENSIONS：自带 ffmpeg 光栅化（bmp/exr/tga/dpx/sgi/jp2/dds）；
 * - 本文件：JPEG XL 走 @jsquash/jxl（libjxl wasm），Radiance HDR 走 hdrify（纯 JS
 *   RGBE 解析 + Reinhard/ACES 色调映射）。
 *
 * 两个库都是纯 ESM，主进程产物是 CJS：这里用动态 import 懒加载，只有真正遇到
 * 对应格式时才付加载成本；解码/重编码过程纳入全局 withImageDecode 并发闸。
 */

import {
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { extname, join } from 'path'
import sharp from 'sharp'
import { withImageDecode } from './decodeSemaphore'

export interface ImageDimensions {
  width: number
  height: number
}

export interface ReadableTempImage {
  path: string
  cleanup: () => void
}

/** 单文件上限：wasm 全分辨率解码会在主进程里占 w×h×4 内存，拒绝异常巨包 */
const MAX_EXTRA_IMAGE_BYTES = 64 * 1024 * 1024
/** 转 sharp 前的长边上限，与 ffmpeg 兜底档保持一致（足够 1024 预览与 256 缩略图） */
const MAX_RASTER_EDGE = 2048
const HEADER_PROBE_BYTES = 64 * 1024

export function isJxlPath(filePath: string): boolean {
  return extname(filePath).toLowerCase() === '.jxl'
}

export function isHdrPath(filePath: string): boolean {
  return extname(filePath).toLowerCase() === '.hdr'
}

function readHead(filePath: string, maxBytes = HEADER_PROBE_BYTES): Buffer {
  const fd = openSync(filePath, 'r')
  try {
    const size = fstatSync(fd).size
    const len = Math.min(maxBytes, size)
    const buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, 0)
    return buf
  } finally {
    closeSync(fd)
  }
}

/** DDS：128 字节头，dwHeight @12 / dwWidth @16（小端） */
export function parseDdsDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'DDS ') return null
  const height = buf.readUInt32LE(12)
  const width = buf.readUInt32LE(16)
  if (!width || !height) return null
  return { width, height }
}

/** Radiance HDR：文本头里找 `-Y 高度 +X 宽度`（也兼容 X/Y 顺序对调） */
export function parseHdrDimensions(buf: Buffer): ImageDimensions | null {
  const text = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1')
  const m = /[+-]([XY])\s+(\d+)\s+[+-]([XY])\s+(\d+)/.exec(text)
  if (!m) return null
  const first = { axis: m[1], value: Number(m[2]) }
  const second = { axis: m[3], value: Number(m[4]) }
  const width = first.axis === 'X' ? first.value : second.axis === 'X' ? second.value : 0
  const height = first.axis === 'Y' ? first.value : second.axis === 'Y' ? second.value : 0
  if (!width || !height) return null
  return { width, height }
}

/** 从裸码流或 ISOBMFF 容器（jxlc / jxlp）里取出码流片段；只解析头部字节即可拿尺寸 */
function extractJxlCodestream(buf: Buffer): Buffer | null {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0x0a) return buf
  if (buf.length < 20) return null
  if (buf.readUInt32BE(0) !== 12 || buf.toString('ascii', 4, 8) !== 'JXL ') return null
  const parts: Buffer[] = []
  let offset = 12
  while (offset + 8 <= buf.length) {
    let size = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    let headerSize = 8
    if (size === 1) {
      if (offset + 16 > buf.length) break
      const big = buf.readBigUInt64BE(offset + 8)
      if (big > BigInt(buf.length)) break
      size = Number(big)
      headerSize = 16
    } else if (size === 0) {
      size = buf.length - offset
    }
    const dataStart = offset + headerSize
    if (size < headerSize || dataStart > buf.length) break
    const dataEnd = Math.min(buf.length, offset + size)
    if (type === 'jxlc') {
      parts.push(buf.subarray(dataStart, dataEnd))
      break
    }
    if (type === 'jxlp' && dataEnd - dataStart > 4) {
      parts.push(buf.subarray(dataStart + 4, dataEnd))
    }
    offset = dataEnd
  }
  return parts.length ? Buffer.concat(parts) : null
}

/** JXL SizeHeader（ISO/IEC 18181-1 §11.1）：LSB-first 位流，只读宽高不解码像素 */
export function parseJxlDimensions(buf: Buffer): ImageDimensions | null {
  const cs = extractJxlCodestream(buf)
  if (!cs || cs.length < 4 || cs[0] !== 0xff || cs[1] !== 0x0a) return null
  let bitPos = 16
  const readBit = (): number => {
    const byte = cs[bitPos >> 3]
    if (byte === undefined) throw new RangeError('truncated JXL header')
    const value = (byte >> (bitPos & 7)) & 1
    bitPos += 1
    return value
  }
  const readBits = (n: number): number => {
    let value = 0
    for (let i = 0; i < n; i++) value |= readBit() << i
    return value
  }
  const readFullDist = (): number => {
    const selector = readBits(2)
    if (selector === 0) return readBits(9) + 1
    if (selector === 1) return readBits(13) + 1
    if (selector === 2) return readBits(18) + 1
    return readBits(30) + 1
  }
  const ratios: ReadonlyArray<readonly [number, number]> = [
    [1, 1],
    [12, 10],
    [4, 3],
    [3, 2],
    [16, 9],
    [5, 4],
    [2, 1]
  ]
  try {
    const div8 = readBit() === 1
    const height = div8 ? 8 * (readBits(5) + 1) : readFullDist()
    const ratio = readBits(3)
    let width: number
    if (ratio !== 0) {
      const [num, den] = ratios[ratio - 1]
      width = Math.floor((height * num) / den)
    } else {
      width = div8 ? 8 * (readBits(5) + 1) : readFullDist()
    }
    return width > 0 && height > 0 ? { width, height } : null
  } catch {
    return null
  }
}

/** 头部探测：只读前 64KB，失败返回 null（交给调用方走 sharp/兜底） */
export function probeExtraImageDimensions(filePath: string): ImageDimensions | null {
  try {
    const head = readHead(filePath)
    if (isJxlPath(filePath)) return parseJxlDimensions(head)
    if (isHdrPath(filePath)) return parseHdrDimensions(head)
    if (extname(filePath).toLowerCase() === '.dds') return parseDdsDimensions(head)
    return null
  } catch {
    return null
  }
}

function assertReadableSize(filePath: string): void {
  const size = statSync(filePath).size
  if (size > MAX_EXTRA_IMAGE_BYTES) {
    throw new Error(`图片超出解码体积上限 (${size}B > ${MAX_EXTRA_IMAGE_BYTES}B)`)
  }
}

function writeTempPng(png: Buffer): ReadableTempImage {
  const path = join(
    tmpdir(),
    `leaf-extra_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`
  )
  try {
    writeFileSync(path, png)
  } catch (err) {
    rmSync(path, { force: true })
    throw err
  }
  return { path, cleanup: () => rmSync(path, { force: true }) }
}

interface JxlDecoderModule {
  default: (buffer: ArrayBuffer) => Promise<{
    width: number
    height: number
    data: Uint8ClampedArray
  }>
  init: (module: WebAssembly.Module) => Promise<unknown>
}

let jxlDecoderPromise: Promise<JxlDecoderModule> | null = null

function resolveJxlDecoderWasm(): string {
  try {
    return require.resolve('@jsquash/jxl/codec/dec/jxl_dec.wasm')
  } catch {
    return join(process.cwd(), 'node_modules/@jsquash/jxl/codec/dec/jxl_dec.wasm')
  }
}

async function getJxlDecoder(): Promise<JxlDecoderModule> {
  if (!jxlDecoderPromise) {
    jxlDecoderPromise = (async () => {
      const mod = (await import('@jsquash/jxl/decode.js')) as unknown as JxlDecoderModule
      const wasm = new WebAssembly.Module(readFileSync(resolveJxlDecoderWasm()))
      await mod.init(wasm)
      return mod
    })().catch((err) => {
      jxlDecoderPromise = null
      throw err
    })
  }
  return jxlDecoderPromise
}

async function decodeJxlToPng(filePath: string): Promise<Buffer> {
  assertReadableSize(filePath)
  const bytes = readFileSync(filePath)
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return withImageDecode(async () => {
    const { default: decode } = await getJxlDecoder()
    const img = await decode(arrayBuffer as ArrayBuffer)
    if (!img.width || !img.height || !img.data?.length) {
      throw new Error(`JXL 解码无有效像素: ${filePath}`)
    }
    return sharp(Buffer.from(img.data), {
      raw: { width: img.width, height: img.height, channels: 4 }
    })
      .resize({
        width: MAX_RASTER_EDGE,
        height: MAX_RASTER_EDGE,
        fit: 'inside',
        withoutEnlargement: true
      })
      .png()
      .toBuffer()
  })
}

type HdrifyModule = typeof import('hdrify')
let hdrifyPromise: Promise<HdrifyModule> | null = null

async function getHdrify(): Promise<HdrifyModule> {
  if (!hdrifyPromise) {
    hdrifyPromise = import('hdrify').catch((err) => {
      hdrifyPromise = null
      throw err
    })
  }
  return hdrifyPromise
}

async function decodeHdrToPng(filePath: string): Promise<Buffer> {
  assertReadableSize(filePath)
  const bytes = readFileSync(filePath)
  return withImageDecode(async () => {
    const { convertHDRToLDR } = await getHdrify()
    const { width, height, ldrData } = convertHDRToLDR(new Uint8Array(bytes), {
      toneMapping: 'reinhard'
    })
    if (!width || !height || !ldrData?.length) {
      throw new Error(`HDR 解码无有效像素: ${filePath}`)
    }
    return sharp(Buffer.from(ldrData), {
      raw: { width, height, channels: 3 }
    })
      .resize({
        width: MAX_RASTER_EDGE,
        height: MAX_RASTER_EDGE,
        fit: 'inside',
        withoutEnlargement: true
      })
      .png()
      .toBuffer()
  })
}

/** 转成 sharp 可读的临时 PNG，调用方在 finally 里 cleanup() */
export async function toSharpReadableViaJxl(filePath: string): Promise<ReadableTempImage> {
  return writeTempPng(await decodeJxlToPng(filePath))
}

export async function toSharpReadableViaHdr(filePath: string): Promise<ReadableTempImage> {
  return writeTempPng(await decodeHdrToPng(filePath))
}
