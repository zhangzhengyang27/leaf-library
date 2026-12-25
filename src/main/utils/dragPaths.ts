/**
 * B-24 · 原生拖出的白名单过滤
 *
 * 渲染层传来的路径不能被信任：只允许“文件真实存在 + 已在该库登记”的绝对路径，
 * 最多 20 条、去重、保持原顺序。抽成纯函数是为了能单测——真正的 CF_HDROP 由
 * Electron `webContents.startDrag` 交给系统，单元测试碰不到微信/Figma 的接收端。
 */
export function sanitizeDragPaths(
  raw: unknown,
  exists: (p: string) => boolean,
  isRegistered: (p: string) => boolean,
  max = 20
): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (out.length >= max) break
    const p = String(item ?? '').trim()
    if (!p || seen.has(p)) continue
    if (!exists(p) || !isRegistered(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}
