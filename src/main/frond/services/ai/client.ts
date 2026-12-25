/**
 * AI 聊天/Agent 的统一传输层：复用 Leaf 现有文本 Provider 配置与用量记账。
 *
 * - 端点/模型/Key 来自 deepseekConfig（DeepSeek / OpenAI / Ollama / LM Studio）
 * - 流式走 OpenAI 兼容 SSE（`stream: true`），自动汇总 delta 与 tool_calls
 * - 服务端不支持 SSE 返回普通 JSON 时自动按非流式解析
 */
import {
  getAiProviderDescriptor,
  type AiTextProviderId
} from '../../../services/AiProviderRegistry'
import { getAiLocalOnly, getAiUsageSummary, recordAiUsage } from '../../../services/AiUsageService'
import {
  getTextProviderConfig,
  localChatEndpoint,
  readStoredKey
} from '../../../services/deepseekConfig'
import type { AiChatMessageInput, AiChatToolCall } from '../../../../shared/frond/aiChat'

const STREAM_IDLE_TIMEOUT_MS = 60_000
const STREAM_MAX_TOTAL_MS = 10 * 60 * 1000
const MAX_OUTPUT_TOKENS = 4096

export interface PreparedAiCall {
  providerId: AiTextProviderId
  label: string
  endpoint: string
  model: string
  key: string | null
  local: boolean
}

export type PrepareAiResult = { ok: true; call: PreparedAiCall } | { ok: false; error: string }

export function prepareAiCall(): PrepareAiResult {
  const cfg = getTextProviderConfig()
  const descriptor = getAiProviderDescriptor(cfg.provider)
  const local = descriptor.kind === 'local'
  const key = readStoredKey(cfg.provider)
  if (!local && !key) {
    return {
      ok: false,
      error: `未配置 ${descriptor.label} API Key，请先到 设置 › AI 中配置文本模型`
    }
  }
  if (!local && getAiLocalOnly()) {
    return {
      ok: false,
      error: '已开启“仅本地处理”，远程 AI 请求被停用；可在设置页关闭该开关'
    }
  }
  if (!local) {
    const budget = getAiUsageSummary(1)
    if (budget.budgetExceeded) {
      return {
        ok: false,
        error: `AI 预算已用完（预估 ¥${budget.estimatedCost.toFixed(4)}），可在设置页调高预算或清零用量`
      }
    }
  }
  return {
    ok: true,
    call: {
      providerId: cfg.provider,
      label: cfg.label,
      endpoint: localChatEndpoint(cfg.endpoint),
      model: cfg.model,
      key,
      local
    }
  }
}

export interface AiToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface StreamToolCallDelta {
  index: number
  id?: string
  name?: string
  arguments?: string
}

export interface ParsedStreamEvent {
  delta?: string
  toolCalls?: StreamToolCallDelta[]
  usage?: { prompt: number; completion: number }
  done?: boolean
}

/** 解析单条 SSE data 负载（纯函数，便于单测） */
export function parseOpenAiStreamPayload(data: string): ParsedStreamEvent {
  const raw = data.trim()
  if (!raw) return {}
  if (raw === '[DONE]') return { done: true }
  try {
    const json = JSON.parse(raw) as {
      choices?: Array<{
        delta?: {
          content?: string | null
          tool_calls?: Array<{
            index?: number
            id?: string
            function?: { name?: string; arguments?: string }
          }>
        }
      }>
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const out: ParsedStreamEvent = {}
    const delta = json.choices?.[0]?.delta
    if (typeof delta?.content === 'string' && delta.content.length > 0) out.delta = delta.content
    if (Array.isArray(delta?.tool_calls) && delta.tool_calls.length > 0) {
      out.toolCalls = delta.tool_calls.map((tc, fallbackIndex) => ({
        index: typeof tc.index === 'number' ? tc.index : fallbackIndex,
        ...(tc.id ? { id: tc.id } : {}),
        ...(tc.function?.name ? { name: tc.function.name } : {}),
        ...(typeof tc.function?.arguments === 'string' ? { arguments: tc.function.arguments } : {})
      }))
    }
    if (typeof json.usage?.prompt_tokens === 'number') {
      out.usage = {
        prompt: json.usage.prompt_tokens,
        completion: json.usage.completion_tokens ?? 0
      }
    }
    return out
  } catch {
    return {}
  }
}

/** 从 SSE 缓冲中切出完整事件（以空行分隔），返回事件负载与剩余半截缓冲 */
export function extractSseDataEvents(buffer: string): { events: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n')
  const parts = normalized.split('\n\n')
  const rest = parts.pop() ?? ''
  const events: string[] = []
  for (const part of parts) {
    const dataLines = part
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
    if (dataLines.length > 0) events.push(dataLines.join('\n'))
  }
  return { events, rest }
}

export interface StreamCompletionOptions {
  messages: AiChatMessageInput[]
  tools?: AiToolDefinition[]
  signal?: AbortSignal
  onDelta?: (delta: string) => void
}

export type StreamCompletionResult =
  | {
      ok: true
      text: string
      toolCalls: AiChatToolCall[]
      usage: { prompt: number; completion: number } | null
      aborted?: boolean
    }
  | { ok: false; error: string; aborted?: boolean; text?: string }

function toWireMessage(m: AiChatMessageInput): Record<string, unknown> {
  if (m.role === 'tool') {
    return {
      role: 'tool',
      content: m.content,
      tool_call_id: m.toolCallId ?? ''
    }
  }
  if (m.role === 'assistant' && m.toolCalls?.length) {
    return {
      role: 'assistant',
      content: m.content || null,
      tool_calls: m.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: tc.arguments }
      }))
    }
  }
  return { role: m.role, content: m.content }
}

function finishUsage(
  call: PreparedAiCall,
  started: number,
  text: string,
  messages: AiChatMessageInput[],
  usage: { prompt: number; completion: number } | null,
  ok: boolean,
  error?: string
): void {
  try {
    const estimatedPrompt =
      usage?.prompt ?? Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4)
    const estimatedCompletion = usage?.completion ?? Math.ceil(text.length / 4)
    recordAiUsage({
      at: Date.now(),
      task: 'text',
      model: call.model,
      prompt: estimatedPrompt,
      completion: estimatedCompletion,
      durationMs: Date.now() - started,
      ok,
      error
    })
  } catch {
    /* 用量记账失败不影响对话 */
  }
}

export async function streamAiCompletion(
  opts: StreamCompletionOptions
): Promise<StreamCompletionResult> {
  const prepared = prepareAiCall()
  if (!prepared.ok) return { ok: false, error: prepared.error }
  const call = prepared.call
  const started = Date.now()

  const ctrl = new AbortController()
  let aborted = false
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  const touchIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(
      () => ctrl.abort(new Error('stream-idle-timeout')),
      STREAM_IDLE_TIMEOUT_MS
    )
  }
  const totalTimer = setTimeout(
    () => ctrl.abort(new Error('stream-total-timeout')),
    STREAM_MAX_TOTAL_MS
  )
  const onExternalAbort = (): void => {
    aborted = true
    ctrl.abort(new Error('user-stop'))
  }
  if (opts.signal?.aborted) {
    clearTimeout(totalTimer)
    return { ok: false, error: '已停止生成', aborted: true }
  }
  opts.signal?.addEventListener('abort', onExternalAbort, { once: true })
  touchIdle()
  const cleanup = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    clearTimeout(totalTimer)
    opts.signal?.removeEventListener('abort', onExternalAbort)
  }

  let fullText = ''
  let usage: { prompt: number; completion: number } | null = null
  const toolAcc = new Map<number, { id: string; name: string; arguments: string }>()
  const collectTool = (tc: StreamToolCallDelta): void => {
    const cur = toolAcc.get(tc.index) ?? { id: '', name: '', arguments: '' }
    if (tc.id) cur.id = tc.id
    if (tc.name) cur.name += tc.name
    if (tc.arguments) cur.arguments += tc.arguments
    toolAcc.set(tc.index, cur)
  }
  const applyEvent = (ev: ParsedStreamEvent): void => {
    if (ev.delta) {
      fullText += ev.delta
      opts.onDelta?.(ev.delta)
    }
    ev.toolCalls?.forEach(collectTool)
    if (ev.usage) usage = ev.usage
  }

  try {
    const body: Record<string, unknown> = {
      model: call.model,
      messages: opts.messages.map(toWireMessage),
      temperature: 0.4,
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: true,
      stream_options: { include_usage: true }
    }
    if (opts.tools?.length) {
      body.tools = opts.tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters }
      }))
      body.tool_choice = 'auto'
    }
    const res = await fetch(call.endpoint, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        ...(call.key && !call.local ? { authorization: `Bearer ${call.key}` } : {})
      },
      body: JSON.stringify(body)
    })
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 240)
      const error = `${call.label} 返回 ${res.status}${detail ? `：${detail}` : ''}`
      finishUsage(call, started, fullText, opts.messages, usage, false, error)
      return { ok: false, error, text: fullText || undefined }
    }
    const contentType = res.headers.get('content-type') ?? ''
    let rawJsonFallback = ''
    if (!contentType.includes('text/event-stream') && contentType.includes('application/json')) {
      rawJsonFallback = await res.text()
    } else {
      if (!res.body) {
        rawJsonFallback = await res.text()
      } else {
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let pending = ''
        let sawSse = false
        let rawAll = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          touchIdle()
          const chunk = decoder.decode(value, { stream: true })
          rawAll += chunk
          pending += chunk
          if (pending.includes('data:')) sawSse = true
          const { events, rest } = extractSseDataEvents(pending)
          pending = rest
          for (const payload of events) {
            if (payload.trim() === '[DONE]') continue
            applyEvent(parseOpenAiStreamPayload(payload))
          }
        }
        pending += decoder.decode()
        if (pending.trim()) {
          const lines = pending
            .split(/\r?\n/)
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trimStart())
          for (const payload of lines) {
            if (payload.trim() !== '[DONE]') applyEvent(parseOpenAiStreamPayload(payload))
          }
        }
        if (!sawSse) rawJsonFallback = rawAll
      }
    }
    if (rawJsonFallback.trim()) {
      try {
        const json = JSON.parse(rawJsonFallback) as {
          choices?: Array<{
            message?: {
              content?: string | null
              tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>
            }
          }>
          usage?: { prompt_tokens?: number; completion_tokens?: number }
        }
        const msg = json.choices?.[0]?.message
        if (typeof msg?.content === 'string' && msg.content) {
          fullText = msg.content
          opts.onDelta?.(msg.content)
        }
        msg?.tool_calls?.forEach((tc, i) => {
          toolAcc.set(i, {
            id: tc.id ?? '',
            name: tc.function?.name ?? '',
            arguments: tc.function?.arguments ?? ''
          })
        })
        if (typeof json.usage?.prompt_tokens === 'number') {
          usage = {
            prompt: json.usage.prompt_tokens,
            completion: json.usage.completion_tokens ?? 0
          }
        }
      } catch {
        if (!fullText) {
          const error = 'AI 响应不是有效的 JSON 或 SSE 流'
          finishUsage(call, started, fullText, opts.messages, usage, false, error)
          return { ok: false, error }
        }
      }
    }
    const toolCalls: AiChatToolCall[] = [...toolAcc.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, v]) => v.name)
      .map(([, v], i) => ({
        id: v.id || `call_${Date.now()}_${i}`,
        name: v.name,
        arguments: v.arguments || '{}'
      }))
    finishUsage(call, started, fullText, opts.messages, usage, true)
    return { ok: true, text: fullText, toolCalls, usage, ...(aborted ? { aborted: true } : {}) }
  } catch (err) {
    const e = err as Error
    if (aborted || opts.signal?.aborted) {
      return { ok: false, error: '已停止生成', aborted: true, text: fullText || undefined }
    }
    const msg = e.name === 'AbortError' ? '请求超时或响应中断' : e.message || 'AI 请求失败'
    finishUsage(call, started, fullText, opts.messages, usage, false, msg)
    return { ok: false, error: msg, text: fullText || undefined }
  } finally {
    cleanup()
  }
}
