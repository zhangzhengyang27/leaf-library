/**
 * M-06：插件 URL 下载策略。不联网，只测字面校验/私有地址/流上限。
 */
import { describe, expect, it } from 'vitest'
import {
  isPrivateAddress,
  readBodyWithLimit,
  validatePluginDownloadUrl
} from '../pluginDownloadPolicy'

const streamOf = (...parts: string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const p of parts) controller.enqueue(new TextEncoder().encode(p))
      controller.close()
    }
  })

describe('pluginDownloadPolicy（M-06）', () => {
  it('只允许 https；开发态额外允许 localhost', () => {
    expect(validatePluginDownloadUrl('https://example.com/a.leafplugin').ok).toBe(true)
    expect(validatePluginDownloadUrl('http://example.com/a.leafplugin').ok).toBe(false)
    expect(
      validatePluginDownloadUrl('http://127.0.0.1:8080/a.leafplugin', { allowLocalhost: true }).ok
    ).toBe(true)
    expect(validatePluginDownloadUrl('http://127.0.0.1:8080/a.leafplugin').ok).toBe(false)
    expect(validatePluginDownloadUrl('file:///tmp/a.leafplugin').ok).toBe(false)
  })

  it('拒绝内网/链路本地/元数据/带凭据地址', () => {
    for (const host of [
      'https://127.0.0.1/a',
      'https://10.0.0.1/a',
      'https://192.168.1.2/a',
      'https://172.20.0.1/a',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/a'
    ]) {
      expect(validatePluginDownloadUrl(host).ok, host).toBe(false)
    }
    expect(validatePluginDownloadUrl('https://user:pass@example.com/a').ok).toBe(false)
  })

  it('私有地址判定覆盖 IPv4/IPv6', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true)
    expect(isPrivateAddress('8.8.8.8')).toBe(false)
    expect(isPrivateAddress('::1')).toBe(true)
    expect(isPrivateAddress('fe80::1')).toBe(true)
    expect(isPrivateAddress('2001:4860:4860::8888')).toBe(false)
    expect(isPrivateAddress('::ffff:192.168.0.1')).toBe(true)
  })

  it('响应体边读边计数，超过上限立即取消', async () => {
    const ok = await readBodyWithLimit(streamOf('abc', 'def'), 6)
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.buf.toString()).toBe('abcdef')
    const over = await readBodyWithLimit(streamOf('abc', 'def'), 5)
    expect(over).toMatchObject({ ok: false })
  })
})
