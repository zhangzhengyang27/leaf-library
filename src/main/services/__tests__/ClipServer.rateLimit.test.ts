// @vitest-environment node
/**
 * I-11：剪藏/MCP 本地服务鉴权失败限流。
 *
 * 只验证计数与封禁窗口，不启动 HTTP 服务（服务层另有 e2e 覆盖）；
 * 60s 内 20 次失败后，后续请求即使 token 正确也先吃 429。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/leaf-clip-test', isReady: () => true },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString()
  }
}))

import { ClipServer } from '../ClipServer'

interface FakeRes {
  status: number
  body: string
  headers: Record<string, string>
  writeHead: (status: number, headers?: Record<string, string>) => void
  end: (body?: string) => void
}

function fakeRes(): FakeRes {
  const res: FakeRes = {
    status: 0,
    body: '',
    headers: {},
    writeHead(status, headers) {
      res.status = status
      res.headers = headers ?? {}
    },
    end(body) {
      res.body = body ?? ''
    }
  }
  return res
}

const fakeReq = {
  socket: { remoteAddress: '127.0.0.1' },
  headers: {}
} as unknown as Parameters<ClipServer['denyAuth']>[0]

describe('I-11 ClipServer auth rate limit', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('20 次失败后封禁，封禁期返回 429 + Retry-After', () => {
    const server = new ClipServer()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (let i = 0; i < 20; i++) {
      const res = fakeRes()
      server['denyAuth'](fakeReq, res as never)
      expect(res.status).toBe(401)
    }
    expect(warn).toHaveBeenCalledTimes(21) // 20 次失败 + 1 次封禁审计

    const blocked = fakeRes()
    expect(server['isAuthBlocked'](fakeReq, blocked as never)).toBe(true)
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers['Retry-After'])).toBeGreaterThan(0)
    expect(blocked.body).toContain('TOO_MANY_AUTH_FAILURES')
    // I-11：审计里保留 20 次 unauthorized + 1 次 blocked
    const audit = server.getAudit()
    expect(audit.events).toHaveLength(21)
    expect(audit.events.filter((e) => e.kind === 'blocked')).toHaveLength(1)
  })
})
