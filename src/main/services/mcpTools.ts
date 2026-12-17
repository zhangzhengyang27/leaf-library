import type { ToolDef } from './mcpTypes'
import { MCP_TOOLS_CORE } from './mcpToolsCore'
import { MCP_TOOLS_ORGANIZE } from './mcpToolsOrganize'

/** MCP 工具注册表（顺序即 tools/list 顺序）与服务端元信息 */
export const TOOLS: ToolDef[] = [...MCP_TOOLS_CORE, ...MCP_TOOLS_ORGANIZE]
export const SERVER_INFO = { name: 'leaf-photos-mcp', version: '1.1.0' }

export const RESOURCES = [
  {
    uri: 'leaf://library/stats',
    name: '素材库统计',
    description: '各类型数量、收藏数、最早/最晚导入时间（JSON）',
    mimeType: 'application/json'
  },
  {
    uri: 'leaf://library/tags',
    name: '标签列表',
    description: '库内正在使用的标签名（JSON 数组，最多 1000 个）',
    mimeType: 'application/json'
  }
]

export const PROMPTS = [
  {
    name: 'library_overview',
    description: '让 Agent 先读库统计与标签，再给出素材库整理建议',
    arguments: []
  },
  {
    name: 'find_and_tag',
    description: '按关键词检索、看图后给素材补标签与描述',
    arguments: [
      { name: 'keyword', description: '检索关键词（文件名/描述）', required: true },
      { name: 'tag', description: '希望补充的标签名', required: false }
    ]
  }
]
