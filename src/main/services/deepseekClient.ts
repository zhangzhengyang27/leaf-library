/**
 * DeepSeek / OpenAI 兼容 chat.completions 传输层：超时、错误面、usage 提取与用量记账。
 * 文本链与视觉链唯一的差别是端点、模型名和 content 形状，公共部分集中在这里。
 */
import {
  getAiLocalOnly,
  getAiUsageSummary,
  recordAiUsage
} from './AiUsageService'
import { getAiProviderDescriptor, type AiTextProviderId } from './AiProviderRegistry'
import {
  ENDPOINT,
  getTextProviderConfig,
  localChatEndpoint,
  readStoredKey
} from './deepseekConfig'

export const MODEL = 'deepseek-chat'
export const REQUEST_TIMEOUT_MS = 30_000

export interface ChatUsage {
  prompt: number
  completion: number
}

export type ChatResult =
  | { ok: true; text: string; usage: ChatUsage | null }
  | { ok: false; error: string }

/**
 * OpenAI 兼容 chat.completions 的公共请求路径：文本链与视觉链唯一的差别是
 * 端点、模型名和 content 形状（视觉的 content 是 text/image_url 数组），
 * 超时、错误面、usage 提取完全同口径（M3）。label 只用于错误文案定源。
 */
export async function postChat(
  endpoint: string,
  model: string,
  messages: Array<{ role: string; content: unknown }>,
  label: string,
  options: { local?: boolean; providerId?: AiTextProviderId } = {}
): Promise<ChatResult> {
  const started = Date.now()
  const finish = (r: ChatResult): ChatResult => {
    const usage = r.ok ? r.usage : null
    recordAiUsage({
      at: Date.now(),
      task: label === '视觉端点' ? 'vision' : 'text',
      model,
      prompt: usage?.prompt ?? 0,
      completion: usage?.completion ?? 0,
      durationMs: Date.now() - started,
      ok: r.ok,
      error: r.ok ? undefined : r.error
    })
    return r
  }
  const providerId = options.providerId ?? 'deepseek'
  const key = readStoredKey(providerId)
  const local = options.local === true
  if (!key && !local) {
    return { ok: false, error: `未配置 ${getAiProviderDescriptor(providerId).label} API Key` }
  }
  if (!local && getAiLocalOnly()) {
    return {
      ok: false,
      error: '已开启“仅本地处理”，远程 AI 请求被停用；可在设置页关闭该开关'
    }
  }
  if (!local) {
    const budgetState = getAiUsageSummary(1)
    if (budgetState.budgetExceeded) {
      return {
        ok: false,
        error: `AI 预算 ¥${budgetState.budgetCny} 已用完（估算 ¥${budgetState.estimatedCost.toFixed(4)}），可在设置页调高或清零用量`
      }
    }
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        ...(key && !local ? { authorization: `Bearer ${key}` } : {})
      },
      body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: 600 })
    })
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 160)
      return finish({
        ok: false,
        error: `${label}返回 ${res.status}${detail ? `：${detail}` : ''}`
      })
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const text = data.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) {
      return finish({ ok: false, error: '响应里没有内容' })
    }
    // usage 是计费口径的唯一来源（DeepSeek 在响应里回 token 数），
    // 批量任务的「这次花了多少」全靠它，缺了也不能让整次调用算失败
    const usage: ChatUsage | null =
      typeof data.usage?.prompt_tokens === 'number'
        ? { prompt: data.usage.prompt_tokens, completion: data.usage.completion_tokens ?? 0 }
        : null
    return finish({ ok: true, text, usage })
  } catch (err) {
    const e = err as Error
    return finish({ ok: false, error: e.name === 'AbortError' ? '请求超时（30s）' : e.message })
  } finally {
    clearTimeout(timer)
  }
}

export async function chat(messages: Array<{ role: string; content: string }>): Promise<ChatResult> {
  const cfg = getTextProviderConfig()
  const d = getAiProviderDescriptor(cfg.provider)
  let first: ChatResult
  try {
    const endpoint = localChatEndpoint(cfg.endpoint)
    first = await postChat(endpoint, cfg.model, messages, cfg.label, {
      local: d.kind === 'local',
      providerId: cfg.provider
    })
  } catch (err) {
    first = { ok: false, error: (err as Error).message }
  }
  if (first.ok) return first
  // E-03/E-02：非 DeepSeek provider 失败可选择性回退 DeepSeek；默认关，且受“仅本地”拦截
  if (
    cfg.provider !== 'deepseek' &&
    cfg.fallback &&
    readStoredKey('deepseek') !== null &&
    !getAiLocalOnly()
  ) {
    const remote = await postChat(ENDPOINT, MODEL, messages, 'DeepSeek', { providerId: 'deepseek' })
    if (remote.ok) return remote
  }
  return first
}

/** 连通性自检（设置页「测试连接」） */
export async function testConnection(): Promise<ChatResult> {
  return chat([{ role: 'user', content: '只回复两个字：正常' }])
}