/** C-02：批量收藏 URL 清洗（纯函数，渲染/主进程/测试共用） */
export function normalizeBookmarkUrls(raw: string, limit = 50): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim()
    if (!text || text.startsWith('#')) continue
    // 已有其它协议（ftp:/javascript:…）直接拒绝，不能盲目补 https 变成怪 URL
    if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https?:/i.test(text)) continue
    let normalized = text
    if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`
    try {
      const u = new URL(normalized)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue
      // 去尾部斜杠后判重，避免 /pin/1 与 /pin/1/ 收两次
      if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '')
      const key = u.toString()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(key)
      if (out.length >= limit) break
    } catch {
      /* 跳过无法解析的行 */
    }
  }
  return out
}
