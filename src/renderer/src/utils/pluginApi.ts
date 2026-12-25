/**
 * M-07：插件沙箱 host API 网关（纯函数，便于单测）。
 *
 * 协议：
 *   插件 → 父：{ type: 'leaf:api', id, method, args }
 *   父 → 插件：{ type: 'leaf:api-result', id, ok, result?, error? }
 *
 * 设计原则：
 * - 权限是**每个方法**独立校验，不靠 iframe 自己声明；
 * - 参数只接受白名单形状（library.* 无参；标签写入只收 string[]）；
 * - 网络不是方法：`network` 只影响 iframe CSP 的 connect-src。
 */
import type { PluginPermission } from '@shared/plugin'

export type PluginApiMethod =
  | 'library.tags'
  | 'library.folders'
  | 'library.stats'
  | 'selection.addTags'
  | 'selection.removeTags'

export const PLUGIN_API_PERMISSIONS: Record<PluginApiMethod, PluginPermission> = {
  'library.tags': 'read:library',
  'library.folders': 'read:library',
  'library.stats': 'read:library',
  'selection.addTags': 'write:tags',
  'selection.removeTags': 'write:tags'
}

export interface PluginApiRequest {
  type: 'leaf:api'
  id: number | string
  method: string
  args?: unknown
}

export type PluginApiValidation =
  | { ok: true; id: number | string; method: PluginApiMethod; tags?: string[] }
  | { ok: false; id: number | string | null; method: string; error: string }

const MAX_TAGS = 50
const MAX_TAG_LENGTH = 80

export function isPluginApiRequest(value: unknown): value is PluginApiRequest {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    v.type === 'leaf:api' &&
    (typeof v.id === 'number' || typeof v.id === 'string') &&
    typeof v.method === 'string'
  )
}

/** 标签参数归一：去空、去重、限长限量；任何一条非法整单拒绝，不做“部分成功” */
export function normalizeTagArgs(
  args: unknown
): { ok: true; tags: string[] } | { ok: false; error: string } {
  if (!args || typeof args !== 'object') return { ok: false, error: '缺少参数 { tags: string[] }' }
  const raw = (args as { tags?: unknown }).tags
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'tags 必须是非空数组' }
  if (raw.length > MAX_TAGS) return { ok: false, error: `一次最多写入 ${MAX_TAGS} 个标签` }
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') return { ok: false, error: 'tags 只能包含字符串' }
    const tag = item.trim()
    if (!tag) return { ok: false, error: '标签不能为空' }
    if (tag.length > MAX_TAG_LENGTH)
      return { ok: false, error: `单个标签最长 ${MAX_TAG_LENGTH} 字` }
    if (!out.includes(tag)) out.push(tag)
  }
  return { ok: true, tags: out }
}

export function validatePluginApiRequest(
  msg: PluginApiRequest,
  permissions: readonly string[]
): PluginApiValidation {
  const id = msg.id
  const method = msg.method
  if (typeof id !== 'number' && (typeof id !== 'string' || id.length > 64)) {
    return { ok: false, id: null, method, error: '请求 id 非法' }
  }
  const required = PLUGIN_API_PERMISSIONS[method as PluginApiMethod]
  if (!required) return { ok: false, id, method, error: `未知 API：${method}` }
  if (!permissions.includes(required)) {
    return { ok: false, id, method, error: `缺少权限：${required}` }
  }
  if (method === 'selection.addTags' || method === 'selection.removeTags') {
    const tags = normalizeTagArgs(msg.args)
    if (!tags.ok) return { ok: false, id, method, error: tags.error }
    return { ok: true, id, method, tags: tags.tags }
  }
  return { ok: true, id, method: method as PluginApiMethod }
}

/** 插件声明 network 才放开 https:；其余情况保持完全封网 */
export function pluginConnectSrc(permissions: readonly string[]): string {
  return permissions.includes('network') ? 'https:' : "'none'"
}
