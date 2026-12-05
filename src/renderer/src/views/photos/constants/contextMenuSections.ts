/** G-03：右键菜单「最近使用 / 更多」纯函数，便于单测与稳定 key 复用。 */
import type { MenuItem } from '@composables/useContextMenu'

/** 递归展开叶子项；子菜单 child 的 key 归一为 `sub:<parent>:<child>`，与 UContextMenu 回调一致。 */
export function flattenLeafItems(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = []
  for (const item of items) {
    if (item.divider) continue
    if (item.children && item.children.length > 0) {
      for (const child of item.children) {
        if (child.divider) continue
        out.push({ ...child, key: `sub:${item.key}:${child.key}` })
      }
    } else if (item.stars === undefined && !item.colors) {
      out.push(item)
    }
  }
  return out
}

/** 按最近 key 顺序还原菜单项；当前上下文不存在的项直接跳过（跨素材类型安全）。 */
export function buildRecentItems(items: MenuItem[], keys: readonly string[]): MenuItem[] {
  const byKey = new Map(flattenLeafItems(items).map((item) => [item.key, item]))
  const seen = new Set<string>()
  const out: MenuItem[] = []
  for (const key of keys) {
    const item = byKey.get(key)
    if (!item || seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/** 去掉连续/首尾分隔线，避免移走「更多」项后菜单出现双横线。 */
function compactDividers(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = []
  for (const item of items) {
    if (item.divider && (out.length === 0 || out[out.length - 1].divider)) continue
    out.push(item)
  }
  while (out.length > 0 && out[out.length - 1].divider) out.pop()
  return out
}

/** 把指定叶子项从主菜单移入「更多」子菜单；带 children 的项保留在主菜单。 */
export function splitMoreItems(
  items: MenuItem[],
  moreKeys: readonly string[]
): { main: MenuItem[]; more: MenuItem[] } {
  const moreSet = new Set(moreKeys)
  const more: MenuItem[] = []
  const main: MenuItem[] = []
  for (const item of items) {
    if (!item.divider && !item.children && moreSet.has(item.key)) more.push(item)
    else main.push(item)
  }
  return { main: compactDividers(main), more: compactDividers(more) }
}
