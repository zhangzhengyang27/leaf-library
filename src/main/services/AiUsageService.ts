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

export interface AiUsageBreakdown {
  calls: number
  failures: number
  promptTokens: number
  completionTokens: number
  estimatedCost: number
}

export interface AiUsageSummary {
  calls: number
  failures: number
  promptTokens: number
  completionTokens: number
  avgLatencyMs: number
  pricing: AiPricing
  estimatedCost: number
  budgetCny: number
  budgetExceeded: boolean
  byTask: Record<AiTask, AiUsageBreakdown>
  byModel: Array<AiUsageBreakdown & { model: string }>
  recent: AiUsageEntry[]
}

const USAGE_KEY = 'ai:usage'
const PRICING_KEY = 'ai:pricing'
const BUDGET_KEY = 'ai:budget-cny'
const LOCAL_ONLY_KEY = 'ai:local-only'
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

export function getAiBudget(): number {
  try {
    const raw = prefRepository.get(BUDGET_KEY)
    const n = raw ? Number(raw) : 0
    return Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

export function setAiBudget(value: number): { ok: true } | { ok: false; error: string } {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return { ok: false, error: '预算必须是非负数（0 = 不限额）' }
  }
  prefRepository.set(BUDGET_KEY, String(value))
  return { ok: true }
}

/** E-21：仅本地处理开关；开启后所有远程文本/视觉请求被拦下 */
export function getAiLocalOnly(): boolean {
  try {
    return prefRepository.get(LOCAL_ONLY_KEY) === '1'
  } catch {
    return false
  }
}

export function setAiLocalOnly(enabled: boolean): { ok: true } {
  prefRepository.set(LOCAL_ONLY_KEY, enabled ? '1' : '0')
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
  const empty = (): AiUsageBreakdown => ({
    calls: 0,
    failures: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCost: 0
  })
  const byTask: Record<AiTask, AiUsageBreakdown> = { text: empty(), vision: empty() }
  const modelMap = new Map<string, AiUsageBreakdown>()

  const add = (b: AiUsageBreakdown, e: AiUsageEntry): void => {
    b.calls += 1
    b.promptTokens += e.prompt
    b.completionTokens += e.completion
    if (!e.ok) b.failures += 1
    b.estimatedCost +=
      (e.prompt / 1_000_000) * pricing.inputPerMillion +
      (e.completion / 1_000_000) * pricing.outputPerMillion
  }

  for (const e of entries) {
    promptTokens += e.prompt
    completionTokens += e.completion
    latency += e.durationMs
    if (!e.ok) failures += 1
    add(byTask[e.task], e)
    const m = modelMap.get(e.model) ?? empty()
    add(m, e)
    modelMap.set(e.model, m)
  }
  const estimatedCost =
    (promptTokens / 1_000_000) * pricing.inputPerMillion +
    (completionTokens / 1_000_000) * pricing.outputPerMillion
  const roundedCost = Math.round(estimatedCost * 1_000_000) / 1_000_000
  const budgetCny = getAiBudget()
  const round = (b: AiUsageBreakdown): AiUsageBreakdown => ({
    ...b,
    estimatedCost: Math.round(b.estimatedCost * 1_000_000) / 1_000_000
  })
  return {
    calls: entries.length,
    failures,
    promptTokens,
    completionTokens,
    avgLatencyMs: entries.length ? Math.round(latency / entries.length) : 0,
    pricing,
    estimatedCost: roundedCost,
    budgetCny,
    budgetExceeded: budgetCny > 0 && roundedCost >= budgetCny,
    byTask: { text: round(byTask.text), vision: round(byTask.vision) },
    byModel: [...modelMap.entries()]
      .map(([model, b]) => ({ model, ...round(b) }))
      .sort((a, b) => b.calls - a.calls)
      .slice(0, 5),
    recent: entries.slice(-Math.max(1, recentLimit)).reverse()
  }
}
