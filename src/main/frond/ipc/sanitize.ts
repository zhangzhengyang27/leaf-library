/** IPC 入参收窄工具：渲染层输入一律按 unknown 处理，拒绝/裁剪越界值 */

export function asRecord(value: unknown, label = 'payload'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 必须是对象`)
  }
  return value as Record<string, unknown>
}

export function optionalRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined
  return asRecord(value)
}

export function reqString(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string') throw new Error(`${label} 必须是字符串`)
  const trimmed = value.trim()
  if (!trimmed) throw new Error(`${label} 不能为空`)
  if (trimmed.length > max) throw new Error(`${label} 超过 ${max} 字符上限`)
  return trimmed
}

export function optString(value: unknown, label: string, max = 2000): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`${label} 必须是字符串`)
  if (value.length > max) throw new Error(`${label} 超过 ${max} 字符上限`)
  return value
}

export function optNullableId(value: unknown, label: string): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') throw new Error(`${label} 必须是字符串或 null`)
  return value.slice(0, 200)
}

export function optBool(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw new Error(`${label} 必须是布尔值`)
  return value
}

export function optNumber(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} 必须是数字`)
  return value
}

export function reqPositiveInt(
  value: unknown,
  _label: string,
  fallback: number,
  max: number
): number {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.min(max, Math.floor(value)))
}

export function stringArray(value: unknown, _label: string, maxItems = 200): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${_label} 必须是数组`)
  return value
    .slice(0, maxItems)
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.slice(0, 200))
}
