/**
 * 截图文件命名 / dataURL 解码 / 重名序号——纯 Node 逻辑，不依赖 electron（可单测）。
 */
import { join } from 'node:path'
import { existsSync, readdirSync } from 'node:fs'
import { truncateUtf8Bytes, utf8ByteLength } from '@shared/filename'

/** Windows 传统 MAX_PATH 上限（含结尾 NUL 前 259 字节）；留 8 字节给 " 9999" 后缀 */
const WINDOWS_MAX_PATH_BYTES = 259
const WINDOWS_SUFFIX_RESERVE = 8

export function formatTimestamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`
}

export function screenshotFileName(now: Date = new Date()): string {
  return `Screenshot - ${formatTimestamp(now)}`
}

export function decodeDataUrl(
  dataUrl: string
): { mime: 'image/png' | 'image/jpeg'; ext: '.png' | '.jpg'; buffer: Buffer } | null {
  const m = /^data:(image\/(?:png|jpeg));base64,([\s\S]+)$/.exec(dataUrl)
  if (!m) return null
  const mime = m[1] as 'image/png' | 'image/jpeg'
  return { mime, ext: mime === 'image/png' ? '.png' : '.jpg', buffer: Buffer.from(m[2], 'base64') }
}

/** B-18：跨平台同名判定键——NFC + casefold，避免 macOS/Linux 上 A.jpg 与 a.jpg 互相覆盖 */
export function nameCompareKey(name: string): string {
  return name.normalize('NFC').toLocaleLowerCase('en-US')
}

export function uniqueFilePath(dir: string, base: string, ext: string): string {
  // Windows MAX_PATH：目录 + 文件名 + 扩展名 + 重名后缀要压进 259 字节。
  // 文件名本身已由 sanitizeFileNameBase 截到 240 字节，这里再按实际目录长度收一次。
  let safeBase = base.normalize('NFC')
  const safeExt = ext.normalize('NFC')
  if (process.platform === 'win32') {
    const budget =
      WINDOWS_MAX_PATH_BYTES -
      utf8ByteLength(dir) -
      utf8ByteLength(safeExt) -
      WINDOWS_SUFFIX_RESERVE
    safeBase = truncateUtf8Bytes(safeBase, Math.max(1, budget)) || 'file'
  }
  // 目录项按比较键建集合：大小写/Unicode 归一化后相同即视为冲突。
  // readdir 失败（目录刚被删/无权限）时退回 existsSync 精确判定，不阻塞写入。
  let existing: Set<string> | null = null
  try {
    existing = new Set(readdirSync(dir).map(nameCompareKey))
  } catch {
    existing = null
  }
  let candidate = join(dir, `${safeBase}${safeExt}`)
  let n = 2
  const conflicts = (p: string): boolean => {
    const name = p.slice(dir.length + 1)
    return (existing?.has(nameCompareKey(name)) ?? false) || existsSync(p)
  }
  while (conflicts(candidate)) {
    candidate = join(dir, `${safeBase} ${n}${safeExt}`)
    n += 1
  }
  return candidate
}
