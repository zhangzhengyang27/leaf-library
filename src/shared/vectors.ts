/**
 * Leaf · 向量存储的公共件（G1 图像向量塔）
 *
 * 单位向量存 Float32 little-endian BLOB。写入前一律 L2 归一，读取后余弦就退化成点积。
 *
 * 为什么要 `parseVector` 里那一串校验：D-017 那轮踩过「建索引静默零向量」——
 * 零向量的余弦恒为 0，界面表现为"检索永远无结果"但没有任何报错。
 * 所以归一化失败（模长为 0 / 含 NaN / 含 Infinity）必须显式拒绝，
 * 而不是存一个看着正常的 3KB BLOB 下去。
 */

export function l2Normalize(v: Float32Array): Float32Array | null {
  let sum = 0
  for (let i = 0; i < v.length; i++) {
    const x = v[i]
    if (!Number.isFinite(x)) return null
    sum += x * x
  }
  const norm = Math.sqrt(sum)
  if (!Number.isFinite(norm) || norm < 1e-8) return null
  const out = new Float32Array(v.length)
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm
  return out
}

export function vectorToBlob(v: Float32Array): Buffer {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength)
}

/** IEEE 754 binary16 编码（H-05：磁盘占用减半，CLIP 检索精度足够） */
function float32ToHalf(x: number): number {
  const f32 = new Float32Array(1)
  const u32 = new Uint32Array(f32.buffer)
  f32[0] = x
  const bits = u32[0]
  const sign = (bits >>> 16) & 0x8000
  const exp = (bits >>> 23) & 0xff
  let mant = bits & 0x7fffff
  if (exp === 0xff) return sign | (mant ? 0x7e00 : 0x7c00)
  let e = exp - 127 + 15
  if (e >= 0x1f) return sign | 0x7c00
  if (e <= 0) {
    if (e < -10) return sign
    mant |= 0x800000
    const shift = 14 - e
    let half = (mant + (1 << (shift - 1))) >>> shift
    // 舍入进位到指数位：回落到最小规格化数
    if (half >= 0x400) half = 0x400
    return sign | half
  }
  // round-to-nearest-even
  const round = mant & 0x1fff
  mant >>>= 13
  if (round > 0x1000 || (round === 0x1000 && (mant & 1) === 1)) {
    mant += 1
    if (mant === 0x400) {
      mant = 0
      e += 1
      if (e >= 0x1f) return sign | 0x7c00
    }
  }
  return sign | (e << 10) | mant
}

function halfToFloat32(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const exp = (h >>> 10) & 0x1f
  const mant = h & 0x3ff
  if (exp === 0) return sign * mant * Math.pow(2, -24)
  if (exp === 0x1f) return mant ? NaN : sign * Infinity
  return sign * (1 + mant / 1024) * Math.pow(2, exp - 15)
}

export function vectorToFloat16Blob(v: Float32Array): Buffer {
  const out = Buffer.allocUnsafe(v.length * 2)
  for (let i = 0; i < v.length; i++) {
    const half = float32ToHalf(v[i])
    out.writeUInt16LE(half, i * 2)
  }
  return out
}

export type VectorEncoding = 'f32' | 'f16'

/** f16 位型 → 数值查表（65536 项，首次用时构建）。批量检索避免逐条分配 Float32。 */
let halfTable: Float32Array | null = null
function getHalfTable(): Float32Array {
  if (halfTable) return halfTable
  const t = new Float32Array(65536)
  for (let h = 0; h < 65536; h++) t[h] = halfToFloat32(h)
  halfTable = t
  return t
}

/**
 * H-05/H-04：f16 向量与 f32 查询直接点积，不构造中间 Float32Array。
 * 存储向量写入前已 L2 归一，因此点积即余弦；长度不符返回 -1。
 */
export function cosineFloat16(query: Float32Array, blob: Buffer | Uint8Array): number {
  if (!blob || blob.byteLength !== query.length * 2) return -1
  const t = getHalfTable()
  let dot = 0
  for (let i = 0; i < query.length; i++) {
    dot += query[i] * t[blob[i * 2] | (blob[i * 2 + 1] << 8)]
  }
  return dot
}

/** 读取任一编码的向量；f16 先升回 Float32，再做与 f32 相同的长度/有限性/模长校验 */
export function parseStoredVector(
  blob: Buffer | Uint8Array,
  dim: number,
  encoding: VectorEncoding = 'f32'
): Float32Array | null {
  if (encoding === 'f32') return parseVector(blob, dim)
  if (!blob || blob.byteLength !== dim * 2) return null
  const v = new Float32Array(dim)
  for (let i = 0; i < dim; i++) {
    const half = blob[i * 2] | (blob[i * 2 + 1] << 8)
    v[i] = halfToFloat32(half)
  }
  let sum = 0
  for (let i = 0; i < dim; i++) {
    if (!Number.isFinite(v[i])) return null
    sum += v[i] * v[i]
  }
  if (sum < 0.9 || sum > 1.1) return null
  return v
}

/** 长度/维度/有限性任一不合格返回 null（调用方按"这条没有向量"处理） */
export function parseVector(blob: Buffer | Uint8Array, dim: number): Float32Array | null {
  if (!blob || blob.byteLength !== dim * 4) return null
  const copy = new Uint8Array(blob.buffer, blob.byteOffset, blob.byteLength)
  const v = new Float32Array(copy.buffer.slice(0))
  if (v.length !== dim) return null
  let sum = 0
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i])) return null
    sum += v[i] * v[i]
  }
  // 存进去的应当已经是单位向量；模长明显不为 1 说明写入方绕过了归一化
  if (sum < 0.9 || sum > 1.1) return null
  return v
}

/** 两个（已归一的）向量余弦 = 点积；维度不一致返回 -1（不可比） */
export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return -1
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i]
  return dot
}
