/** ::ffff:XXXX:YYYY（IPv4-mapped 十六进制形态）→ 点分十进制；非 mapped 形态返回 null */
function mappedIpv6ToIpv4(v: string): string | null {
  const tail = v.slice('::ffff:'.length)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) return tail
  const groups = tail.split(':').filter(Boolean)
  // mapped 地址显式部分固定为 2 组 16-bit（前 5 组被 :: 压缩）
  if (groups.length !== 2) return null
  const nums = groups.map((g) => parseInt(g.padStart(4, '0'), 16))
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null
  const [hi = 0, lo = 0] = nums
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`
}

/**
 * 地址风险分级（AI 端点守卫等需要比 isLocalAddressLiteral 更细粒度的场景）：
 * - loopback：本机回环（Ollama / LM Studio 等本地模型端点）
 * - lan：私有网段（局域网内的自建服务）
 * - blocked：高危段——云元数据 / 链路本地 / CGNAT / 保留 / 组播 / 文档段，
 *   即使是用户自配场景也不允许作为请求目标
 * - public：公网地址
 * 无法识别的输入一律 blocked（fail closed）。
 */
type IpRiskLevel = 'loopback' | 'lan' | 'blocked' | 'public'

export function classifyIpRisk(value: string): IpRiskLevel {
  const v = value.toLowerCase().replace(/^\[|\]$/g, '')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) {
    const [a = 0, b = 0, c = 0] = v.split('.').map(Number)
    if (a === 127) return 'loopback'
    if (a === 10 || a === 192 || a === 172) {
      // 10/8、192.168/16、172.16/12（172 的后两段仅 16-31 是私网）
      if (a === 10) return 'lan'
      if (a === 192 && b === 168) return 'lan'
      if (a === 172 && b >= 16 && b <= 31) return 'lan'
    }
    if (a === 0) return 'blocked'
    if (a === 169 && b === 254) return 'blocked' // link-local / 云元数据
    if (a === 100 && b >= 64 && b <= 127) return 'blocked' // CGNAT
    if (a === 198 && (b === 18 || b === 19)) return 'blocked' // benchmark
    if (a === 192 && b === 0 && c === 2) return 'blocked' // TEST-NET-1
    if (a === 198 && b === 51 && c === 100) return 'blocked' // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return 'blocked' // TEST-NET-3
    if (a >= 224) return 'blocked' // 组播 224-239 + 保留/广播 240+
    return 'public'
  }
  if (v.startsWith('::ffff:')) {
    const mapped = mappedIpv6ToIpv4(v)
    return mapped ? classifyIpRisk(mapped) : 'blocked'
  }
  if (v === '::1') return 'loopback'
  if (v === '::') return 'blocked'
  if (v.startsWith('fe80:')) return 'blocked' // link-local
  if (v.startsWith('fc') || v.startsWith('fd')) return 'lan' // unique local fc00::/7
  if (v.startsWith('2001:db8:')) return 'blocked' // 文档段
  if (v.startsWith('ff0')) return 'blocked' // 组播
  if (v.includes(':')) return 'public' // 其余可解析的 IPv6 形态
  return 'blocked' // 空串 / 垃圾输入 fail closed
}
