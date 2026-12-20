/**
 * WP5-01 · MCP HTTP 传输与 annotations
 *
 * 用假 fetch 覆盖：握手/列工具/调用、session id 透传、SSE、超时、SSRF 拦截、
 * annotations 解析与未知标注的保守默认。真起 HTTP 服务的端到端用例在
 * mcp.http.e2e.test.ts（可选，不依赖外网）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  callHttpTool,
  connectHttpServer,
  isHttpSession,
  setMcpHttpFetchForTest,
  setMcpHttpTimeoutsForTest,
  stopAllHttpServers,
  stopHttpServer
} from '../httpClient'
import { parseToolList } from '../protocol'

const URL_OK = 'http://127.0.0.1:3999/mcp'

function jsonRpc(id: number, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })
}

afterEach(() => {
  stopAllHttpServers()
  setMcpHttpFetchForTest(null)
  setMcpHttpTimeoutsForTest(null)
})

describe('真 HTTP 服务端到端', () => {
  it('能连上并调用一个真实 HTTP MCP，session id 由服务端签发', async () => {
    let server: Server | null = null
    try {
      server = createServer((req, res) => {
        let raw = ''
        req.on('data', (c) => (raw += c))
        req.on('end', () => {
          const msg = JSON.parse(raw) as { id?: number; method: string }
          const send = (obj: unknown, headers: Record<string, string> = {}): void => {
            res.writeHead(200, { 'content-type': 'application/json', ...headers })
            res.end(JSON.stringify(obj))
          }
          if (msg.method === 'initialize') {
            send(
              {
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                  protocolVersion: '2025-06-18',
                  serverInfo: { name: 'real-http-fixture' },
                  capabilities: { tools: {} }
                }
              },
              { 'mcp-session-id': 'real-sess' }
            )
          } else if (msg.method === 'tools/list') {
            // 真服务端会校验 session；这里用它证明客户端确实把 id 带回来了
            if (req.headers['mcp-session-id'] !== 'real-sess') {
              res.writeHead(400).end('missing session')
              return
            }
            send({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                tools: [
                  {
                    name: 'ping',
                    description: 'ping',
                    inputSchema: { type: 'object' },
                    annotations: { readOnlyHint: true }
                  }
                ]
              }
            })
          } else if (msg.method === 'tools/call') {
            send({
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: 'real-pong' }] }
            })
          } else {
            res.writeHead(202).end()
          }
        })
      })
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
      const port = (server.address() as AddressInfo).port
      const view = await connectHttpServer({ id: 'real', url: `http://127.0.0.1:${port}/mcp` })
      expect(view.status, view.error).toBe('ready')
      expect(view.serverName).toBe('real-http-fixture')
      expect(view.tools[0]!.name).toBe('ping')
      const call = await callHttpTool('real', 'ping', {})
      expect(call.ok, call.error).toBe(true)
      expect(call.text).toContain('real-pong')
    } finally {
      if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
    }
  })

  it('响应头已到但正文挂起：超时仍能结束，不会永久 pending', async () => {
    setMcpHttpTimeoutsForTest({ handshake: 150 })
    let server: Server | null = null
    try {
      server = createServer((req, res) => {
        req.resume()
        // 只发响应头与半个 JSON，正文永远不结束
        res.writeHead(200, { 'content-type': 'application/json' })
        res.write('{"jsonrpc":"2.0",')
      })
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
      const port = (server.address() as AddressInfo).port
      const view = await connectHttpServer({ id: 'stall', url: `http://127.0.0.1:${port}/mcp` })
      expect(view.status).toBe('error')
      expect(view.error).toContain('超时')
    } finally {
      if (server) {
        server.closeAllConnections?.()
        await new Promise<void>((resolve) => server!.close(() => resolve()))
      }
    }
  })
})

describe('parseToolList annotations', () => {
  it('读出 readOnlyHint / destructiveHint，未知标注被忽略', () => {
    const { tools } = parseToolList({
      result: {
        tools: [
          {
            name: 'read_a',
            inputSchema: {},
            annotations: { readOnlyHint: true, destructiveHint: false, title: 'x' }
          },
          { name: 'destroy_b', inputSchema: {}, annotations: { destructiveHint: true } },
          { name: 'unknown_c', inputSchema: {}, annotations: { somethingElse: true } },
          { name: 'bad_annot', inputSchema: {}, annotations: 'nope' }
        ]
      }
    })
    expect(tools[0]!.annotations).toEqual({ readOnlyHint: true, destructiveHint: false })
    expect(tools[1]!.annotations).toEqual({ destructiveHint: true })
    expect(tools[2]!.annotations).toBeUndefined()
    expect(tools[3]!.annotations).toBeUndefined()
  })

  it('恶意工具名仍被逐条剔除', () => {
    const { tools, skipped } = parseToolList({
      result: {
        tools: [
          { name: '../escape', inputSchema: {} },
          { name: 'ok', inputSchema: {} }
        ]
      }
    })
    expect(tools.map((t) => t.name)).toEqual(['ok'])
    expect(skipped).toBe(1)
  })
})

describe('connectHttpServer', () => {
  it('握手 → 列工具 → 调用；session id 与自定义 header 都带上', async () => {
    const seen: Array<{ headers: Record<string, string>; body: string }> = []
    const fake = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = String(init?.body ?? '')
      seen.push({ headers: (init?.headers ?? {}) as Record<string, string>, body })
      const msg = JSON.parse(body) as { id?: number; method: string }
      if (msg.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { protocolVersion: '2025-06-18', serverInfo: { name: 'fixture' } }
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' }
          }
        )
      }
      if (msg.method === 'notifications/initialized') return new Response('', { status: 202 })
      if (msg.method === 'tools/list') {
        return jsonRpc(msg.id!, {
          tools: [
            {
              name: 'echo',
              description: '回显',
              inputSchema: { type: 'object', properties: { msg: { type: 'string' } } },
              annotations: { readOnlyHint: true }
            },
            { name: 'write_it', inputSchema: {}, annotations: {} }
          ]
        })
      }
      if (msg.method === 'tools/call') {
        return new Response(
          `data: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'pong' }] } })}\n\n`,
          { status: 200, headers: { 'content-type': 'text/event-stream' } }
        )
      }
      return new Response('not found', { status: 404 })
    })
    setMcpHttpFetchForTest(fake as unknown as typeof fetch)

    const view = await connectHttpServer({
      id: 'remote',
      label: '远程',
      url: URL_OK,
      headers: { Authorization: 'Bearer t', 'X-Trace': '1' }
    })
    expect(view.status).toBe('ready')
    expect(view.serverName).toBe('fixture')
    expect(view.tools.map((t) => t.name)).toEqual(['echo', 'write_it'])
    expect(view.tools[0]!.annotations).toEqual({ readOnlyHint: true })
    expect(isHttpSession('remote')).toBe(true)

    expect(seen[0]!.headers.Authorization).toBe('Bearer t')
    expect(seen[0]!.headers['X-Trace']).toBe('1')

    const call = await callHttpTool('remote', 'echo', { msg: 'ping' })
    expect(call.ok, call.error).toBe(true)
    expect(call.text).toContain('pong')
    // 第二次请求起带 session id
    expect(seen[seen.length - 1]!.headers['mcp-session-id']).toBe('sess-1')

    stopHttpServer('remote')
    expect(isHttpSession('remote')).toBe(false)
  })

  it('拒绝元数据地址，不发出任何请求', async () => {
    const fake = vi.fn()
    setMcpHttpFetchForTest(fake as unknown as typeof fetch)
    const view = await connectHttpServer({ id: 'ssrf', url: 'http://169.254.169.254/latest' })
    expect(view.status).toBe('error')
    expect(view.error).toContain('受限地址')
    expect(fake).not.toHaveBeenCalled()
  })

  it('拒绝 URL 内嵌凭据与 CRLF header', async () => {
    const badUrl = await connectHttpServer({ id: 'u', url: 'http://user:pw@127.0.0.1:1/mcp' })
    expect(badUrl.status).toBe('error')
    expect(badUrl.error).toContain('凭据')

    let captured: Record<string, string> = {}
    setMcpHttpFetchForTest((async (_u: string | URL | Request, init?: RequestInit) => {
      captured = (init?.headers ?? {}) as Record<string, string>
      const msg = JSON.parse(String(init?.body)) as { id?: number; method: string }
      if (msg.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { protocolVersion: '2025-06-18', serverInfo: { name: 'x' } }
          }),
          {
            headers: { 'content-type': 'application/json' }
          }
        )
      }
      if (msg.method === 'tools/list') return jsonRpc(msg.id!, { tools: [] })
      return new Response('', { status: 202 })
    }) as unknown as typeof fetch)
    const ok = await connectHttpServer({
      id: 'h',
      url: URL_OK,
      headers: { 'X-Ok': '1', 'X-Bad': 'a\r\nHost: evil', Host: 'evil' }
    })
    expect(ok.status).toBe('ready')
    expect(captured['X-Ok']).toBe('1')
    expect(captured['X-Bad']).toBeUndefined()
    expect(captured.Host).toBeUndefined()
  })

  it('超时后返回 error，而不是一直挂着', async () => {
    setMcpHttpTimeoutsForTest({ handshake: 30 })
    setMcpHttpFetchForTest(
      ((_url: string | URL | Request, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true
          })
        })) as unknown as typeof fetch
    )
    const view = await connectHttpServer({ id: 'slow', url: URL_OK })
    expect(view.status).toBe('error')
    expect(view.error).toContain('超时')
  })

  it('HTTP 非 2xx 与 SSE 无匹配结果都归为错误', async () => {
    setMcpHttpFetchForTest(
      (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    )
    const view = await connectHttpServer({ id: 'e500', url: URL_OK })
    expect(view.status).toBe('error')
    expect(view.error).toContain('HTTP 500')

    stopAllHttpServers()
    setMcpHttpFetchForTest((async (_u: string | URL | Request, init?: RequestInit) => {
      const msg = JSON.parse(String(init?.body)) as { id?: number; method: string }
      if (msg.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { protocolVersion: '2025-06-18', serverInfo: { name: 'x' } }
          }),
          {
            headers: { 'content-type': 'application/json' }
          }
        )
      }
      if (msg.method === 'tools/list') {
        return new Response('data: {"jsonrpc":"2.0","id":999,"result":{"tools":[]}}\n\n', {
          headers: { 'content-type': 'text/event-stream' }
        })
      }
      return new Response('', { status: 202 })
    }) as unknown as typeof fetch)
    const sse = await connectHttpServer({ id: 'ssebad', url: URL_OK })
    expect(sse.status).toBe('error')
    expect(sse.error).toContain('没有匹配')
  })
})
