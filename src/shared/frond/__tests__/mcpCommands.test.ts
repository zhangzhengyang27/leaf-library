import { describe, expect, it } from 'vitest'
import type { McpToolCommand } from '../mcp'
import {
  cleanMcpArgValues,
  mcpCommandKey,
  mcpToolArgSummary,
  mcpToolSearchText,
  mcpToolSubtitle,
  missingRequiredMcpArgs
} from '../mcpCommands'

const base: McpToolCommand = {
  serverId: 'files',
  serverLabel: '文件服务',
  tool: 'read_file',
  description: '读取本地文件内容',
  args: [
    { name: 'path', type: 'string', description: '绝对路径', required: true },
    { name: 'limit', type: 'integer', description: '最多行数', required: false }
  ],
  droppedArgs: 0,
  policy: 'ask'
}

describe('mcpCommands helpers', () => {
  it('生成稳定 key 与可拆词搜索文本', () => {
    expect(mcpCommandKey(base)).toBe('mcp:files:read_file')
    expect(mcpToolSearchText(base)).toContain('read file')
    expect(mcpToolSearchText(base)).toContain('文件服务')
    expect(mcpToolSearchText(base)).toContain('读取本地文件内容')
  })

  it('副标题包含服务器、描述、参数数与审批提示', () => {
    expect(mcpToolSubtitle(base)).toBe('文件服务 · 读取本地文件内容 · 2 个参数 · 需确认')
    expect(mcpToolSubtitle({ ...base, args: [], description: '', policy: 'allow' })).toBe(
      '文件服务'
    )
  })

  it('参数摘要与必填缺失检测', () => {
    expect(mcpToolArgSummary(base)).toBe('path（string，必填）、limit（integer，可选）')
    expect(mcpToolArgSummary({ ...base, args: [] })).toBe('无需参数')
    expect(missingRequiredMcpArgs(base, {})).toEqual(['path'])
    expect(missingRequiredMcpArgs(base, { path: '   ' })).toEqual(['path'])
    expect(missingRequiredMcpArgs(base, { path: '/tmp/a.txt' })).toEqual([])
  })

  it('清理提交值：剔除空白项与 schema 外键', () => {
    expect(cleanMcpArgValues(base, { path: '/tmp/a.txt', limit: ' ', extra: 'x' })).toEqual({
      path: '/tmp/a.txt'
    })
    expect(cleanMcpArgValues(base, { path: ' /tmp/a.txt ', limit: '10' })).toEqual({
      path: ' /tmp/a.txt ',
      limit: '10'
    })
  })
})
