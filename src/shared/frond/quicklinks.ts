export interface QuickLinkItem {
  name: string
  template: string
}

export type AddQuickLinkResult =
  | { ok: true; next: QuickLinkItem[] }
  | { ok: false; reason: 'empty-name' | 'invalid-template' | 'duplicate' }

/** 快捷链接模板必须为 http/https 地址；{q} 占位关键词为可选 */
export function isValidQuickLinkTemplate(value: string): boolean {
  return /^https?:\/\/\S+/i.test(value.trim())
}

function readLink(item: unknown): QuickLinkItem | null {
  if (typeof item !== 'object' || item === null) return null
  const name = (item as { name?: unknown }).name
  const template = (item as { template?: unknown }).template
  if (typeof name !== 'string' || typeof template !== 'string') return null
  const trimmedName = name.trim()
  const trimmedTemplate = template.trim()
  if (!trimmedName || !isValidQuickLinkTemplate(trimmedTemplate)) return null
  return { name: trimmedName, template: trimmedTemplate }
}

/** 从应用域偏好 frond.quicklinks 的 JSON 文本解析自定义快捷链接，非法项静默丢弃 */
export function parseQuickLinks(raw: string | null | undefined): QuickLinkItem[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const result: QuickLinkItem[] = []
    for (const item of parsed) {
      const link = readLink(item)
      if (link) result.push(link)
    }
    return result
  } catch {
    return []
  }
}

/** 校验并追加一条自定义快捷链接（同名不区分大小写，重复模板不追加） */
export function addQuickLink(
  existing: readonly QuickLinkItem[],
  name: string,
  template: string
): AddQuickLinkResult {
  const trimmedName = name.trim()
  const trimmedTemplate = template.trim()
  if (!trimmedName) return { ok: false, reason: 'empty-name' }
  if (!isValidQuickLinkTemplate(trimmedTemplate)) return { ok: false, reason: 'invalid-template' }
  const duplicate = existing.some(
    (link) =>
      link.name.toLowerCase() === trimmedName.toLowerCase() || link.template === trimmedTemplate
  )
  if (duplicate) return { ok: false, reason: 'duplicate' }
  return { ok: true, next: [...existing, { name: trimmedName, template: trimmedTemplate }] }
}
