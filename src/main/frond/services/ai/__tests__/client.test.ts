import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

const state = vi.hoisted(() => ({
  provider: 'ollama',
  kind: 'local' as 'local' | 'cloud',
  localOnly: false,
  budgetExceeded: false,
  key: null as string | null,
  recorded: [] as unknown[]
}))

vi.mock('@main/services/deepseekConfig', () => ({
  getTextProviderConfig: () => ({
    provider: state.provider,
    label: state.kind === 'local' ? 'Ollama（本地）' : 'DeepSeek',
    kind: state.kind,
    endpoint: 'http://127.0.0.1:1/v1/chat/completions',
    model: 'fake-model',
    requiresKey: state.kind === 'cloud',
    keyConfigured: !!state.key,
    keyHint: '',
    pricing: { input: 0, output: 0 },
    fallback: false,
    localEndpoint: '',
    localModel: ''
  }),
  localChatEndpoint: (ep: string) => ep,
  readStoredKey: () => state.key
}))

vi.mock('@main/services/AiProviderRegistry', () => ({
  getAiProviderDescriptor: () => ({
    id: state.provider,
    label: state.kind === 'local' ? 'Ollama（本地）' : 'DeepSeek',
    kind: state.kind
  })
}))

vi.mock('@main/services/AiUsageService', () => ({
  getAiLocalOnly: () => state.localOnly,
  getAiUsageSummary: () => ({
    estimatedCost: 0.123,
    budgetExceeded: state.budgetExceeded
  }),
  recordAiUsage: (entry: unknown) => {
    state.recorded.push(entry)
  }
}))

import {
  extractSseDataEvents,
  parseOpenAiStreamPayload,
  prepareAiCall,
  streamAiCompletion
} from '../client'

// 在任何 spyOn 之前捕获原生 fetch，避免 mock 实现内部递归调用自己
const nativeFetch = globalThis.fetch.bind(globalThis)

/** 把被测模块指向 127.0.0.1:1 的请求重定向到本地测试服务器 */
function redirectFetchTo(target: string): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return nativeFetch(url.startsWith('http://127.0.0.1:1/') ? target : input, init)
  })
}

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void

const servers: Array<{ close: () => Promise<void> }> = []

async function startServer(handler: Handler): Promise<string> {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => {
      body += String(c)
    })
    req.on('end', () => handler(req, res, body))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push({
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  })
  const { port } = server.address() as AddressInfo
  return `http://127.0.0.1:${port}/v1/chat/completions`
}

afterEach(async () => {
  while (servers.length) await servers.pop()!.close()
  state.provider = 'ollama'
  state.kind = 'local'
  state.localOnly = false
  state.budgetExceeded = false
  state.key = null
  state.recorded = []
  vi.restoreAllMocks()
})

describe('OpenAI-compatible SSE parsing', () => {
  it('extracts complete SSE events and keeps trailing partial buffer', () => {
    const chunk = 'data: {"a":1}\n\ndata: {"b":2}\r\n\r\ndata: {"c":'
    const { events, rest } = extractSseDataEvents(chunk)
    expect(events).toEqual(['{"a":1}', '{"b":2}'])
    expect(rest).toBe('data: {"c":')
  })

  it('parses text, tool call and usage deltas', () => {
    expect(parseOpenAiStreamPayload('[DONE]')).toEqual({ done: true })
    expect(parseOpenAiStreamPayload('not-json')).toEqual({})
    expect(
      parseOpenAiStreamPayload(JSON.stringify({ choices: [{ delta: { content: 'hi' } }] }))
    ).toEqual({ delta: 'hi' })
    expect(
      parseOpenAiStreamPayload(
        JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'call_1', function: { name: 'list_notes', arguments: '{"q' } }
                ]
              }
            }
          ]
        })
      )
    ).toEqual({
      toolCalls: [{ index: 0, id: 'call_1', name: 'list_notes', arguments: '{"q' }]
    })
    expect(
      parseOpenAiStreamPayload(
        JSON.stringify({ usage: { prompt_tokens: 5, completion_tokens: 2 } })
      )
    ).toEqual({
      usage: { prompt: 5, completion: 2 }
    })
  })
})

describe('prepareAiCall', () => {
  it('rejects cloud providers without a key', () => {
    state.kind = 'cloud'
    state.provider = 'deepseek'
    state.key = null
    const res = prepareAiCall()
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('API Key')
  })

  it('rejects cloud calls when local-only mode is enabled', () => {
    state.kind = 'cloud'
    state.key = 'sk-test'
    state.localOnly = true
    const res = prepareAiCall()
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('仅本地处理')
  })

  it('rejects cloud calls after budget is exceeded', () => {
    state.kind = 'cloud'
    state.key = 'sk-test'
    state.budgetExceeded = true
    const res = prepareAiCall()
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('预算')
  })

  it('allows local providers without key or budget checks', () => {
    const res = prepareAiCall()
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.call.local).toBe(true)
  })
})

describe('streamAiCompletion', () => {
  it('streams SSE text, aggregates tool calls and records usage', async () => {
    let receivedBody: Record<string, unknown> = {}
    const url = await startServer((_req, res, body) => {
      receivedBody = JSON.parse(body) as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你' } }] })}\n\n`)
      res.write(
        `data: ${JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'call_1', function: { name: 'get_', arguments: '{"a"' } }
                ]
              }
            }
          ]
        })}\n\n`
      )
      res.write(
        `data: ${JSON.stringify({
          choices: [
            { delta: { tool_calls: [{ index: 0, function: { name: 'time', arguments: ':1}' } }] } }
          ]
        })}\n\n`
      )
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: '好' } }],
          usage: { prompt_tokens: 12, completion_tokens: 3 }
        })}\n\n`
      )
      res.end('data: [DONE]\n\n')
    })
    redirectFetchTo(url)

    const deltas: string[] = []
    const result = await streamAiCompletion({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hello' }
      ],
      tools: [
        { name: 'get_time', description: 'time', parameters: { type: 'object', properties: {} } }
      ],
      onDelta: (d) => deltas.push(d)
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.text).toBe('你好')
      expect(result.toolCalls).toEqual([{ id: 'call_1', name: 'get_time', arguments: '{"a":1}' }])
      expect(result.usage).toEqual({ prompt: 12, completion: 3 })
    }
    expect(deltas).toEqual(['你', '好'])
    expect(receivedBody.stream).toBe(true)
    expect(receivedBody.model).toBe('fake-model')
    expect(Array.isArray(receivedBody.tools)).toBe(true)
    expect(state.recorded.length).toBe(1)
  })

  it('supports non-streaming JSON responses', async () => {
    const url = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '非流式回复' } }],
          usage: { prompt_tokens: 3, completion_tokens: 4 }
        })
      )
    })
    redirectFetchTo(url)
    const result = await streamAiCompletion({ messages: [{ role: 'user', content: 'hi' }] })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.text).toBe('非流式回复')
      expect(result.toolCalls).toEqual([])
    }
  })

  it('returns an error with status detail when upstream rejects', async () => {
    const url = await startServer((_req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end('{"error":"invalid key"}')
    })
    redirectFetchTo(url)
    const result = await streamAiCompletion({ messages: [{ role: 'user', content: 'hi' }] })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('401')
      expect(result.error).toContain('invalid key')
    }
    expect(state.recorded.length).toBe(1)
  })

  it('aborts mid-stream when the caller stops generation', async () => {
    const url = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '部分' } }] })}\n\n`)
      // 故意不结束，等待客户端中止
    })
    redirectFetchTo(url)
    const ctrl = new AbortController()
    const result = await streamAiCompletion({
      messages: [{ role: 'user', content: 'hi' }],
      signal: ctrl.signal,
      onDelta: () => ctrl.abort()
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.aborted).toBe(true)
      expect(result.text).toBe('部分')
    }
  })
})
