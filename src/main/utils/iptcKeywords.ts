/**
 * IPTC / XMP 元数据关键字 → 素材标签（共享纯函数，便于单测）。
 *
 * exifr 在 `parse(file, true)` 时会把多个段合并到同一输出对象：
 * - IPTC 2:25 Keywords → `Keywords`（2:20 SupplementalCategories → `SupplementalCategories`）
 * - XMP dc:subject → `subject`
 * - Windows XPKeywords → `XPKeywords`（UTF-16LE，分号分隔）
 * XMP 已是 UTF-8；IPTC 的 UTF-8 内容可能被 exifr 按 latin1 读出，需要做可逆修复。
 */
export interface MetadataKeywordSource {
  Keywords?: unknown
  subject?: unknown
  SupplementalCategories?: unknown
  XPKeywords?: unknown
}

const MAX_TAGS = 50
const MAX_TAG_LENGTH = 50

/** 修复“UTF-8 字节被按 latin1 解读”的乱码；无法无损修复时原样返回 */
export function repairUtf8Mojibake(value: string): string {
  if (!/[\u0080-\u00ff]/.test(value)) return value
  try {
    const decoded = Buffer.from(value, 'latin1').toString('utf8')
    if (decoded !== value && !decoded.includes('\uFFFD')) return decoded
  } catch {
    /* 保留原值 */
  }
  return value
}

function decodeXpKeywords(value: unknown): string[] {
  let text = ''
  if (value instanceof Uint8Array) {
    text = Buffer.from(value).toString('utf16le')
  } else if (typeof value === 'string') {
    text = value
  } else {
    return []
  }
  return text
    .split('\u0000')
    .join('')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
}

function toStringList(value: unknown, repair: boolean): string[] {
  if (typeof value === 'string') {
    const text = repair ? repairUtf8Mojibake(value) : value
    return text.trim() ? [text] : []
  }
  if (Array.isArray(value)) {
    const out: string[] = []
    for (const item of value) {
      if (typeof item === 'string') {
        const text = repair ? repairUtf8Mojibake(item) : item
        if (text.trim()) out.push(text)
      } else if (item instanceof Uint8Array) {
        const text = Buffer.from(item).toString('utf8').trim()
        if (text) out.push(text)
      }
    }
    return out
  }
  if (value instanceof Uint8Array) {
    const text = Buffer.from(value).toString('utf8').trim()
    return text ? [text] : []
  }
  return []
}

/** 控制字符（含换行/制表）替换为空格，交给后续空白折叠统一处理 */
function replaceControlChars(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    out += code < 0x20 || code === 0x7f ? ' ' : value[i]
  }
  return out
}

/** 清理单个关键字：NFC、折叠空白、去控制字符与首尾空白，截断到标签长度上限 */
export function normalizeKeyword(raw: string): string {
  const cleaned = replaceControlChars(raw.normalize('NFC')).replace(/\s+/g, ' ').trim()
  return cleaned.slice(0, MAX_TAG_LENGTH).trim()
}

/** 从 exifr 输出提取候选关键字（已归一、按小写去重、上限 50） */
export function extractMetadataKeywords(source: MetadataKeywordSource | undefined): string[] {
  if (!source) return []
  const raw: string[] = [
    ...toStringList(source.Keywords, true),
    ...toStringList(source.SupplementalCategories, true),
    ...toStringList(source.subject, false),
    ...decodeXpKeywords(source.XPKeywords)
  ]
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    const clean = normalizeKeyword(item)
    if (!clean) continue
    const key = clean.toLocaleLowerCase('en-US')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= MAX_TAGS) break
  }
  return out
}

/** 把元数据关键字合并到已有标签（保留已有标签顺序，不区分大小写去重，总数上限 50） */
export function mergeKeywordTags(existing: string[], incoming: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const name of [...existing, ...incoming]) {
    const clean = normalizeKeyword(name)
    if (!clean) continue
    const key = clean.toLocaleLowerCase('en-US')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= MAX_TAGS) break
  }
  return out
}
