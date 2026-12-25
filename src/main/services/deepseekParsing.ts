import { DEFAULT_AI_TAG_POLICY, filterAiTags, type AiTagPolicy } from '@shared/aiTags'

/** 容错解析：剥 ```json 围栏后取 pattern 字段 */
export function parseRenamePattern(raw: string): string | null {
  const stripped = raw
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const obj = JSON.parse(stripped.slice(start, end + 1)) as { pattern?: unknown }
    return typeof obj.pattern === 'string' && obj.pattern.trim() ? obj.pattern.trim() : null
  } catch {
    return null
  }
}

/** 容错解析：剥掉可能的 ```json 围栏，再取第一个对象 */
export function parseSuggest(
  raw: string,
  policy: AiTagPolicy = DEFAULT_AI_TAG_POLICY
): { description: string; tags: string[] } | null {
  const stripped = raw
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let obj: unknown
  try {
    obj = JSON.parse(stripped.slice(start, end + 1))
  } catch {
    return null
  }
  const o = obj as { description?: unknown; tags?: unknown }
  // E-13：输出白名单——长度截断 + 去控制字符/标签式包裹，避免 OCR 里的注入文本原样落库
  const description =
    typeof o.description === 'string'
      ? o.description
          .replace(/[\p{Cc}]/gu, '')
          .trim()
          .slice(0, 300)
      : ''
  // E-11：归一化/黑名单/同义合并/置信度/每张上限统一走纯函数，模型给字符串或对象都兼容
  const tags = filterAiTags(o.tags, policy)
  if (!description && tags.length === 0) return null
  return { description, tags }
}
