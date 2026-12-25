// @vitest-environment node
/**
 * C-01 / C-03：剪藏扩展批量保存的重试与部分失败。
 * 扩展是 MV3 纯 JS，不能直接 import；用 vm 在 mock chrome 环境里跑 background.js，
 * 只测 saveBatch 这一条纯逻辑，不启动浏览器。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

function loadBackground(fetchMock: typeof fetch): {
  saveBatch: (
    items: Array<{ url: string; title?: string }>,
    cfg: { baseUrl: string; token: string },
    folder: string
  ) => Promise<{
    saved: number
    failed: Array<{ url: string; error: string }>
    canceled: boolean
    remaining: unknown[]
  }>
} {
  const noop = (): void => {}
  const chrome = {
    storage: { local: { get: vi.fn() } },
    runtime: {
      onInstalled: { addListener: noop },
      onMessage: { addListener: noop },
      sendMessage: vi.fn()
    },
    contextMenus: { removeAll: noop, create: noop, onClicked: { addListener: noop } },
    action: { setBadgeText: noop, setBadgeBackgroundColor: noop }
  }
  const context = vm.createContext({
    chrome,
    fetch: fetchMock,
    setTimeout,
    clearTimeout,
    console,
    URL,
    Promise
  })
  const code = readFileSync(join(process.cwd(), 'extension/chrome/background.js'), 'utf8')
  vm.runInContext(code, context)
  return context as never
}

function response(status: number, body: unknown): Response {
  return {
    status,
    json: async () => body
  } as Response
}

describe('C-01/C-03 extension saveBatch', () => {
  it('5xx 重试后成功，4xx 不重试，失败项只返回一次', async () => {
    let aCalls = 0
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('fromUrl')) {
        aCalls += 1
        if (aCalls === 1) return response(503, { ok: false, error: 'busy' })
        return response(200, { ok: true })
      }
      return response(200, { ok: true })
    }) as unknown as typeof fetch

    const { saveBatch } = loadBackground(fetchMock)
    const result = await saveBatch(
      [{ url: 'https://a.test/a.jpg' }, { url: 'https://a.test/b.jpg' }],
      { baseUrl: 'http://127.0.0.1:1234', token: 't' },
      ''
    )
    expect(result.saved).toBe(2)
    expect(result.failed).toHaveLength(0)
    expect(aCalls).toBe(3) // 第一张 503 → 重试成功；第二张一次成功
  })

  it('参数错误 4xx 不浪费重试次数', async () => {
    const fetchMock = vi.fn(async () => response(400, { ok: false, error: 'bad url' }))
    const { saveBatch } = loadBackground(fetchMock as unknown as typeof fetch)
    const result = await saveBatch(
      [{ url: 'https://a.test/a.jpg' }],
      { baseUrl: 'http://127.0.0.1:1234', token: 't' },
      ''
    )
    expect(result.saved).toBe(0)
    expect(result.failed).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
