/**
 * M-06：插件 URL/registry 下载策略（纯函数 + DNS 校验）。
 *
 * 目标不是做通用下载器，而是把“用户粘一个地址就执行远端代码”的风险压到最低：
 * - 只允许 https（开发态额外允许 http://127.0.0.1 / localhost）；
 * - 拒绝私有地址/链路本地/元数据地址（防 SSRF 打内网）；
 * - 重定向每一跳重新校验；
 * - 响应体硬上限，边读边计数，不信任 Content-Length。
 */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export const PLUGIN_DOWNLOAD_MAX_BYTES = 20 * 1024 * 1024
export const PLUGIN_REGISTRY_MAX_BYTES = 1024 * 1024
export const PLUGIN_DOWNLOAD_MAX_REDIRECTS = 3

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a >= 224) return true // 组播/保留
  return false
}

function isPrivateIpv6(ip: string): boolean {
  const v = ip.toLowerCase()
  if (v === '::' || v === '::1') return true
  if (v.startsWith('fe80:') || v.startsWith('fc') || v.startsWith('fd')) return true
  // IPv4-mapped ::ffff:127.0.0.1 / ::ffff:10.0.0.1
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return isPrivateIpv4(mapped[1])
  return false
}

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip)
  if (family === 4) return isPrivateIpv4(ip)
  if (family === 6) return isPrivateIpv6(ip)
  return true
}

export interface UrlPolicyOptions {
  /** 开发态允许 http://localhost / 127.0.0.1，打包版必须 https */
  allowLocalhost?: boolean
}

/** 只做字面校验（协议/主机名/凭据/端口）；DNS 解析在 assertPublicUrl 里 */
export function validatePluginDownloadUrl(
  raw: string,
  opts: UrlPolicyOptions = {}
): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL
  try {
    url = new URL(String(raw).trim())
  } catch {
    return { ok: false, error: '地址不是合法 URL' }
  }
  if (url.username || url.password) return { ok: false, error: '地址不能带用户名/密码' }
  const host = url.hostname.toLowerCase()
  const ipHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  const local = ipHost === 'localhost' || ipHost === '127.0.0.1' || ipHost === '::1'
  if (url.protocol === 'http:' && !(opts.allowLocalhost && local)) {
    return { ok: false, error: '只允许 https 地址' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: '只允许 https 地址' }
  }
  if (isIP(ipHost) && isPrivateAddress(ipHost) && !(opts.allowLocalhost && local)) {
    return { ok: false, error: '不允许下载内网/本机地址' }
  }
  return { ok: true, url }
}

/** 字面校验 + DNS 解析，防“公网域名解析到 127.0.0.1”的绕过 */
export async function assertPublicPluginUrl(
  raw: string,
  opts: UrlPolicyOptions = {}
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const basic = validatePluginDownloadUrl(raw, opts)
  if (!basic.ok) return basic
  const host = basic.url.hostname
  const ipHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (isIP(ipHost)) return basic
  try {
    const addrs = await lookup(host, { all: true })
    if (addrs.length === 0) return { ok: false, error: '域名无法解析' }
    if (addrs.some((a) => isPrivateAddress(a.address))) {
      return { ok: false, error: '域名解析到内网地址，已拒绝' }
    }
  } catch {
    return { ok: false, error: '域名无法解析' }
  }
  return basic
}

/** 读取响应体并强制上限（不信任 Content-Length） */
export async function readBodyWithLimit(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number
): Promise<{ ok: true; buf: Buffer } | { ok: false; error: string }> {
  if (!body) return { ok: false, error: '响应没有内容' }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, error: `文件超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限` }
      }
      chunks.push(value)
    }
  } catch (err) {
    return { ok: false, error: `下载中断：${(err as Error).message}` }
  }
  return { ok: true, buf: Buffer.concat(chunks.map((c) => Buffer.from(c))) }
}
