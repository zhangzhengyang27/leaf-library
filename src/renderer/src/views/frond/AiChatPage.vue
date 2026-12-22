<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  NButton,
  NInput,
  NPopconfirm,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NSpin,
  NTag
} from 'naive-ui'
import FrondPageLayout from '@components/frond/FrondPageLayout.vue'
import { useToast } from '@composables/useToast'
import { renderMarkdown } from '@renderer/utils/markdownPreview'
import type {
  AiAgentEvent,
  AiChatActionDef,
  AiChatMessage,
  AiChatSession,
  AiContextKind,
  AiContextSnapshot,
  AiStreamChunk,
  AiToolInfo
} from '@shared/frond/aiChat'

type PageMode = 'chat' | 'agent'

interface AgentStep {
  callId: string
  tool: string
  args: string
  requiresApproval: boolean
  status: 'running' | 'awaiting' | 'ok' | 'failed' | 'rejected'
  result?: string
}

interface AiChatStatusView {
  configured: boolean
  provider?: string
  model?: string
  local?: boolean
  error?: string
  tools: number
  actions: AiChatActionDef[]
}

const router = useRouter()
const toast = useToast()

const mode = ref<PageMode>('chat')
const status = ref<AiChatStatusView>({
  configured: false,
  tools: 0,
  actions: []
})
const statusLoaded = ref(false)

// ── 会话 ──
const sessions = ref<AiChatSession[]>([])
const currentSession = ref<AiChatSession | null>(null)
const streamingSessionId = ref<string | null>(null)
const stopping = ref(false)
const input = ref('')
const activeAction = ref<string | null>(null)
const contextKind = ref<AiContextKind>('none')
const contextPreview = ref<AiContextSnapshot | null>(null)
const contextLoading = ref(false)
const messagesEl = ref<HTMLElement | null>(null)

const contextOptions = [
  { label: '无上下文', value: 'none' },
  { label: '剪贴板文本', value: 'clipboard' },
  { label: '最近一条笔记', value: 'note' },
  { label: '前台窗口（仅 macOS）', value: 'frontmost' }
]

const isStreaming = computed(() => streamingSessionId.value !== null)
const currentMessages = computed<AiChatMessage[]>(() => currentSession.value?.messages ?? [])
const activeActionDef = computed<AiChatActionDef | undefined>(() =>
  status.value.actions.find((a) => a.id === activeAction.value)
)

// ── Agent ──
const agentTools = ref<AiToolInfo[]>([])
const agentTaskId = ref<string | null>(null)
const agentRunning = ref(false)
const agentStopping = ref(false)
const agentPlan = ref('')
const agentAnswer = ref('')
const agentError = ref('')
const agentSteps = ref<AgentStep[]>([])
const pendingApproval = ref<{ callId: string; tool: string; args: string } | null>(null)

let offStream: (() => void) | null = null
let offAgent: (() => void) | null = null
let renderTimer: ReturnType<typeof setTimeout> | null = null

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function loadStatus(): Promise<void> {
  try {
    status.value = await window.api.frond.aiChat.status()
  } catch (err) {
    status.value = { configured: false, tools: 0, actions: [], error: errorText(err) }
  } finally {
    statusLoaded.value = true
  }
}

async function loadSessions(): Promise<void> {
  try {
    sessions.value = await window.api.frond.aiChat.listSessions()
    if (currentSession.value && !sessions.value.some((s) => s.id === currentSession.value?.id)) {
      currentSession.value = sessions.value[0] ?? null
    }
  } catch (err) {
    toast.error('会话列表加载失败', { description: errorText(err) })
  }
}

async function startNewChat(): Promise<void> {
  if (isStreaming.value) await stopStreaming()
  try {
    const created = await window.api.frond.aiChat.createSession()
    currentSession.value = created
    activeAction.value = null
    await loadSessions()
  } catch (err) {
    toast.error('新建对话失败', { description: errorText(err) })
  }
}

async function selectSession(id: string): Promise<void> {
  if (id === currentSession.value?.id) return
  if (isStreaming.value) await stopStreaming()
  try {
    const session = await window.api.frond.aiChat.getSession(id)
    if (session) {
      currentSession.value = session
      activeAction.value = null
    }
  } catch (err) {
    toast.error('打开会话失败', { description: errorText(err) })
  }
}

async function deleteSession(id: string): Promise<void> {
  try {
    if (streamingSessionId.value === id) await stopStreaming()
    await window.api.frond.aiChat.deleteSession(id)
    await loadSessions()
    if (!currentSession.value) await startNewChat()
  } catch (err) {
    toast.error('删除会话失败', { description: errorText(err) })
  }
}

async function clearAllSessions(): Promise<void> {
  try {
    if (isStreaming.value) await stopStreaming()
    await window.api.frond.aiChat.clearSessions()
    sessions.value = []
    await startNewChat()
  } catch (err) {
    toast.error('清空会话失败', { description: errorText(err) })
  }
}

function scrollToBottom(): void {
  nextTick(() => {
    const el = messagesEl.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(
  () => [
    currentMessages.value.length,
    currentMessages.value.map((m) => m.content.length).join(',')
  ],
  () => scrollToBottom()
)

function onStreamChunk(chunk: AiStreamChunk): void {
  const sid = streamingSessionId.value
  if (!sid || chunk.sessionId !== sid) return
  const session = currentSession.value
  if (!session || session.id !== sid) return
  const last = session.messages[session.messages.length - 1]
  if (chunk.delta && last && last.role === 'assistant' && last.streaming) {
    last.content += chunk.delta
  }
  if (chunk.error && last && last.role === 'assistant') {
    last.error = chunk.error
  }
}

async function refreshContextPreview(): Promise<void> {
  if (contextKind.value === 'none') {
    contextPreview.value = null
    return
  }
  contextLoading.value = true
  try {
    contextPreview.value = await window.api.frond.aiChat.collectContext(contextKind.value)
  } catch (err) {
    contextPreview.value = {
      kind: contextKind.value,
      label: '上下文',
      text: '',
      error: errorText(err)
    }
  } finally {
    contextLoading.value = false
  }
}

watch(contextKind, () => void refreshContextPreview())

function clearAction(): void {
  activeAction.value = null
}

function chooseAction(action: AiChatActionDef): void {
  activeAction.value = activeAction.value === action.id ? null : action.id
  if (activeAction.value && mode.value === 'agent') mode.value = 'chat'
  if (activeAction.value) {
    toast.info(`已选择「${action.label}」`, {
      description: '输入正文后发送；若留空且有可用上下文，将直接处理上下文内容'
    })
  }
}

function onComposerKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  e.preventDefault()
  if (mode.value === 'chat') {
    if (!isStreaming.value) void sendChat()
  } else if (!agentRunning.value) {
    void startAgent()
  }
}

async function sendChat(): Promise<void> {
  if (!status.value.configured) {
    toast.warning('尚未配置可用的文本 AI 服务', { description: status.value.error })
    return
  }
  if (isStreaming.value) return
  const message = input.value.trim()
  const actionId = activeAction.value ?? undefined
  if (!message && !actionId) {
    toast.warning('请输入消息内容')
    return
  }
  let session = currentSession.value
  if (!session) {
    session = await window.api.frond.aiChat.createSession()
    currentSession.value = session
  }
  const sid = session.id
  const display = actionId
    ? `${activeActionDef.value?.label ?? '动作'}：${message || `（基于${contextPreview.value?.label ?? '上下文'}）`}`
    : message
  const now = Date.now()
  session.messages.push({
    id: `local_${now}`,
    role: 'user',
    content: display,
    createdAt: now,
    ...(contextKind.value !== 'none' && contextPreview.value?.text
      ? { contextLabel: contextPreview.value.label }
      : {})
  })
  session.messages.push({
    id: `local_a_${now}`,
    role: 'assistant',
    content: '',
    createdAt: now,
    streaming: true
  })
  input.value = ''
  activeAction.value = null
  streamingSessionId.value = sid
  stopping.value = false
  scrollToBottom()
  try {
    const result = await window.api.frond.aiChat.send({
      sessionId: sid,
      message,
      actionId,
      contextKind: contextKind.value,
      ...(contextKind.value === 'note' && contextPreview.value?.kind === 'note'
        ? { contextText: undefined }
        : {})
    })
    if (currentSession.value?.id === sid) {
      currentSession.value = result.session
    } else {
      const idx = sessions.value.findIndex((s) => s.id === sid)
      if (idx >= 0) sessions.value[idx] = result.session
    }
    if (!result.ok && result.error) {
      toast.error('AI 响应失败', { description: result.error })
    }
  } catch (err) {
    const msg = errorText(err)
    const target = currentSession.value?.id === sid ? currentSession.value : null
    const last = target?.messages[target.messages.length - 1]
    if (last && last.role === 'assistant') {
      last.streaming = false
      last.error = msg
    }
    toast.error('AI 响应失败', { description: msg })
  } finally {
    if (streamingSessionId.value === sid) {
      streamingSessionId.value = null
      stopping.value = false
    }
    if (currentSession.value?.id === sid) {
      const last = currentSession.value.messages[currentSession.value.messages.length - 1]
      if (last?.role === 'assistant') last.streaming = false
    }
    void loadSessions()
  }
}

async function stopStreaming(): Promise<void> {
  const sid = streamingSessionId.value
  if (!sid) return
  stopping.value = true
  try {
    await window.api.frond.aiChat.stop(sid)
  } catch {
    stopping.value = false
  }
}

// ── Agent 控制 ──
function resetAgentTask(): void {
  agentTaskId.value = null
  agentRunning.value = false
  agentStopping.value = false
  agentPlan.value = ''
  agentAnswer.value = ''
  agentError.value = ''
  agentSteps.value = []
  pendingApproval.value = null
}

function onAgentEvent(ev: AiAgentEvent): void {
  if (!agentTaskId.value || ev.taskId !== agentTaskId.value) return
  if (ev.type === 'planning') {
    if (typeof ev.message === 'string') agentPlan.value = ev.message
    return
  }
  if (ev.type === 'message_delta') {
    if (ev.delta) agentAnswer.value += ev.delta
    return
  }
  if (ev.type === 'tool_call') {
    if (!ev.callId || !ev.tool) return
    const existing = agentSteps.value.find((s) => s.callId === ev.callId)
    if (existing) {
      existing.args = ev.args ?? existing.args
      existing.requiresApproval = ev.requiresApproval === true
    } else {
      agentSteps.value.push({
        callId: ev.callId,
        tool: ev.tool,
        args: ev.args ?? '{}',
        requiresApproval: ev.requiresApproval === true,
        status: ev.requiresApproval ? 'awaiting' : 'running'
      })
    }
    return
  }
  if (ev.type === 'awaiting_approval') {
    if (!ev.callId || !ev.tool) return
    pendingApproval.value = { callId: ev.callId, tool: ev.tool, args: ev.args ?? '{}' }
    const step = agentSteps.value.find((s) => s.callId === ev.callId)
    if (step) step.status = 'awaiting'
    return
  }
  if (ev.type === 'tool_result') {
    const step = agentSteps.value.find((s) => s.callId === ev.callId)
    if (step) {
      step.result = ev.result ?? ''
      step.status = ev.decided === 'reject' ? 'rejected' : ev.ok ? 'ok' : 'failed'
    }
    if (pendingApproval.value && pendingApproval.value.callId === ev.callId) {
      pendingApproval.value = null
    }
    return
  }
  if (ev.type === 'done') {
    agentRunning.value = false
    agentStopping.value = false
    agentPlan.value = ''
    pendingApproval.value = null
    if (!agentAnswer.value && ev.message) agentAnswer.value = ev.message
    return
  }
  if (ev.type === 'error') {
    agentRunning.value = false
    agentStopping.value = false
    agentPlan.value = ''
    pendingApproval.value = null
    agentError.value = ev.error || 'Agent 运行失败'
  }
}

async function startAgent(): Promise<void> {
  if (!status.value.configured) {
    toast.warning('尚未配置可用的文本 AI 服务', { description: status.value.error })
    return
  }
  if (agentRunning.value) return
  const prompt = input.value.trim()
  if (!prompt) {
    toast.warning('请输入要交给 Agent 的任务')
    return
  }
  let contextText = ''
  if (contextKind.value !== 'none') {
    const snapshot = await window.api.frond.aiChat.collectContext(contextKind.value)
    if (snapshot.error) {
      toast.warning('上下文不可用', { description: snapshot.error })
      return
    }
    contextText = snapshot.text
  }
  const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  resetAgentTask()
  agentTaskId.value = taskId
  agentRunning.value = true
  agentPlan.value = '正在分析任务…'
  input.value = ''
  try {
    const res = await window.api.frond.aiChat.agentStart({ taskId, prompt, contextText })
    if (!res.ok) {
      agentRunning.value = false
      agentPlan.value = ''
      agentError.value = res.error ?? '启动 Agent 失败'
    }
  } catch (err) {
    agentRunning.value = false
    agentPlan.value = ''
    agentError.value = errorText(err)
  }
}

async function stopAgent(): Promise<void> {
  if (!agentTaskId.value || !agentRunning.value) return
  agentStopping.value = true
  try {
    await window.api.frond.aiChat.agentStop(agentTaskId.value)
  } catch {
    agentStopping.value = false
  }
}

async function decideApproval(decision: 'once' | 'reject'): Promise<void> {
  const pending = pendingApproval.value
  if (!pending || !agentTaskId.value) return
  const step = agentSteps.value.find((s) => s.callId === pending.callId)
  if (step) step.status = decision === 'once' ? 'running' : 'awaiting'
  pendingApproval.value = null
  try {
    await window.api.frond.aiChat.agentApprove({
      taskId: agentTaskId.value,
      callId: pending.callId,
      decision
    })
  } catch (err) {
    toast.error('审批提交失败', { description: errorText(err) })
  }
}

function prettyArgs(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

function renderAssistantHtml(content: string): string {
  return renderMarkdown(content)
}

function stepStatusLabel(status: AgentStep['status']): string {
  if (status === 'running') return '执行中'
  if (status === 'awaiting') return '等待批准'
  if (status === 'ok') return '成功'
  if (status === 'rejected') return '已拒绝'
  return '失败'
}

function stepStatusType(status: AgentStep['status']): 'default' | 'warning' | 'success' | 'error' {
  if (status === 'awaiting') return 'warning'
  if (status === 'ok') return 'success'
  if (status === 'rejected' || status === 'failed') return 'error'
  return 'default'
}

function goAiSettings(): void {
  void router.push({ path: '/settings', query: { tab: 'ai' } })
}

function selectMode(next: PageMode): void {
  if (next === 'chat' && agentRunning.value) {
    toast.warning('Agent 仍在运行，请先停止任务')
    return
  }
  mode.value = next
}

onMounted(async () => {
  offStream = window.api.frond.aiChat.onStream(onStreamChunk)
  offAgent = window.api.frond.aiChat.onAgentEvent(onAgentEvent)
  await Promise.all([
    loadStatus(),
    loadSessions().then(async () => {
      if (!currentSession.value) {
        if (sessions.value.length > 0) currentSession.value = sessions.value[0]!
        else await startNewChat()
      }
    })
  ])
  try {
    agentTools.value = await window.api.frond.aiChat.agentTools()
  } catch {
    agentTools.value = []
  }
})

onBeforeUnmount(() => {
  offStream?.()
  offAgent?.()
  offStream = null
  offAgent = null
  if (streamingSessionId.value) void window.api.frond.aiChat.stop(streamingSessionId.value)
  if (agentTaskId.value && agentRunning.value)
    void window.api.frond.aiChat.agentStop(agentTaskId.value)
  if (renderTimer) clearTimeout(renderTimer)
})
</script>

<template>
  <FrondPageLayout
    title="AI 对话"
    subtitle="多轮对话 · 上下文动作 · Agent 工具与逐次审批"
    icon="ic-ai"
  >
    <template #actions>
      <NTag v-if="status.configured" size="small" :bordered="false" type="success">
        {{ status.provider }} · {{ status.model }}
        <template v-if="status.local"> · 本地</template>
      </NTag>
      <NTag v-else-if="statusLoaded" size="small" :bordered="false" type="warning"
        >未配置文本模型</NTag
      >
      <NRadioGroup :value="mode" size="small" @update:value="(v: PageMode) => selectMode(v)">
        <NRadioButton value="chat">对话</NRadioButton>
        <NRadioButton value="agent">Agent</NRadioButton>
      </NRadioGroup>
      <NButton size="small" quaternary @click="goAiSettings">AI 设置</NButton>
    </template>

    <div class="ai-page flex h-full min-h-0">
      <!-- 会话侧栏 -->
      <aside
        v-if="mode === 'chat'"
        class="flex w-[228px] shrink-0 flex-col border-r border-line-subtle bg-surface-1"
      >
        <div class="px-3 pb-2 pt-3">
          <NButton block size="small" type="primary" secondary @click="startNewChat">
            ＋ 新对话
          </NButton>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          <div v-if="sessions.length === 0" class="px-2 py-6 text-center text-xs text-fg-muted">
            还没有对话
          </div>
          <div
            v-for="s in sessions"
            :key="s.id"
            class="ai-session group mb-1 flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-2"
            :class="{ 'ai-session-active': s.id === currentSession?.id }"
            @click="selectSession(s.id)"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate text-xs font-medium text-fg-primary">{{ s.title }}</div>
              <div class="mt-0.5 truncate text-2xs text-fg-muted">
                {{ s.messages.length }} 条消息
              </div>
            </div>
            <NButton
              size="tiny"
              quaternary
              class="ai-session-del shrink-0"
              aria-label="删除会话"
              @click.stop="deleteSession(s.id)"
            >
              ×
            </NButton>
          </div>
        </div>
        <div class="border-t border-line-subtle px-3 py-2">
          <NPopconfirm @positive-click="clearAllSessions">
            <template #trigger>
              <NButton size="tiny" quaternary block :disabled="sessions.length === 0">
                清空全部对话
              </NButton>
            </template>
            确定清空所有本地对话记录？此操作不可恢复。
          </NPopconfirm>
        </div>
      </aside>

      <!-- 主区域 -->
      <div class="flex min-w-0 flex-1 flex-col">
        <!-- 未配置提示 -->
        <div
          v-if="statusLoaded && !status.configured"
          class="ai-banner mx-5 mt-4 flex items-center gap-3 rounded-xl px-4 py-3"
        >
          <div class="min-w-0 flex-1">
            <div class="text-xs font-semibold text-fg-primary">还没有可用的文本 AI 服务</div>
            <div class="mt-0.5 text-2xs text-fg-secondary">
              {{
                status.error ||
                '请先到 设置 › AI 中配置 Provider、端点与 Key（支持 DeepSeek / OpenAI / Ollama / LM Studio）。'
              }}
            </div>
          </div>
          <NButton size="small" type="primary" @click="goAiSettings">去配置</NButton>
        </div>

        <!-- 对话模式 -->
        <template v-if="mode === 'chat'">
          <div ref="messagesEl" class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <div class="mx-auto flex w-full max-w-[780px] flex-col gap-4">
              <div
                v-if="currentMessages.length === 0"
                class="ai-empty mx-auto mt-8 w-full max-w-[620px] text-center"
              >
                <div
                  class="ai-empty-badge mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl text-lg font-semibold"
                >
                  AI
                </div>
                <h2 class="text-base font-semibold text-fg-primary">有什么可以帮你？</h2>
                <p class="mx-auto mt-1 max-w-[460px] text-xs leading-relaxed text-fg-secondary">
                  支持多轮流式对话、会话历史、停止生成与上下文动作；切换到「Agent」可让 AI
                  查询笔记/片段/提醒，并在写入前逐次请你批准。
                </p>
                <div class="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <button
                    v-for="a in status.actions"
                    :key="a.id"
                    type="button"
                    class="ai-action-card rounded-xl px-3 py-2.5 text-left"
                    @click="chooseAction(a)"
                  >
                    <div class="text-xs font-medium text-fg-primary">{{ a.label }}</div>
                    <div class="mt-0.5 text-2xs text-fg-muted">{{ a.description }}</div>
                  </button>
                </div>
              </div>

              <template v-for="m in currentMessages" :key="m.id">
                <!-- 用户消息 -->
                <div v-if="m.role === 'user'" class="flex justify-end">
                  <div
                    class="ai-user-bubble max-w-[82%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed"
                  >
                    <div v-if="m.contextLabel" class="mb-1 text-2xs opacity-80">
                      引用上下文：{{ m.contextLabel }}
                    </div>
                    {{ m.content }}
                  </div>
                </div>
                <!-- 助手消息 -->
                <div v-else-if="m.role === 'assistant'" class="flex items-start gap-3">
                  <div
                    class="ai-avatar mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg text-2xs font-semibold"
                  >
                    AI
                  </div>
                  <div class="min-w-0 flex-1">
                    <!-- eslint-disable vue/no-v-html -- renderAssistantHtml 内部经 DOMPurify 白名单清洗 -->
                    <div
                      v-if="m.content"
                      class="ai-md break-words text-[13px] leading-relaxed text-fg-primary"
                      v-html="renderAssistantHtml(m.content)"
                    />
                    <!-- eslint-enable vue/no-v-html -->
                    <div v-if="m.streaming && !m.content" class="ai-typing text-xs text-fg-muted">
                      正在思考…
                    </div>
                    <span v-if="m.streaming && m.content" class="ai-cursor" />
                    <div v-if="m.error" class="ai-error mt-2 rounded-lg px-3 py-2 text-xs">
                      生成失败：{{ m.error }}
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </template>

        <!-- Agent 模式 -->
        <template v-else>
          <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <div class="mx-auto flex w-full max-w-[820px] flex-col gap-3">
              <div class="ai-card rounded-xl px-4 py-3">
                <div class="text-xs font-semibold text-fg-primary">Agent 工具循环</div>
                <p class="mt-1 text-2xs leading-relaxed text-fg-secondary">
                  最多 8 轮推理 / 12
                  次工具调用。只读查询自动执行；创建笔记、创建提醒与读取剪贴板会暂停并请求你的批准，拒绝后不会执行。审批
                  2 分钟未处理视为拒绝。
                </p>
                <div class="mt-2 flex flex-wrap gap-1.5">
                  <NTag
                    v-for="t in agentTools"
                    :key="t.name"
                    size="tiny"
                    :bordered="false"
                    :type="t.requiresApproval ? 'warning' : 'default'"
                  >
                    {{ t.name }}{{ t.requiresApproval ? ' · 需审批' : '' }}
                  </NTag>
                </div>
              </div>

              <div v-if="agentTaskId" class="ai-card rounded-xl px-4 py-3">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-semibold text-fg-primary">当前任务</span>
                  <NTag v-if="agentRunning" size="tiny" :bordered="false" type="info">
                    {{ agentPlan || '运行中' }}
                  </NTag>
                  <NTag v-else-if="agentError" size="tiny" :bordered="false" type="error"
                    >失败</NTag
                  >
                  <NTag v-else size="tiny" :bordered="false" type="success">已完成</NTag>
                </div>

                <div v-if="agentSteps.length > 0" class="mt-3 flex flex-col gap-2">
                  <div
                    v-for="(step, idx) in agentSteps"
                    :key="step.callId"
                    class="ai-step rounded-lg px-3 py-2"
                  >
                    <div class="flex items-center gap-2">
                      <span class="text-2xs font-semibold text-fg-muted">{{ idx + 1 }}</span>
                      <span class="font-mono text-xs font-medium text-fg-primary">{{
                        step.tool
                      }}</span>
                      <NTag size="tiny" :bordered="false" :type="stepStatusType(step.status)">
                        {{ stepStatusLabel(step.status) }}
                      </NTag>
                      <span
                        v-if="step.requiresApproval && step.status === 'awaiting'"
                        class="text-2xs text-fg-muted"
                      >
                        等待你的决定
                      </span>
                    </div>
                    <pre class="ai-pre mt-1.5 overflow-x-auto rounded-md px-2.5 py-1.5 text-2xs">{{
                      prettyArgs(step.args)
                    }}</pre>
                    <pre
                      v-if="step.result"
                      class="ai-pre mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md px-2.5 py-1.5 text-2xs"
                      >{{ step.result }}</pre>
                  </div>
                </div>

                <!-- 审批面板 -->
                <div v-if="pendingApproval" class="ai-approval mt-3 rounded-xl px-3.5 py-3">
                  <div class="text-xs font-semibold">需要你的批准</div>
                  <div class="mt-1 text-2xs">
                    工具
                    <span class="font-mono font-semibold">{{ pendingApproval.tool }}</span>
                    请求执行，参数如下：
                  </div>
                  <pre
                    class="ai-pre mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md px-2.5 py-2 text-2xs"
                    >{{ prettyArgs(pendingApproval.args) }}</pre>
                  <div class="mt-2.5 flex gap-2">
                    <NButton size="small" type="primary" @click="decideApproval('once')"
                      >允许一次</NButton
                    >
                    <NButton size="small" type="error" secondary @click="decideApproval('reject')"
                      >拒绝</NButton
                    >
                  </div>
                </div>

                <div v-if="agentError" class="ai-error mt-3 rounded-lg px-3 py-2 text-xs">
                  {{ agentError }}
                </div>
                <div v-if="agentAnswer" class="mt-3 border-t border-line-subtle pt-3">
                  <!-- eslint-disable vue/no-v-html -- renderAssistantHtml 内部经 DOMPurify 白名单清洗 -->
                  <div
                    class="ai-md break-words text-[13px] leading-relaxed text-fg-primary"
                    v-html="renderAssistantHtml(agentAnswer)"
                  />
                  <!-- eslint-enable vue/no-v-html -->
                </div>
              </div>

              <div v-else class="ai-empty rounded-xl px-6 py-10 text-center">
                <div class="text-sm font-semibold text-fg-primary">让 Agent 帮你完成多步任务</div>
                <p class="mx-auto mt-1 max-w-[520px] text-xs leading-relaxed text-fg-secondary">
                  例如：「查看我最近的笔记并帮我总结要点」「创建一个提醒：今晚 8
                  点提交周报」「搜索代码片段里关于 fetch 的内容」。涉及写入的操作会先向你确认。
                </p>
              </div>
            </div>
          </div>
        </template>

        <!-- 输入区 -->
        <div class="shrink-0 border-t border-line-subtle bg-surface-0 px-6 py-3">
          <div class="mx-auto w-full" :class="mode === 'chat' ? 'max-w-[780px]' : 'max-w-[820px]'">
            <!-- 快捷动作（仅对话） -->
            <div v-if="mode === 'chat'" class="mb-2 flex flex-wrap items-center gap-1.5">
              <span class="text-2xs text-fg-muted">快捷动作</span>
              <button
                v-for="a in status.actions"
                :key="a.id"
                type="button"
                class="ai-chip rounded-full px-2.5 py-1 text-2xs"
                :class="{ 'ai-chip-active': activeAction === a.id }"
                @click="chooseAction(a)"
              >
                {{ a.label }}
              </button>
              <NTag
                v-if="activeActionDef"
                size="tiny"
                closable
                :bordered="false"
                type="info"
                @close="clearAction"
              >
                已选：{{ activeActionDef.label }}
              </NTag>
            </div>

            <!-- 上下文 -->
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <span class="text-2xs text-fg-muted">上下文</span>
              <NSelect
                v-model:value="contextKind"
                size="tiny"
                class="w-[168px]"
                :options="contextOptions"
              />
              <NSpin v-if="contextLoading" :size="12" />
              <span v-else-if="contextPreview?.error" class="ai-context-error text-2xs">
                {{ contextPreview.label }}：{{ contextPreview.error }}
              </span>
              <span
                v-else-if="contextPreview?.text"
                class="min-w-0 flex-1 truncate text-2xs text-fg-muted"
              >
                {{ contextPreview.label }}：{{
                  contextPreview.text.replace(/\s+/g, ' ').slice(0, 90)
                }}
              </span>
              <span v-else-if="contextKind !== 'none'" class="text-2xs text-fg-muted"
                >发送时读取当前内容</span
              >
            </div>

            <NInput
              v-model:value="input"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 6 }"
              :placeholder="
                mode === 'chat'
                  ? activeActionDef
                    ? `输入要${activeActionDef.label}的正文（Shift+Enter 换行）`
                    : '输入消息，Enter 发送，Shift+Enter 换行'
                  : '描述要交给 Agent 的任务，Enter 开始执行，Shift+Enter 换行'
              "
              :disabled="mode === 'chat' ? isStreaming : agentRunning"
              @keydown="onComposerKeydown"
            />
            <div class="mt-2 flex items-center gap-2">
              <span class="min-w-0 flex-1 truncate text-2xs text-fg-muted">
                <template v-if="mode === 'chat'">
                  {{
                    isStreaming
                      ? stopping
                        ? '正在停止…'
                        : '正在生成回复…'
                      : '对话保存在本地；模型请求走 设置 › AI 的文本 Provider'
                  }}
                </template>
                <template v-else>
                  {{ agentRunning ? 'Agent 运行中…' : '只读工具自动执行，写操作需逐次审批' }}
                </template>
              </span>
              <template v-if="mode === 'chat'">
                <NButton
                  v-if="isStreaming"
                  size="small"
                  type="error"
                  secondary
                  :loading="stopping"
                  @click="stopStreaming"
                >
                  停止生成
                </NButton>
                <NButton
                  v-else
                  size="small"
                  type="primary"
                  :disabled="!status.configured"
                  @click="sendChat"
                >
                  发送
                </NButton>
              </template>
              <template v-else>
                <NButton
                  v-if="agentRunning"
                  size="small"
                  type="error"
                  secondary
                  :loading="agentStopping"
                  @click="stopAgent"
                >
                  停止任务
                </NButton>
                <NButton
                  v-else
                  size="small"
                  type="primary"
                  :disabled="!status.configured"
                  @click="startAgent"
                >
                  执行任务
                </NButton>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>
  </FrondPageLayout>
</template>

<style scoped>
.ai-page {
  color: var(--text-primary);
}
.ai-session {
  transition: background-color 0.15s ease;
}
.ai-session:hover {
  background: var(--surface-hover);
}
.ai-session-active {
  background: color-mix(in srgb, var(--brand-500) 12%, transparent);
}
.ai-session-del {
  opacity: 0;
  transition: opacity 0.15s ease;
}
.ai-session:hover .ai-session-del,
.ai-session-active .ai-session-del {
  opacity: 0.8;
}
.ai-banner {
  border: 1px solid color-mix(in srgb, var(--brand-500) 28%, transparent);
  background: color-mix(in srgb, var(--brand-500) 8%, var(--surface-1));
}
.ai-empty-badge,
.ai-avatar {
  background: color-mix(in srgb, var(--brand-500) 14%, transparent);
  color: var(--text-brand);
}
.ai-action-card {
  border: 1px solid var(--border-subtle);
  background: var(--surface-1);
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}
.ai-action-card:hover {
  border-color: color-mix(in srgb, var(--brand-500) 40%, transparent);
  background: color-mix(in srgb, var(--brand-500) 6%, var(--surface-1));
}
.ai-user-bubble {
  background: color-mix(in srgb, var(--brand-500) 14%, var(--surface-1));
  color: var(--text-primary);
  border: 1px solid color-mix(in srgb, var(--brand-500) 20%, transparent);
}
.ai-card {
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
}
.ai-step {
  background: var(--surface-0);
  border: 1px solid var(--border-subtle);
}
.ai-pre {
  background: var(--surface-0);
  color: var(--text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.ai-approval {
  border: 1px solid color-mix(in srgb, var(--color-warning) 45%, transparent);
  background: color-mix(in srgb, var(--color-warning) 10%, var(--surface-1));
}
.ai-error {
  background: color-mix(in srgb, var(--text-danger) 8%, var(--surface-1));
  border: 1px solid color-mix(in srgb, var(--text-danger) 28%, transparent);
  color: var(--text-danger);
}
.ai-context-error {
  color: var(--text-danger);
}
.ai-chip {
  border: 1px solid var(--border-subtle);
  background: var(--surface-1);
  color: var(--text-secondary);
  transition:
    border-color 0.15s ease,
    color 0.15s ease,
    background-color 0.15s ease;
}
.ai-chip:hover {
  border-color: color-mix(in srgb, var(--brand-500) 40%, transparent);
  color: var(--text-primary);
}
.ai-chip-active {
  border-color: color-mix(in srgb, var(--brand-500) 50%, transparent);
  background: color-mix(in srgb, var(--brand-500) 12%, var(--surface-1));
  color: var(--text-brand);
}
.ai-typing {
  animation: ai-pulse 1.4s ease-in-out infinite;
}
.ai-cursor {
  display: inline-block;
  width: 2px;
  height: 13px;
  margin-left: 2px;
  vertical-align: -2px;
  background: var(--brand-500);
  animation: ai-blink 1s step-end infinite;
}
@keyframes ai-pulse {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 1;
  }
}
@keyframes ai-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0;
  }
}
.ai-md :deep(p) {
  margin: 0.35em 0;
}
.ai-md :deep(ul),
.ai-md :deep(ol) {
  margin: 0.35em 0;
  padding-left: 1.3em;
}
.ai-md :deep(ul) {
  list-style: disc;
}
.ai-md :deep(ol) {
  list-style: decimal;
}
.ai-md :deep(li) {
  margin: 0.15em 0;
}
.ai-md :deep(code) {
  padding: 0.1em 0.35em;
  border-radius: 4px;
  background: var(--surface-hover);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.92em;
}
.ai-md :deep(pre) {
  margin: 0.5em 0;
  padding: 0.65em 0.8em;
  border-radius: 8px;
  overflow-x: auto;
  background: var(--surface-0);
  border: 1px solid var(--border-subtle);
}
.ai-md :deep(pre code) {
  padding: 0;
  background: transparent;
}
.ai-md :deep(blockquote) {
  margin: 0.4em 0;
  padding-left: 0.8em;
  border-left: 2px solid var(--border-default);
  color: var(--text-secondary);
}
.ai-md :deep(a) {
  color: var(--text-brand);
  text-decoration: underline;
}
.ai-md :deep(h1),
.ai-md :deep(h2),
.ai-md :deep(h3) {
  margin: 0.6em 0 0.3em;
  font-weight: 600;
}
.ai-md :deep(table) {
  border-collapse: collapse;
  margin: 0.5em 0;
  font-size: 12px;
}
.ai-md :deep(th),
.ai-md :deep(td) {
  border: 1px solid var(--border-subtle);
  padding: 0.25em 0.5em;
}
</style>
