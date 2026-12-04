/**
 * E-05：AI 调用用量账本（按库存 pref，默认只留最近 1000 条）。
 *
 * 记录的是计费与排障需要的最小面：任务、模型、token、耗时、成功/错误。
 * 不记录 prompt 正文、Key、文件路径，避免把素材内容带进统计。
 */
import { prefRepository } from '../db/repos/PrefRepository'

export type AiTask = 'text' | 'vision'

export interface AiUsageEntry {
  at: number
  task: AiTask
  model: string
  prompt: number
  completion: number
  durationMs: number
  ok: boolean
  error?: string
}

export interface AiPricing {
  /** 输入价：元 / 百万 token；0 = 未配置，不估算金额 */
  inputPerMillion: number
  /** 输出价：元 / 百万 token */
  outputPerMillion: number
}

export interface AiUsageSummary {
  calls: number
  failures: number
  promptTokens: number
  completionTokens: number
  avgLatencyMs: number
  pricing: AiPricing
  estimatedCost: number
  recent: AiUsageEntry[]
}

const USAGE_KEY = 'ai:usage'
const PRICING_KEY = 'ai:pricing'
const MAX_ENTRIES = 1000
const DEFAULT_PRICING: AiPricing = { inputPerMillion: 0, outputPerMillion: 0 }

function readEntries(): AiUsageEntry[] {
  try {
    const raw = prefRepository.get(USAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((e): e is AiUsageEntry => {
      if (!e || typeof e !== 'object') return false
      const x = e as Partial<AiUsageEntry>
      return (
        typeof x.at === 'number' &&
        (x.task === 'text' || x.task === 'vision') &&
        typeof x.model === 'string' &&
        typeof x.prompt === 'number' &&
        typeof x.completion === 'number' &&
        typeof x.durationMs === 'number' &&
        typeof x.ok === 'boolean'
      )
    })
  } catch {
    return []
  }
}

export function recordAiUsage(entry: AiUsageEntry): void {
  try {
    const entries = readEntries()
    entries.push({
      ...entry,
      prompt: Math.max(0, Math.round(entry.prompt)),
      completion: Math.max(0, Math.round(entry.completion)),
      durationMs: Math.max(0, Math.round(entry.durationMs)),
      error: entry.error?.slice(0, 200)
    })
    const capped = entries.slice(-MAX_ENTRIES)
    prefRepository.set(USAGE_KEY, JSON.stringify(capped))
  } catch {
    /* 统计失败不能影响 AI 调用本身 */
  }
}

export function getAiPricing(): AiPricing {
  try {
    const raw = prefRepository.get(PRICING_KEY)
    if (!raw) return DEFAULT_PRICING
    const parsed = JSON.parse(raw) as Partial<AiPricing>
    return {
      inputPerMillion:
        typeof parsed.inputPerMillion === 'number' && parsed.inputPerMillion >= 0
          ? parsed.inputPerMillion
          : 0,
      outputPerMillion:
        typeof parsed.outputPerMillion === 'number' && parsed.outputPerMillion >= 0
          ? parsed.outputPerMillion
          : 0
    }
  } catch {
    return DEFAULT_PRICING
  }
}

export function setAiPricing(
  pricing: Partial<AiPricing>
): { ok: true } | { ok: false; error: string } {
  const input = pricing.inputPerMillion
  const output = pricing.outputPerMillion
  if (
    typeof input !== 'number' ||
    !Number.isFinite(input) ||
    input < 0 ||
    typeof output !== 'number' ||
    !Number.isFinite(output) ||
    output < 0
  ) {
    return { ok: false, error: '单价必须是非负数' }
  }
  prefRepository.set(
    PRICING_KEY,
    JSON.stringify({ inputPerMillion: input, outputPerMillion: output })
  )
  return { ok: true }
}

export function clearAiUsage(): { ok: true } {
  prefRepository.set(USAGE_KEY, '[]')
  return { ok: true }
}

export function getAiUsageSummary(recentLimit = 20): AiUsageSummary {
  const entries = readEntries()
  const pricing = getAiPricing()
  let promptTokens = 0
  let completionTokens = 0
  let failures = 0
  let latency = 0
  for (const e of entries) {
    promptTokens += e.prompt
    completionTokens += e.completion
    latency += e.durationMs
    if (!e.ok) failures += 1
  }
  const estimatedCost =
    (promptTokens / 1_000_000) * pricing.inputPerMillion +
    (completionTokens / 1_000_000) * pricing.outputPerMillion
  return {
    calls: entries.length,
    failures,
    promptTokens,
    completionTokens,
    avgLatencyMs: entries.length ? Math.round(latency / entries.length) : 0,
    pricing,
    estimatedCost: Math.round(estimatedCost * 1_000_000) / 1_000_000,
    recent: entries.slice(-Math.max(1, recentLimit)).reverse()
  }
}
