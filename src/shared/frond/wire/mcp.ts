/**
 * MCP 线格式类型（N6）。
 */

export type McpTransport = 'stdio' | 'http'

export interface McpServerConfig {
  id: string
  label: string
  /** stdio 必填；http 传输可为空 */
  command: string
  args: string[]
  /** 只在本机持有；读接口一律不回传值，只回键名（可能装着 token） */
  env: Record<string, string>
  enabled: boolean
  /** 缺省 = stdio（兼容旧配置） */
  transport?: McpTransport
  /** http 传输的端点 */
  url?: string
  /** http 传输的附加头；读接口只回键名 */
  headers?: Record<string, string>
  /** 每工具策略：allow 自动、ask 审批、disable 不给模型 */
  toolPolicy?: McpToolPolicyConfig
}

export interface McpToolAnnotations {
  readOnlyHint?: boolean
  destructiveHint?: boolean
}

export interface McpTool {
  name: string
  description: string
  /** 原样保留：界面只展示「要哪些参数」，不替服务器猜默认值 */
  inputSchema: Record<string, unknown>
  /** MCP tools/list 的 annotations；缺失 = 未标注，默认按写/需确认处理 */
  annotations?: McpToolAnnotations
}

export type McpToolPolicy = 'allow' | 'ask' | 'disable'

export interface McpToolPolicyConfig {
  /** 未单列的工具有效策略；缺省按 annotations：只读 allow，其余 ask */
  default?: McpToolPolicy
  tools?: Record<string, McpToolPolicy>
}

export type McpStatus = 'stopped' | 'connecting' | 'ready' | 'error'

export interface McpServerView {
  id: string
  label: string
  status: McpStatus
  serverName?: string | undefined
  protocolVersion?: string | undefined
  tools: McpTool[]
  /** 被剔除的非法工具数（界面要如实说「N 个已忽略」） */
  skipped: number
  error?: string | undefined
  /** 最近错误（最多 5 条，新的在前）；成功调用不清空，便于排查间歇性故障 */
  errors?: string[] | undefined
}

export type McpCallResult = {
  ok: boolean
  text: string
  ignoredContent: number
  error?: string | undefined
}

export type McpServerPublic = Omit<McpServerConfig, 'env' | 'headers'> & {
  envKeys: string[]
  headerKeys: string[]
}

export interface McpToolSummary {
  name: string
  description: string
  required: string[]
}

export interface McpOverview {
  servers: Array<
    McpServerPublic & {
      status: McpStatus
      tools: McpToolSummary[]
      skipped: number
      error?: string | undefined
      errors?: string[] | undefined
      serverName?: string | undefined
    }
  >
  rejected: Array<{ index: number; reason: string }>
}
