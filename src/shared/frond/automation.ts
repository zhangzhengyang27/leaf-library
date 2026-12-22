/**
 * Leaf × Frond · Automations 数据形状（定时任务 / 简报）
 *
 * 动作面只保留无人值守时说得通的几类；`plugin` 动作仅限 owner 为 `plugin:<id>`
 * 的任务使用，防止用户 JSON 编辑器冒充插件。
 */
export type DigestTemplate = 'morning' | 'evening' | 'weekly' | 'custom'
export type DigestSource = 'calendar' | 'reminders' | 'focus' | 'notes'
export type DigestOutput = 'notification' | 'note'

export interface AIDigestAction {
  type: 'aiDigest'
  template: DigestTemplate
  sources: DigestSource[]
  prompt?: string
  output: DigestOutput
  /** 缺省 false：完全本地渲染；true 才把上下文交给当前 AI Provider */
  useAI?: boolean
}

export type AutomationAction =
  | { type: 'ai'; prompt: string }
  | AIDigestAction
  | { type: 'plugin'; cmd: string; arguments?: Record<string, string> }
  | { type: 'copyText'; text: string }
  | { type: 'openUrl'; url: string }
  | { type: 'app'; path: string }
  | { type: 'system'; cmdId: string }

export const AUTOMATION_ACTION_TYPES = [
  'ai',
  'aiDigest',
  'copyText',
  'openUrl',
  'app',
  'system',
  'plugin'
] as const

export const DIGEST_TEMPLATES: DigestTemplate[] = ['morning', 'evening', 'weekly', 'custom']
export const DIGEST_SOURCES: DigestSource[] = ['calendar', 'reminders', 'focus', 'notes']

export interface DigestEvent {
  title: string
  startMs: number
  endMs: number
  allDay: boolean
}
export interface DigestReminder {
  title: string
  dueAt?: number | null
  remindAt?: number | null
  completed: boolean
}
export interface DigestFocus {
  today?: number
  week?: number
  month?: number
}
export interface DigestNote {
  id: string
  title: string
  updatedAt: number
}
export interface DigestRunSource {
  source: DigestSource
  count: number
}
export interface DigestRunSummary {
  title: string
  generatedAt: number
  output: DigestOutput
  sources: DigestRunSource[]
  noteId?: string
}
export interface DigestContext {
  generatedAt: number
  range: { from: number; to: number }
  calendar: DigestEvent[]
  reminders: DigestReminder[]
  focus: DigestFocus | null
  notes: DigestNote[]
  warnings: string[]
}

export type AutomationOwner = string

export function ownerPluginId(owner: AutomationOwner | undefined): string | null {
  return owner && owner.startsWith('plugin:') ? owner.slice('plugin:'.length) : null
}

export interface AutomationTask {
  id: string
  label: string
  /** 标准 5 字段 cron（本机本地时间） */
  cron: string
  enabled: boolean
  action: AutomationAction
  owner?: AutomationOwner
  lastFiredAt: number | null
  lastOk: boolean | null
  lastError?: string
}

export interface AutomationTaskView extends AutomationTask {
  cronValid: boolean
  cronError?: string
}

export const MAX_AUTOMATION_TASKS = 20
export const AUTOMATION_ID_MAX = 32
export const MAX_AUTOMATION_TASKS_PER_PLUGIN = 3
export const AUTOMATION_MAX_FIRES_PER_DAY = 96
