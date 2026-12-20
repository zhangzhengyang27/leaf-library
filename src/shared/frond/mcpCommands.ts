import type { McpToolCommand } from './mcp'

/** 根搜索/别名/使用统计共用的稳定命令 key */
export function mcpCommandKey(cmd: Pick<McpToolCommand, 'serverId' | 'tool'>): string {
  return `mcp:${cmd.serverId}:${cmd.tool}`
}

/** 搜索文本：工具名（含拆开的 snake/kebab 词）+ 服务器名 + 描述 */
export function mcpToolSearchText(cmd: McpToolCommand): string {
  const words = cmd.tool.replace(/[_-]+/g, ' ')
  return `${cmd.tool} ${words} ${cmd.serverLabel} ${cmd.description}`
}

/** 结果行副标题：服务器 · 描述 · 参数数 · 审批提示 */
export function mcpToolSubtitle(cmd: McpToolCommand): string {
  const parts: string[] = [cmd.serverLabel]
  if (cmd.description) parts.push(cmd.description)
  if (cmd.args.length > 0) parts.push(`${cmd.args.length} 个参数`)
  if (cmd.policy === 'ask') parts.push('需确认')
  return parts.join(' · ')
}

/** 详情面板中的参数表摘要 */
export function mcpToolArgSummary(cmd: McpToolCommand): string {
  if (cmd.args.length === 0) return '无需参数'
  return cmd.args
    .map((arg) => `${arg.name}（${arg.type}${arg.required ? '，必填' : '，可选'}）`)
    .join('、')
}

/** 必填但尚未填写（仅空白也算未填）的参数名 */
export function missingRequiredMcpArgs(
  cmd: McpToolCommand,
  values: Readonly<Record<string, string>>
): string[] {
  return cmd.args
    .filter((arg) => arg.required && !(values[arg.name] ?? '').trim())
    .map((arg) => arg.name)
}

/** 提交给主进程前剔除空白可选参数 */
export function cleanMcpArgValues(
  cmd: McpToolCommand,
  values: Readonly<Record<string, string>>
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const arg of cmd.args) {
    const value = values[arg.name]
    if (typeof value === 'string' && value.trim() !== '') out[arg.name] = value
  }
  return out
}
