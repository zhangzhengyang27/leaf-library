/** G-12：检查器可拖拽区块的顺序模型（纯函数，便于单测）。 */
export const INSPECTOR_SECTIONS = ['info', 'exif', 'ocr', 'docText', 'analysis', 'plugin'] as const
export type InspectorSectionId = (typeof INSPECTOR_SECTIONS)[number]

/** 接受 localStorage 里的任意值：剔除未知/重复项，缺失的新区块追加到末尾。 */
export function normalizeSectionOrder(input: unknown): InspectorSectionId[] {
  if (!Array.isArray(input)) return [...INSPECTOR_SECTIONS]
  const known = input.filter((id): id is InspectorSectionId =>
    INSPECTOR_SECTIONS.includes(id as InspectorSectionId)
  )
  return [...new Set([...known, ...INSPECTOR_SECTIONS])]
}

/** 把 from 移到 target 之前；参数非法时返回原顺序的副本。 */
export function moveSection(
  order: readonly InspectorSectionId[],
  from: InspectorSectionId,
  target: InspectorSectionId
): InspectorSectionId[] {
  const next = order.filter((id) => id !== from)
  if (from === target || !next.includes(target)) return [...order]
  next.splice(next.indexOf(target), 0, from)
  return next
}

export const COLLAPSE_KEY = 'leaf.inspector-collapsed'
export function loadInspectorCollapsed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY)
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}
export const SECTION_ORDER_KEY = 'leaf.inspector-section-order'
export function loadSectionOrder(): InspectorSectionId[] {
  try {
    const raw = localStorage.getItem(SECTION_ORDER_KEY)
    return normalizeSectionOrder(raw ? JSON.parse(raw) : null)
  } catch {
    return [...INSPECTOR_SECTIONS]
  }
}
