/**
 * MCP 工具执行策略解析（对齐 Frond 风险口径）：
 * - 显式 tools[toolName] 优先；
 * - 其次 toolPolicy.default；
 * - 未配置时按 annotations：只读且非破坏性 → allow，其余 → ask；
 * - destructiveHint=true 永远不允许被配置成 allow（强制降级为 ask）。
 */
import type {
  McpServerConfig,
  McpToolAnnotations,
  McpToolPolicy
} from '@shared/frond/wire/mcp'

export type EffectiveMcpToolPolicy = Exclude<McpToolPolicy, 'disable'>

export function resolveMcpToolPolicy(
  cfg: Pick<McpServerConfig, 'toolPolicy'>,
  toolName: string,
  annotations?: McpToolAnnotations
): McpToolPolicy {
  const destructive = annotations?.destructiveHint === true
  const explicit = cfg.toolPolicy?.tools?.[toolName]
  if (explicit === 'disable') return 'disable'
  if (destructive) return 'ask'
  if (explicit === 'allow' || explicit === 'ask') return explicit
  const def = cfg.toolPolicy?.default
  if (def === 'allow' || def === 'ask' || def === 'disable') return def
  return annotations?.readOnlyHint === true ? 'allow' : 'ask'
}

export function isMcpToolDisabled(policy: McpToolPolicy): boolean {
  return policy === 'disable'
}