/**
 * Leaf × Frond · AI 聊天（主窗口 /ai 页与 Agent 工具循环共享契约）
 *
 * 只定义渲染层与主进程共同依赖的类型与纯函数；Provider 配置完全复用 Leaf
 * 现有文本 AI 链（deepseekConfig / deepseekClient），不另建第二套 Key。
 */

export type AiChatRole = 'system' | 'user' | 'assistant' | 'tool'

export interface AiChatToolCall {
  id: string
  name: string
  arguments: string
}

export interface AiChatMessage {
  id: string
  role: AiChatRole
  content: string
  createdAt: number
  /** 发送时附带的上下文摘要（仅用户消息） */
  contextLabel?: string
  /** 助手消息附带的工具调用记录（用于重放/展示） */
  toolCalls?: AiChatToolCall[]
  toolCallId?: string
  toolName?: string
  error?: string
  /** 仅前端使用的流式态标记，不落盘 */
  streaming?: boolean
}

export interface AiChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: AiChatMessage[]
}

export interface AiStreamChunk {
  sessionId: string
  delta: string
  done?: boolean
  error?: string
  /** 流结束时的用量估算（仅展示用） */
  usage?: { prompt: number; completion: number }
}

export type AiContextKind = 'none' | 'text' | 'clipboard' | 'note' | 'frontmost'

export interface AiContextSnapshot {
  kind: AiContextKind
  label: string
  text: string
  /** 上下文读取失败时的用户可读原因 */
  error?: string
}

export interface AiChatMessageInput {
  role: AiChatRole
  content: string
  toolCalls?: AiChatToolCall[]
  toolCallId?: string
  toolName?: string
}

export type AiChatActionId = 'summarize' | 'translate' | 'polish' | 'explain' | 'todos'

export interface AiChatActionDef {
  id: AiChatActionId
  label: string
  description: string
  prompt: string
}

export const AI_CHAT_ACTIONS: readonly AiChatActionDef[] = [
  {
    id: 'summarize',
    label: '总结',
    description: '提炼要点与结论',
    prompt: '请用简洁的中文总结以下内容的要点，保留关键数字、名称与结论，使用条目列表。'
  },
  {
    id: 'translate',
    label: '翻译',
    description: '中英互译并保留格式',
    prompt: '请翻译以下内容：中文译成英文，其它语言译成中文；保持原有段落与列表结构，只输出译文。'
  },
  {
    id: 'polish',
    label: '润色',
    description: '改善表达与逻辑',
    prompt: '请润色以下内容，使表达更清晰、专业、连贯，保持原意与语言不变，直接输出润色后的文本。'
  },
  {
    id: 'explain',
    label: '解释',
    description: '分步骤讲清概念',
    prompt: '请面向普通用户解释以下内容，先给一句话结论，再分步骤说明关键概念与注意事项。'
  },
  {
    id: 'todos',
    label: '提取待办',
    description: '整理为可执行清单',
    prompt:
      '请从以下内容中提取可执行待办事项，用 Markdown 复选框列表输出；每条包含动作与对象，必要时附时间。'
  }
] as const

export function getAiChatAction(id: string): AiChatActionDef | undefined {
  return AI_CHAT_ACTIONS.find((a) => a.id === id)
}

export function formatContextForPrompt(snapshot: AiContextSnapshot | null | undefined): string {
  if (!snapshot || snapshot.kind === 'none' || !snapshot.text.trim()) return ''
  return `【上下文：${snapshot.label}】\n${snapshot.text.trim()}\n【上下文结束】`
}

export function buildActionPrompt(actionId: string, content: string, instruction?: string): string {
  const action = getAiChatAction(actionId)
  const body = content.trim()
  const extra = (instruction ?? '').trim()
  if (!action) {
    return extra && body ? `${extra}\n\n${body}` : extra || body
  }
  return `${action.prompt}\n${extra ? `\n补充要求：${extra}\n` : ''}\n${body}`
}

export function titleFromMessages(messages: readonly AiChatMessageInput[]): string {
  const first = messages.find((m) => m.role === 'user' && m.content.trim())
  if (!first) return '新对话'
  const clean = first.content.replace(/\s+/g, ' ').trim()
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean
}

/** 按字符预算裁剪历史：保留 system 与最近的消息，防止超长会话无限膨胀 */
export function trimAiChatHistory(
  messages: readonly AiChatMessage[],
  maxChars = 60_000
): AiChatMessageInput[] {
  const out: AiChatMessageInput[] = []
  let budget = Math.max(1000, maxChars)
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!
    if (m.role === 'system') continue
    const size = m.content.length + 64
    if (out.length > 0 && size > budget) break
    budget -= size
    if (m.role === 'assistant' && m.toolCalls?.length) {
      out.push({ role: 'assistant', content: m.content, toolCalls: m.toolCalls })
    } else if (m.role === 'tool') {
      out.push({
        role: 'tool',
        content: m.content,
        toolCallId: m.toolCallId,
        toolName: m.toolName
      })
    } else if (m.role === 'user' || m.role === 'assistant') {
      out.push({ role: m.role, content: m.content })
    }
  }
  return out.reverse()
}

// ── Agent 工具循环事件 ──

export type AiAgentEventType =
  | 'planning'
  | 'message_delta'
  | 'tool_call'
  | 'awaiting_approval'
  | 'tool_result'
  | 'done'
  | 'error'

export type AiAgentApprovalDecision = 'once' | 'reject'

export interface AiAgentEvent {
  taskId: string
  type: AiAgentEventType
  delta?: string
  message?: string
  callId?: string
  tool?: string
  args?: string
  requiresApproval?: boolean
  result?: string
  decided?: AiAgentApprovalDecision
  ok?: boolean
  error?: string
}

export interface AiAgentStartRequest {
  taskId: string
  prompt: string
  contextText?: string
}

export interface AiAgentApproveRequest {
  taskId: string
  callId: string
  decision: AiAgentApprovalDecision
}

export interface AiToolInfo {
  name: string
  description: string
  requiresApproval: boolean
}

// ── 前台窗口上下文（Screen Awareness 第一层：只读应用名 + 窗口标题） ──

export type FrontmostContextError =
  'unsupported' | 'accessibility-denied' | 'no-frontmost' | 'failed'

export interface FrontmostContext {
  ok: boolean
  appName: string | null
  windowTitle: string | null
  error?: FrontmostContextError
  needsAccessibility?: boolean
}

export function formatFrontmostContext(ctx: FrontmostContext): string {
  if (!ctx.ok || !ctx.appName) return ''
  return ctx.windowTitle ? `${ctx.appName} — ${ctx.windowTitle}` : ctx.appName
}
