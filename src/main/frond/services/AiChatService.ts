/**
 * Leaf × Frond · 主窗口 /ai 多轮对话服务
 *
 * - 会话持久化到应用域偏好键 `frond.aiChat.sessions`（本地 JSON，最多 50 条）
 * - 流式响应通过 `frond:aiChat:stream` 推给发起请求的渲染进程
 * - Provider 配置、Key、预算与“仅本地”开关复用 Leaf 现有 AI 设置
 */
import { randomUUID } from 'node:crypto'
import { clipboard, type WebContents } from 'electron'
import {
  AI_CHAT_ACTIONS,
  buildActionPrompt,
  formatContextForPrompt,
  getAiChatAction,
  titleFromMessages,
  trimAiChatHistory,
  type AiChatActionDef,
  type AiChatMessage,
  type AiChatMessageInput,
  type AiChatSession,
  type AiContextKind,
  type AiContextSnapshot,
  type AiStreamChunk
} from '../../../shared/frond/aiChat'
import { frondPreferencesService } from './FrondPreferencesService'
import { prepareAiCall, streamAiCompletion } from './ai/client'
import { listAiTools } from './ai/tools'
import { notesRepository } from '../db/repos/NotesRepository'
import { readFrontmostContext } from '../utils/screenAwareness'

const SESSIONS_KEY = 'frond.aiChat.sessions'
const MAX_SESSIONS = 50
const MAX_CONTEXT_CHARS = 12_000

export interface AiChatSendRequest {
  sessionId?: string
  /** 用户输入；搭配 actionId 时作为待处理正文（留空则取上下文文本） */
  message: string
  actionId?: string
  contextKind?: AiContextKind
  /** 自定义文本或指定笔记 id */
  contextText?: string
}

export interface AiChatSendResult {
  ok: boolean
  session: AiChatSession
  error?: string
}

export interface AiChatStatus {
  configured: boolean
  provider?: string
  model?: string
  local?: boolean
  error?: string
  tools: number
  actions: AiChatActionDef[]
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function sanitizeMessages(raw: unknown): AiChatMessage[] {
  if (!Array.isArray(raw)) return []
  const out: AiChatMessage[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const role = item.role
    if (role !== 'system' && role !== 'user' && role !== 'assistant' && role !== 'tool') continue
    if (typeof item.content !== 'string') continue
    out.push({
      id: typeof item.id === 'string' ? item.id : randomUUID(),
      role,
      content: item.content,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      ...(typeof item.contextLabel === 'string' ? { contextLabel: item.contextLabel } : {}),
      ...(Array.isArray(item.toolCalls)
        ? { toolCalls: item.toolCalls as AiChatMessage['toolCalls'] }
        : {}),
      ...(typeof item.toolCallId === 'string' ? { toolCallId: item.toolCallId } : {}),
      ...(typeof item.toolName === 'string' ? { toolName: item.toolName } : {}),
      ...(typeof item.error === 'string' ? { error: item.error } : {})
    })
    if (out.length >= 200) break
  }
  return out
}

export function sanitizeAiChatSessions(raw: unknown): AiChatSession[] {
  if (!Array.isArray(raw)) return []
  const out: AiChatSession[] = []
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue
    const now = Date.now()
    out.push({
      id: item.id,
      title: typeof item.title === 'string' && item.title.trim() ? item.title : '新对话',
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : now,
      updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : now,
      messages: sanitizeMessages(item.messages)
    })
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SESSIONS)
}

class AiChatService {
  private abortControllers = new Map<string, AbortController>()

  private readAll(): AiChatSession[] {
    return sanitizeAiChatSessions(frondPreferencesService.getJson<unknown>(SESSIONS_KEY, []))
  }

  private writeAll(sessions: AiChatSession[]): void {
    const trimmed = [...sessions]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SESSIONS)
      .map((s) => ({ ...s, messages: s.messages.slice(-200) }))
    frondPreferencesService.setJson(SESSIONS_KEY, trimmed)
  }

  private upsert(session: AiChatSession): void {
    const others = this.readAll().filter((s) => s.id !== session.id)
    this.writeAll([session, ...others])
  }

  listSessions(): AiChatSession[] {
    return this.readAll()
  }

  getSession(id: string): AiChatSession | null {
    return this.readAll().find((s) => s.id === id) ?? null
  }

  createSession(title = '新对话'): AiChatSession {
    const now = Date.now()
    const session: AiChatSession = {
      id: randomUUID(),
      title,
      createdAt: now,
      updatedAt: now,
      messages: []
    }
    this.upsert(session)
    return session
  }

  deleteSession(id: string): boolean {
    const list = this.readAll()
    const next = list.filter((s) => s.id !== id)
    if (next.length === list.length) return false
    this.abortControllers.get(id)?.abort()
    this.writeAll(next)
    return true
  }

  clearSessions(): void {
    for (const ctrl of this.abortControllers.values()) ctrl.abort()
    this.abortControllers.clear()
    this.writeAll([])
  }

  renameSession(id: string, title: string): AiChatSession | null {
    const session = this.getSession(id)
    if (!session) return null
    session.title = title.trim().slice(0, 80) || session.title
    session.updatedAt = Date.now()
    this.upsert(session)
    return session
  }

  stop(sessionId: string): boolean {
    const ctrl = this.abortControllers.get(sessionId)
    if (!ctrl) return false
    ctrl.abort()
    return true
  }

  getStatus(): AiChatStatus {
    const prepared = prepareAiCall()
    const actions = [...AI_CHAT_ACTIONS]
    if (!prepared.ok) {
      return { configured: false, error: prepared.error, tools: listAiTools().length, actions }
    }
    return {
      configured: true,
      provider: prepared.call.label,
      model: prepared.call.model,
      local: prepared.call.local,
      tools: listAiTools().length,
      actions
    }
  }

  async collectContext(kind: AiContextKind, explicitText = ''): Promise<AiContextSnapshot> {
    const text = explicitText.trim()
    if (kind === 'none') return { kind, label: '无上下文', text: '' }
    if (kind === 'text') {
      if (!text) return { kind, label: '自定义文本', text: '', error: '没有可用的文本内容' }
      return { kind, label: '自定义文本', text: text.slice(0, MAX_CONTEXT_CHARS) }
    }
    if (kind === 'clipboard') {
      try {
        const clip = (await clipboard.readText()).trim()
        if (!clip) return { kind, label: '剪贴板', text: '', error: '剪贴板里没有文本内容' }
        return { kind, label: '剪贴板', text: clip.slice(0, MAX_CONTEXT_CHARS) }
      } catch (err) {
        return {
          kind,
          label: '剪贴板',
          text: '',
          error: `读取剪贴板失败：${(err as Error).message}`
        }
      }
    }
    if (kind === 'note') {
      try {
        const note = text
          ? notesRepository.getNoteById(text)
          : notesRepository.getNotes({ isDeleted: false })[0]
        if (!note) return { kind, label: '笔记', text: '', error: '没有找到可用的笔记' }
        const body = `${note.title || '未命名笔记'}\n${note.content}`.trim()
        return {
          kind,
          label: `笔记：${note.title || '未命名笔记'}`,
          text: body.slice(0, MAX_CONTEXT_CHARS)
        }
      } catch (err) {
        return { kind, label: '笔记', text: '', error: `读取笔记失败：${(err as Error).message}` }
      }
    }
    // frontmost
    const ctx = await readFrontmostContext()
    if (ctx.ok) {
      const summary = ctx.windowTitle ? `${ctx.appName} — ${ctx.windowTitle}` : (ctx.appName ?? '')
      return { kind, label: '前台窗口', text: summary }
    }
    const reason =
      ctx.error === 'unsupported'
        ? '当前平台不支持读取前台窗口（仅 macOS）'
        : ctx.error === 'accessibility-denied'
          ? '需要辅助功能授权才能读取前台窗口（系统设置 › 隐私与安全性 › 辅助功能）'
          : '没有读取到前台窗口'
    return { kind, label: '前台窗口', text: '', error: reason }
  }

  async send(sender: WebContents, req: AiChatSendRequest): Promise<AiChatSendResult> {
    const message = typeof req.message === 'string' ? req.message.trim() : ''
    const action = req.actionId ? getAiChatAction(req.actionId) : undefined
    const kind: AiContextKind = req.contextKind ?? 'none'
    const snapshot = kind !== 'none' ? await this.collectContext(kind, req.contextText ?? '') : null
    const contextReady = !!snapshot && !snapshot.error && snapshot.text.trim().length > 0
    if (!message && !action) {
      const session = req.sessionId ? this.getSession(req.sessionId) : null
      return {
        ok: false,
        session: session ?? this.createSession(),
        error: '请输入消息内容'
      }
    }

    const session = (req.sessionId ? this.getSession(req.sessionId) : null) ?? this.createSession()
    // 同一会话重新发送时，先中止上一条流
    this.abortControllers.get(session.id)?.abort()

    const now = Date.now()
    const displayContent = action
      ? `${action.label}：${message || (contextReady ? `（基于${snapshot!.label}）` : '')}`
      : message
    const userMessage: AiChatMessage = {
      id: randomUUID(),
      role: 'user',
      content: displayContent,
      createdAt: now,
      ...(contextReady ? { contextLabel: snapshot!.label } : {})
    }
    session.messages.push(userMessage)
    if (session.title === '新对话' || !session.title.trim()) {
      session.title = titleFromMessages([{ role: 'user', content: displayContent }])
    }
    session.updatedAt = now
    this.upsert(session)

    const contextBlock = contextReady ? formatContextForPrompt(snapshot) : ''
    let modelPrompt: string
    if (action) {
      // 动作模式：上下文正文与用户补充说明一起作为待处理内容（上下文在前，避免被截断）
      const bodyParts: string[] = []
      if (contextReady) bodyParts.push(snapshot!.text)
      if (message) bodyParts.push(message)
      modelPrompt = buildActionPrompt(action.id, bodyParts.join('\n\n'))
    } else {
      modelPrompt = contextBlock ? `${contextBlock}\n\n${message}` : message
    }
    const history = trimAiChatHistory(session.messages)
    const wireMessages: AiChatMessageInput[] = history.map((m) => ({ ...m }))
    // 历史最后一条是刚写入的用户消息：替换为带上下文/动作指令的模型提示
    for (let i = wireMessages.length - 1; i >= 0; i -= 1) {
      if (wireMessages[i]!.role === 'user') {
        wireMessages[i] = { role: 'user', content: modelPrompt }
        break
      }
    }
    const assistant: AiChatMessage = {
      id: randomUUID(),
      role: 'assistant',
      content: '',
      createdAt: Date.now()
    }

    const ctrl = new AbortController()
    this.abortControllers.set(session.id, ctrl)
    const pushChunk = (chunk: AiStreamChunk): void => {
      try {
        if (!sender.isDestroyed()) sender.send('frond:aiChat:stream', chunk)
      } catch {
        /* 窗口已关闭 */
      }
    }
    pushChunk({ sessionId: session.id, delta: '' })

    const result = await streamAiCompletion({
      messages: wireMessages,
      signal: ctrl.signal,
      onDelta: (delta) => {
        assistant.content += delta
        pushChunk({ sessionId: session.id, delta })
      }
    })
    if (this.abortControllers.get(session.id) === ctrl) this.abortControllers.delete(session.id)

    if (result.ok) {
      if (!assistant.content) assistant.content = '（模型没有返回文本内容）'
      assistant.createdAt = Date.now()
      session.messages.push(assistant)
      session.updatedAt = Date.now()
      this.upsert(session)
      pushChunk({
        sessionId: session.id,
        delta: '',
        done: true,
        ...(result.usage ? { usage: result.usage } : {})
      })
      return { ok: true, session }
    }
    // 用户主动停止视为正常结束，不向界面报错
    if (result.aborted) {
      if (!assistant.content) assistant.content = '（已停止生成）'
      assistant.createdAt = Date.now()
      session.messages.push(assistant)
      session.updatedAt = Date.now()
      this.upsert(session)
      pushChunk({ sessionId: session.id, delta: '', done: true })
      return { ok: true, session }
    }
    // 失败：如果已收到部分输出则保留，并附上错误
    assistant.error = result.error
    if (!assistant.content) assistant.content = ''
    session.messages.push(assistant)
    session.updatedAt = Date.now()
    this.upsert(session)
    pushChunk({ sessionId: session.id, delta: '', done: true, error: result.error })
    return { ok: false, session, error: result.error }
  }
}

export const aiChatService = new AiChatService()
