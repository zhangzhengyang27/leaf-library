/**
 * E-11：AI 生成标签的归一化与去污策略。
 *
 * 模型返回的标签直接写库会带来三类污染：大小写/NFC/空白变体、同义重复、
 * 低置信或明确不想入库的词。这里做纯函数处理，调用方只负责提供策略。
 */
export interface AiTagPolicy {
  /** 明确不写入的词（精确匹配，大小写不敏感） */
  blacklist: string[]
  /** 同义词映射：旧名 -> 保留名；键值都按归一化后的比较键匹配 */
  synonyms: Record<string, string>
  /** 低于该置信度的候选丢弃；字符串候选视为 1 */
  minConfidence: number
  /** 每张素材最多写入几个标签 */
  maxPerPhoto: number
}

export interface AiTagCandidate {
  name: string
  confidence: number
}

export const DEFAULT_AI_TAG_POLICY: AiTagPolicy = {
  blacklist: [],
  synonyms: {},
  minConfidence: 0.55,
  maxPerPhoto: 6
}

/** 与 TagRepository 的展示名口径一致：NFC + 折叠连续空白 */
export function normalizeAiTagName(raw: string): string {
  return raw.trim().normalize('NFC').replace(/\s+/g, ' ')
}

function tagKey(name: string): string {
  return normalizeAiTagName(name).toLocaleLowerCase('en-US')
}

/** 把偏好里的任意 JSON 收敛成合法策略；坏字段回退默认值，不让设置页写坏就失控 */
export function sanitizeAiTagPolicy(raw: unknown): AiTagPolicy {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<AiTagPolicy>
  const blacklist = Array.isArray(o.blacklist)
    ? [
        ...new Set(
          o.blacklist
            .filter((x): x is string => typeof x === 'string')
            .map(normalizeAiTagName)
            .filter(Boolean)
        )
      ]
    : []
  const synonyms: Record<string, string> = {}
  if (o.synonyms && typeof o.synonyms === 'object' && !Array.isArray(o.synonyms)) {
    for (const [from, to] of Object.entries(o.synonyms)) {
      if (typeof to !== 'string') continue
      const k = tagKey(from)
      const v = normalizeAiTagName(to)
      if (k && v) synonyms[k] = v
    }
  }
  const minConfidence =
    typeof o.minConfidence === 'number' && Number.isFinite(o.minConfidence)
      ? Math.min(1, Math.max(0, o.minConfidence))
      : DEFAULT_AI_TAG_POLICY.minConfidence
  const maxPerPhoto =
    typeof o.maxPerPhoto === 'number' && Number.isFinite(o.maxPerPhoto)
      ? Math.min(20, Math.max(1, Math.round(o.maxPerPhoto)))
      : DEFAULT_AI_TAG_POLICY.maxPerPhoto
  return { blacklist, synonyms, minConfidence, maxPerPhoto }
}

/** 解析模型输出：兼容字符串数组与 `{name,confidence}` 对象数组 */
export function toAiTagCandidates(rawTags: unknown): AiTagCandidate[] {
  if (!Array.isArray(rawTags)) return []
  const out: AiTagCandidate[] = []
  for (const item of rawTags) {
    let name = ''
    let confidence = 1
    if (typeof item === 'string') {
      name = item
    } else if (item && typeof item === 'object') {
      const o = item as { name?: unknown; confidence?: unknown }
      if (typeof o.name === 'string') name = o.name
      if (typeof o.confidence === 'number' && Number.isFinite(o.confidence)) {
        confidence = Math.min(1, Math.max(0, o.confidence))
      }
    }
    // E-13 同口径：去控制字符/尖括号/花括号/反引号，防止标签名夹带标记
    name = normalizeAiTagName(name.replace(/[<>{}`\p{Cc}]/gu, '')).slice(0, 20)
    if (name) out.push({ name, confidence })
  }
  return out
}

/** 归一化 → 黑名单 → 同义映射 → 去重 → 置信度 → 每张上限 */
export function filterAiTags(rawTags: unknown, policy: AiTagPolicy): string[] {
  const p = sanitizeAiTagPolicy(policy)
  const blacklist = new Set(p.blacklist.map(tagKey))
  const seen = new Set<string>()
  const out: string[] = []
  for (const candidate of toAiTagCandidates(rawTags)) {
    if (candidate.confidence < p.minConfidence) continue
    const key = tagKey(candidate.name)
    if (!key || blacklist.has(key)) continue
    const mapped = p.synonyms[key] ?? candidate.name
    const mappedKey = tagKey(mapped)
    if (!mappedKey || blacklist.has(mappedKey) || seen.has(mappedKey)) continue
    seen.add(mappedKey)
    out.push(mapped)
    if (out.length >= p.maxPerPhoto) break
  }
  return out
}
