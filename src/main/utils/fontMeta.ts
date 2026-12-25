/** F-06：fontkit variationAxes → 稳定、可序列化的轴列表（过滤缺值，限制数量） */
export interface FontVariationAxis {
  tag: string
  name: string
  min: number
  default: number
  max: number
}

export function normalizeVariationAxes(input: unknown, limit = 8): FontVariationAxis[] {
  if (!input || typeof input !== 'object') return []
  const out: FontVariationAxis[] = []
  for (const [tag, raw] of Object.entries(input as Record<string, unknown>)) {
    if (out.length >= limit) break
    if (!raw || typeof raw !== 'object') continue
    const axis = raw as { name?: unknown; min?: unknown; default?: unknown; max?: unknown }
    if (
      typeof axis.min !== 'number' ||
      typeof axis.default !== 'number' ||
      typeof axis.max !== 'number'
    ) {
      continue
    }
    out.push({
      tag,
      name: typeof axis.name === 'string' && axis.name.trim() ? axis.name.trim() : tag,
      min: axis.min,
      default: axis.default,
      max: axis.max
    })
  }
  return out
}
