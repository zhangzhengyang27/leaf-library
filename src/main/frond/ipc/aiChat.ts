import { safeHandle } from '../../ipc/utils'
import type {
  AiAgentApproveRequest,
  AiAgentStartRequest,
  AiContextKind
} from '../../../shared/frond/aiChat'
import { aiAgentService } from '../services/AiAgentService'
import { aiChatService, type AiChatSendRequest } from '../services/AiChatService'

const VALID_CONTEXT_KINDS = new Set<AiContextKind>([
  'none',
  'text',
  'clipboard',
  'note',
  'frontmost'
])

export function registerFrondAiChatIpcHandlers(): void {
  safeHandle('frond:aiChat:status', () => aiChatService.getStatus())
  safeHandle('frond:aiChat:listSessions', () => aiChatService.listSessions())
  safeHandle('frond:aiChat:getSession', (_e, id: unknown) =>
    typeof id === 'string' ? aiChatService.getSession(id) : null
  )
  safeHandle('frond:aiChat:createSession', (_e, title?: unknown) =>
    aiChatService.createSession(typeof title === 'string' ? title : '新对话')
  )
  safeHandle('frond:aiChat:renameSession', (_e, id: unknown, title: unknown) =>
    typeof id === 'string' && typeof title === 'string'
      ? aiChatService.renameSession(id, title)
      : null
  )
  safeHandle('frond:aiChat:deleteSession', (_e, id: unknown) =>
    typeof id === 'string' ? aiChatService.deleteSession(id) : false
  )
  safeHandle('frond:aiChat:clearSessions', () => {
    aiChatService.clearSessions()
    return true
  })
  safeHandle('frond:aiChat:send', (e, req: unknown) => {
    const payload: AiChatSendRequest =
      req && typeof req === 'object' ? (req as AiChatSendRequest) : { message: '' }
    const kind = VALID_CONTEXT_KINDS.has(payload.contextKind as AiContextKind)
      ? (payload.contextKind as AiContextKind)
      : 'none'
    return aiChatService.send(e.sender, { ...payload, contextKind: kind })
  })
  safeHandle('frond:aiChat:stop', (_e, sessionId: unknown) =>
    typeof sessionId === 'string' ? aiChatService.stop(sessionId) : false
  )
  safeHandle('frond:aiChat:collectContext', (_e, kind: unknown, text?: unknown) => {
    const safeKind = VALID_CONTEXT_KINDS.has(kind as AiContextKind)
      ? (kind as AiContextKind)
      : 'none'
    return aiChatService.collectContext(safeKind, typeof text === 'string' ? text : '')
  })
  safeHandle('frond:aiChat:agentTools', () => aiAgentService.getTools())
  safeHandle('frond:aiChat:agentStart', (e, req: unknown) => {
    const payload =
      req && typeof req === 'object'
        ? (req as AiAgentStartRequest)
        : ({ taskId: '', prompt: '' } as AiAgentStartRequest)
    return aiAgentService.start(e.sender, payload)
  })
  safeHandle('frond:aiChat:agentApprove', (_e, req: unknown) =>
    req && typeof req === 'object' ? aiAgentService.approve(req as AiAgentApproveRequest) : false
  )
  safeHandle('frond:aiChat:agentStop', (_e, taskId: unknown) =>
    typeof taskId === 'string' ? aiAgentService.stop(taskId) : false
  )
}
