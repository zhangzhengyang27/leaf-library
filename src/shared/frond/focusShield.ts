/**
 * Leaf × Frond · 专注护盾纯逻辑（可单测，不依赖 Electron）
 *
 * 规则与 Frond 保持一致：
 * - 应用屏蔽：进程名片段大小写不敏感包含匹配
 * - 网站屏蔽：域名 / URL 片段大小写不敏感包含匹配
 * - 真拦截（hide / quit）只对应用命中生效；网站命中恒为遮罩提醒
 */

export type ShieldMode = 'remind' | 'hide' | 'quit'
export type ShieldHitKind = 'app' | 'website'
export type ShieldEnforcement = 'none' | 'hide' | 'quit'

export interface ShieldConfig {
  enabled: boolean
  apps: string[]
  websites: string[]
  mode: ShieldMode
}

export interface ShieldHitInfo {
  appName: string
  pattern: string
  kind: ShieldHitKind
  url?: string
}

export const SHIELD_LIST_LIMIT = 50
export const SHIELD_POLL_MS = 2000
export const SHIELD_TEMP_ALLOW_MS = 60_000

export const DEFAULT_SHIELD_CONFIG: ShieldConfig = {
  enabled: false,
  apps: [],
  websites: [],
  mode: 'remind'
}

export function normalizeShieldMode(value: unknown): ShieldMode {
  return value === 'hide' || value === 'quit' ? value : 'remind'
}

/** 执行面边界：仅应用命中且档位为 hide/quit 时才有真拦截；其余（含全部网站命中）恒为 none */
export function enforcementFor(mode: ShieldMode, kind: ShieldHitKind): ShieldEnforcement {
  if (kind !== 'app') return 'none'
  const normalized = normalizeShieldMode(mode)
  return normalized === 'hide' || normalized === 'quit' ? normalized : 'none'
}

/** 清洗屏蔽清单：逐项 trim、去空、大小写不敏感去重、上限 50 */
export function sanitizeShieldList(value: unknown, limit = SHIELD_LIST_LIMIT): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
    if (result.length >= limit) break
  }
  return result
}

/** 设置页文本 → 清单：支持换行、中英文逗号、分号分隔 */
export function parseShieldListText(text: string): string[] {
  if (typeof text !== 'string') return []
  return sanitizeShieldList(text.split(/[\n,，;；]+/))
}

/** 合并配置补丁（白名单字段，兼容不可信 IPC 入参） */
export function mergeShieldConfig(base: ShieldConfig, patch: unknown): ShieldConfig {
  const raw = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {}
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    apps: Array.isArray(raw.apps) ? sanitizeShieldList(raw.apps) : base.apps,
    websites: Array.isArray(raw.websites) ? sanitizeShieldList(raw.websites) : base.websites,
    mode: raw.mode !== undefined ? normalizeShieldMode(raw.mode) : base.mode
  }
}

export function extractDomain(url: string): string {
  try {
    const normalized =
      url.startsWith('http://') || url.startsWith('https://') ? url : `https://${url}`
    return new URL(normalized).hostname.toLowerCase()
  } catch {
    return url.toLowerCase()
  }
}

export function matchesBlocklist(appName: string, patterns: string[]): string | null {
  const lower = appName.toLowerCase()
  for (const pattern of patterns) {
    const trimmed = pattern.trim()
    if (trimmed && lower.includes(trimmed.toLowerCase())) return trimmed
  }
  return null
}

export function matchesWebsiteBlocklist(url: string, patterns: string[]): string | null {
  const domain = extractDomain(url)
  const lowerUrl = url.toLowerCase()
  for (const pattern of patterns) {
    const trimmed = pattern.trim()
    if (!trimmed) continue
    const lowerPattern = trimmed.toLowerCase()
    if (domain.includes(lowerPattern) || lowerUrl.includes(lowerPattern)) return trimmed
  }
  return null
}
