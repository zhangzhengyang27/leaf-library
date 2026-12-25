/**
 * Frond · MCP HTTP / Streamable HTTP 客户端（WP5-01）
 *
 * 只做三件事：initialize、tools/list、tools/call。
 * 传输按 MCP Streamable HTTP 的最小面实现：POST JSON-RPC；响应可能是
 * `application/json`，也可能是 `text/event-stream`（逐条 `data:`）。
 *
 * 安全：
 * - URL 走 AI 端点同款 SSRF 守卫（协议、内嵌凭据、元数据/保留段）
 * - headers 只允许字符串键值，拒绝 CRLF，禁止覆盖 Host/Content-Length
 * - 超时与响应体上限独立于 stdio 路径
 */
import type { McpCallResult, McpServerView, McpStatus } from '../../../../shared/frond/wire/mcp'
import type { McpTool } from '../../../../shared/frond/wire/mcp'
import { assertAiEndpointAllowed } from '../../utils/aiEndpointGuard'
import {
  initializeRequest,
  initializedNotification,
  parseInitializeResult,
  parseToolCallResult,
  parseToolList,
  toolCallRequest,
  toolsListRequest,
  type McpTool as ProtocolTool
} from './protocol'

let handshakeTimeoutMs = 12_000
let listTimeoutMs = 12_000
let callTimeoutMs = 60_000
const MAX_BODY_BYTES = 4 * 1024 * 1024

/** 测试缝：缩短超时，避免一条超时用例让整套测试等 12 秒 */
export function setMcpHttpTimeoutsForTest(
  t: { handshake?: number; list?: number; call?: number } | null
): void {
  handshakeTimeoutMs = t?.handshake ?? 12_000
  listTimeoutMs = t?.list ?? 12_000
  callTimeoutMs = t?.call ?? 60_000
}

export interface McpHttpConfig {
  id: string
  label?: string
  url: string
  headers?: Record<string, string>
}

interface HttpSession {
  id: string
  label: string
  url: string
  headers: Record<string, string>
  mcpSessionId: string | null
  nextId: number
  tools: McpTool[]
  skipped: number
  serverName: string
  protocolVersion: string
  state: McpStatus
  error?: string | undefined
  lastError?: string | undefined
  errors: string[]
}

const sessions = new Map<string, HttpSession>()

type FetchLike = typeof fetch
let fetchImpl: FetchLike = fetch

/** 测试缝：注入假 fetch，避免真起 HTTP 服务 */
export function setMcpHttpFetchForTest(fn: FetchLike | null): void {
  fetchImpl = fn ?? fetch
}

function kill(id: string): void {
  sessions.delete(id)
}

function view(id: string, s?: HttpSession): McpServerView {
  if (!s) return { id, label: id, status: 'stopped', tools: [], skipped: 0 }
  return {
    id,
    label: s.label || s.serverName || id,
    status: s.state,
    ...(s.serverName ? { serverName: s.serverName } : {}),
    ...(s.protocolVersion ? { protocolVersion: s.protocolVersion } : {}),
    tools: s.tools,
    skipped: s.skipped,
    ...(s.error ? { error: s.error } : {}),
    ...(s.errors.length ? { errors: s.errors.slice(0, 5) } : {})
  }
}

function safeHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= 16) break
    if (!/^[A-Za-z0-9-]{1,64}$/.test(k)) continue
    if (typeof v !== 'string' || /[\r\n]/.test(v) || v.length > 4000) continue
    if (/^(host|content-length|connection)$/i.test(k)) continue
    out[k] = v
  }
  return out
}

function bodyTooLarge(resp: Response): boolean {
  const len = Number(resp.headers.get('content-length') ?? '0')
  return Number.isFinite(len) && len > MAX_BODY_BYTES
}

async function readBody(resp: Response, id: number): Promise<unknown> {
  if (bodyTooLarge(resp)) throw new Error('响应体超过 4MB 上限')
  const type = resp.headers.get('content-type') ?? ''
  if (type.includes('text/event-stream')) {
    const text = await resp.text()
    for (const block of text.split(/\n\n/)) {
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        try {
          const parsed = JSON.parse(payload) as { id?: unknown }
          if (parsed.id === id) return parsed
        } catch {
          /* 非 JSON 事件忽略 */
        }
      }
    }
    throw new Error('SSE 响应里没有匹配的 JSON-RPC 结果')
  }
  const text = await resp.text()
  if (text.length > MAX_BODY_BYTES) throw new Error('响应体超过 4MB 上限')
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error('响应不是 JSON')
  }
}

async function post(s: HttpSession, payload: object, signal?: AbortSignal): Promise<Response> {
  const resp = await fetchImpl(s.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...s.headers,
      ...(s.mcpSessionId ? { 'mcp-session-id': s.mcpSessionId } : {})
    },
    body: JSON.stringify(payload),
    signal: signal ?? null,
    redirect: 'manual'
  })
  const sid = resp.headers.get('mcp-session-id')
  if (sid) s.mcpSessionId = sid
  return resp
}

/**
 * 超时必须覆盖到响应体读完：只在拿到响应头前计时的话，服务端 200 后挂住/慢流
 * 会让 request() 永久 pending。abort 触发后统一转成超时错误。
 */
async function withTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('超时')), timeoutMs)
  try {
    return await run(controller.signal)
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`请求超时（${Math.round(timeoutMs / 1000)}s）`)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function request(s: HttpSession, payload: object, timeoutMs: number): Promise<unknown> {
  const id = (payload as { id?: number }).id
  if (typeof id !== 'number') throw new Error('请求缺少 id')
  return withTimeout(timeoutMs, async (signal) => {
    const resp = await post(s, payload, signal)
    if (!resp.ok) {
      const text = await resp.text().catch(() => '')
      throw new Error(`HTTP ${resp.status}${text ? `：${text.slice(0, 200)}` : ''}`)
    }
    return readBody(resp, id)
  })
}

export async function connectHttpServer(input: McpHttpConfig): Promise<McpServerView> {
  const id = input.id
  let url: URL
  try {
    url = new URL(input.url)
  } catch {
    return {
      id,
      label: input.label ?? id,
      status: 'error',
      tools: [],
      skipped: 0,
      error: 'URL 非法'
    }
  }
  const guard = await assertAiEndpointAllowed(input.url)
  if (!guard.ok) {
    return {
      id,
      label: input.label ?? id,
      status: 'error',
      tools: [],
      skipped: 0,
      error: guard.reason
    }
  }
  kill(id)
  const s: HttpSession = {
    id,
    label: input.label ?? id,
    url: url.toString(),
    headers: safeHeaders(input.headers),
    mcpSessionId: null,
    nextId: 1,
    tools: [],
    skipped: 0,
    serverName: '',
    protocolVersion: '',
    state: 'connecting',
    errors: []
  }
  sessions.set(id, s)
  try {
    const init = await request(s, initializeRequest(s.nextId++), handshakeTimeoutMs)
    const info = parseInitializeResult(init)
    if (!info) throw new Error('initialize 响应形态不认识')
    s.serverName = info.serverName
    s.protocolVersion = info.protocolVersion
    await withTimeout(handshakeTimeoutMs, async (signal) => {
      const resp = await post(s, initializedNotification(), signal)
      // 通知的 202 响应没有正文，主动 cancel 释放连接
      try {
        await resp.body?.cancel()
      } catch {
        /* ignore */
      }
    }).catch(() => null)

    const listed = await request(s, toolsListRequest(s.nextId++), listTimeoutMs)
    const parsed = parseToolList(listed)
    if (!Array.isArray((listed as { result?: { tools?: unknown } })?.result?.tools)) {
      throw new Error('tools/list 响应形态不认识')
    }
    s.tools = parsed.tools
    s.skipped = parsed.skipped
    s.state = 'ready'
    s.error = undefined
    return view(id, s)
  } catch (error) {
    s.state = 'error'
    s.error = (error as Error).message
    s.errors.unshift(s.error)
    s.errors = s.errors.slice(0, 5)
    // 保留失败会话：设置页刷新后仍能看到「连接失败 + 错误日志」，重连会覆盖它
    return view(id, s)
  }
}

export function httpServerViews(
  configured: Array<{ id: string; label: string }> = []
): McpServerView[] {
  const byId = new Map(configured.map((c) => [c.id, c.label]))
  const ids = new Set([...sessions.keys(), ...byId.keys()])
  return [...ids].map((id) => view(id, sessions.get(id)))
}

export function stopHttpServer(id: string): void {
  kill(id)
}

export function stopAllHttpServers(): void {
  for (const id of [...sessions.keys()]) kill(id)
}

export async function callHttpTool(
  id: string,
  tool: string,
  args: Record<string, unknown>
): Promise<McpCallResult> {
  const s = sessions.get(id)
  if (!s || s.state !== 'ready') {
    return { ok: false, text: '', ignoredContent: 0, error: '服务器未连接' }
  }
  try {
    const raw = await request(s, toolCallRequest(s.nextId++, tool, args), callTimeoutMs)
    return parseToolCallResult(raw)
  } catch (error) {
    s.lastError = (error as Error).message
    s.errors.unshift(s.lastError)
    s.errors = s.errors.slice(0, 5)
    return { ok: false, text: '', ignoredContent: 0, error: s.lastError }
  }
}

export function mcpHttpToolList(id: string): McpTool[] {
  return sessions.get(id)?.tools.slice() ?? []
}

export function isHttpSession(id: string): boolean {
  return sessions.has(id)
}

export type { ProtocolTool }
