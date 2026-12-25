// @vitest-environment node
/** I-10：scoped token 创建、哈希存储、过期/撤销与鉴权身份。 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage } from 'node:http'

const testDir = join(tmpdir(), `leaf-clip-token-${process.pid}`)

vi.mock('electron', () => ({
  app: { getPath: () => join(tmpdir(), `leaf-clip-token-${process.pid}`), isReady: () => true },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString()
  }
}))

import { ClipServer } from '../ClipServer'

function req(token: string, host = '127.0.0.1:1234'): IncomingMessage {
  return {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-leaf-token': token, host }
  } as unknown as IncomingMessage
}

describe('I-10 ClipServer scoped token', () => {
  beforeAll(() => {
    mkdirSync(testDir, { recursive: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(() => {
    rmSync(testDir, { recursive: true, force: true })
  })

  function serverWithMaster(): ClipServer {
    const s = new ClipServer()
    // 模拟 start() 完成后的内存配置
    s['config'] = { port: 1234, token: 'master-token' }
    return s
  }

  it('创建后明文只返回一次，列表不含哈希；可按 scope 鉴权', () => {
    const s = serverWithMaster()
    const created = s.createScopedToken({
      name: 'Claude 只读',
      scopes: ['read'],
      expiresInDays: 30
    })
    expect(created.token).toHaveLength(48)
    expect(created.record.scopes).toEqual(['read'])
    const list = s.listScopedTokens()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'Claude 只读', expired: false })
    expect(JSON.stringify(list)).not.toContain(created.token)
    expect(JSON.stringify(list)).not.toContain('sha256')

    const principal = s['authenticate'](req(created.token))
    expect(principal).toMatchObject({ tokenId: created.record.id, scopes: ['read'] })
  })

  it('主 token 是 admin；错误 token 不通过', () => {
    const s = serverWithMaster()
    expect(s['authenticate'](req('master-token'))?.scopes).toEqual(['admin'])
    expect(s['authenticate'](req('wrong'))).toBeNull()
  })

  it('过期与撤销立即失效', () => {
    const s = serverWithMaster()
    const expired = s.createScopedToken({ name: '过期', scopes: ['read'], expiresInDays: 1 })
    const stored = s['scopedTokens'].find((t) => t.id === expired.record.id)!
    stored.expiresAt = Date.now() - 1
    expect(s['authenticate'](req(expired.token))).toBeNull()
    expect(s.listScopedTokens().find((t) => t.id === stored.id)?.expired).toBe(true)

    const revoked = s.createScopedToken({ name: '撤销', scopes: ['write'], expiresInDays: null })
    expect(s.revokeScopedToken(revoked.record.id)).toBe(true)
    expect(s.revokeScopedToken(revoked.record.id)).toBe(false)
    expect(s['authenticate'](req(revoked.token))).toBeNull()
  })

  it('scopes 强制包含 read，并过滤 admin 等越权 scope', () => {
    const s = serverWithMaster()
    const created = s.createScopedToken({
      name: '混合',
      scopes: ['write', 'import', 'organize', 'admin'],
      expiresInDays: null
    })
    expect(created.record.scopes.sort()).toEqual(['import', 'organize', 'read', 'write'])
  })
})
