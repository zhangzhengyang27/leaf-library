import { DEFAULT_AI_TAG_POLICY, sanitizeAiTagPolicy, type AiTagPolicy } from '@shared/aiTags'
import { prefRepository } from '../db/repos/PrefRepository'

/** E-12：AI 描述写入策略（默认只填空描述，绝不覆盖用户手写备注） */
export type DescriptionPolicy = 'empty-only' | 'overwrite' | 'append' | 'keep'
const DESCRIPTION_POLICY_KEY = 'ai:descriptionPolicy'
const DESCRIPTION_POLICIES: DescriptionPolicy[] = ['empty-only', 'overwrite', 'append', 'keep']

export function getDescriptionPolicy(): DescriptionPolicy {
  const raw = prefRepository.get(DESCRIPTION_POLICY_KEY)
  return DESCRIPTION_POLICIES.includes(raw as DescriptionPolicy)
    ? (raw as DescriptionPolicy)
    : 'empty-only'
}

export function setDescriptionPolicy(policy: unknown): { ok: boolean; error?: string } {
  if (!DESCRIPTION_POLICIES.includes(policy as DescriptionPolicy)) {
    return { ok: false, error: '无效的描述写入策略' }
  }
  prefRepository.set(DESCRIPTION_POLICY_KEY, String(policy))
  return { ok: true }
}

// E-11：AI 标签去污策略按库保存；坏 JSON 回退默认，不让设置页一次误写就锁死标签
const AI_TAG_POLICY_KEY = 'ai:tagPolicy'

export function getAiTagPolicy(): AiTagPolicy {
  const raw = prefRepository.get(AI_TAG_POLICY_KEY)
  if (!raw) return DEFAULT_AI_TAG_POLICY
  try {
    return sanitizeAiTagPolicy(JSON.parse(raw))
  } catch {
    return DEFAULT_AI_TAG_POLICY
  }
}

export function setAiTagPolicy(raw: unknown): { ok: boolean; error?: string } {
  const policy = sanitizeAiTagPolicy(raw)
  if (policy.blacklist.length > 200) return { ok: false, error: '黑名单最多 200 个词' }
  prefRepository.set(AI_TAG_POLICY_KEY, JSON.stringify(policy))
  return { ok: true }
}
