/**
 * Agent 本地工具集：只暴露 Leaf 效率模块内的只读查询与显式写操作。
 * 写操作与读取剪贴板标记 requiresApproval=true，由 Agent 循环逐次请求用户确认。
 */
import { clipboard } from 'electron'
import { notesRepository } from '../../db/repos/NotesRepository'
import { reminderRepository } from '../../db/repos/ReminderRepository'
import { snippetRepository } from '../../db/repos/SnippetRepository'
import type { AiToolDefinition } from './client'

export interface AiToolSpec extends AiToolDefinition {
  requiresApproval: boolean
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown
}

function strArg(args: Record<string, unknown>, key: string, max = 2000): string {
  const value = args[key]
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function numArg(
  args: Record<string, unknown>,
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  const n = Number(args[key])
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback
}

export function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}') as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

const TOOLS: AiToolSpec[] = [
  {
    name: 'get_current_time',
    description: '获取当前本地日期、时间与星期',
    parameters: { type: 'object', properties: {} },
    requiresApproval: false,
    execute: () => {
      const now = new Date()
      return {
        iso: now.toISOString(),
        local: now.toLocaleString('zh-CN', { hour12: false }),
        weekday: now.toLocaleDateString('zh-CN', { weekday: 'long' })
      }
    }
  },
  {
    name: 'search_snippets',
    description: '按关键词搜索 Leaf 代码片段（名称、触发词、描述与内容），返回匹配列表',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词，留空返回最近片段' },
        limit: { type: 'number', description: '最多返回条数，默认 5' }
      }
    },
    requiresApproval: false,
    execute: (args) => {
      const query = strArg(args, 'query', 100).toLowerCase()
      const limit = numArg(args, 'limit', 5, 1, 20)
      const snippets = snippetRepository.getSnippets({ isDeleted: false })
      const matched = snippets.filter((s) => {
        if (!query) return true
        const hay = [s.name, s.description, s.trigger, ...s.contents.map((c) => c.value)]
          .filter(Boolean)
          .join('\n')
          .toLowerCase()
        return hay.includes(query)
      })
      return matched.slice(0, limit).map((s) => ({
        id: s.id,
        name: s.name,
        trigger: s.trigger || null,
        description: s.description || '',
        preview: (s.contents[0]?.value ?? '').slice(0, 300)
      }))
    }
  },
  {
    name: 'list_notes',
    description: '列出或按关键词搜索 Leaf 笔记（不含回收站），返回 id、标题、内容摘要与置顶状态',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词，留空返回最近笔记' },
        limit: { type: 'number', description: '最多返回条数，默认 8' }
      }
    },
    requiresApproval: false,
    execute: (args) => {
      const query = strArg(args, 'query', 100).toLowerCase()
      const limit = numArg(args, 'limit', 8, 1, 30)
      const notes = notesRepository.getNotes({ isDeleted: false })
      const matched = notes.filter((n) => {
        if (!query) return true
        return `${n.title}\n${n.content}`.toLowerCase().includes(query)
      })
      return matched.slice(0, limit).map((n) => ({
        id: n.id,
        title: n.title || '未命名笔记',
        isPinned: n.isPinned,
        updatedAt: n.updatedAt,
        preview: n.content.slice(0, 500)
      }))
    }
  },
  {
    name: 'list_reminders',
    description: '列出 Leaf 未完成提醒，返回 id、标题、备注、截止时间与提醒时间',
    parameters: {
      type: 'object',
      properties: {
        includeCompleted: { type: 'boolean', description: '是否包含已完成提醒，默认 false' },
        limit: { type: 'number', description: '最多返回条数，默认 10' }
      }
    },
    requiresApproval: false,
    execute: (args) => {
      const includeCompleted = args.includeCompleted === true
      const limit = numArg(args, 'limit', 10, 1, 30)
      const list = reminderRepository.list({
        isDeleted: false,
        ...(includeCompleted ? {} : { isCompleted: false })
      })
      return list.slice(0, limit).map((r) => ({
        id: r.id,
        title: r.title,
        notes: r.notes || '',
        dueAt: r.dueAt,
        remindAt: r.remindAt,
        isCompleted: r.isCompleted
      }))
    }
  },
  {
    name: 'read_clipboard',
    description: '读取当前系统剪贴板中的纯文本内容（需要用户逐次批准）',
    parameters: { type: 'object', properties: {} },
    requiresApproval: true,
    execute: async () => {
      const text = await clipboard.readText()
      return { text: text.slice(0, 8000), truncated: text.length > 8000 }
    }
  },
  {
    name: 'create_note',
    description: '在 Leaf 笔记中创建一条新笔记（写入操作，需要用户逐次批准）',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '笔记标题' },
        content: { type: 'string', description: 'Markdown 正文' }
      },
      required: ['title', 'content']
    },
    requiresApproval: true,
    execute: (args) => {
      const title = strArg(args, 'title', 120)
      const content = strArg(args, 'content', 20_000)
      if (!title && !content) throw new Error('标题与正文不能同时为空')
      const note = notesRepository.addNote({ title, content })
      return { id: note.id, title: note.title, createdAt: note.createdAt }
    }
  },
  {
    name: 'create_reminder',
    description: '在 Leaf 提醒中创建一条新提醒（写入操作，需要用户逐次批准）',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '提醒标题' },
        notes: { type: 'string', description: '备注' },
        dueAt: { type: 'string', description: '截止时间（ISO 8601 日期时间，可选）' }
      },
      required: ['title']
    },
    requiresApproval: true,
    execute: (args) => {
      const title = strArg(args, 'title', 200)
      if (!title) throw new Error('提醒标题不能为空')
      const notes = strArg(args, 'notes', 2000)
      const dueRaw = strArg(args, 'dueAt', 60)
      let dueAt: number | null = null
      if (dueRaw) {
        const parsed = Date.parse(dueRaw)
        if (Number.isFinite(parsed)) dueAt = parsed
      }
      const reminder = reminderRepository.create({ title, notes, dueAt, remindAt: dueAt })
      return { id: reminder.id, title: reminder.title, dueAt: reminder.dueAt }
    }
  }
]

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]))

export function listAiTools(): AiToolSpec[] {
  return TOOLS
}

export function getAiTool(name: string): AiToolSpec | undefined {
  return TOOL_MAP.get(name)
}

export function formatToolResult(value: unknown): string {
  let text: string
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value)
  } catch {
    text = String(value)
  }
  return text.length > 6000 ? `${text.slice(0, 6000)}…（已截断）` : text
}

export async function executeAiTool(name: string, rawArgs: string): Promise<string> {
  const spec = getAiTool(name)
  if (!spec) throw new Error(`未知工具：${name}`)
  const args = parseToolArgs(rawArgs)
  return formatToolResult(await spec.execute(args))
}
