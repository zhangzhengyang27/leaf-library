/**
 * Leaf × Frond · AutomationService（定时任务存储、调度引擎与动作执行）
 *
 * 调度判据在 shared/frond/automationRules.ts（纯函数，单测覆盖）；本文件负责：
 * - 应用域偏好 `frond.automations.tasks` / `frond.automations.lastDigest` 读写
 * - 30s 心跳 + 手动 runNow
 * - 动作执行：ai / aiDigest / copyText / openUrl / app / system（脚本命令）/ plugin（后台 action 命令）
 */
import { clipboard, shell } from 'electron'
import { prefRepository } from '../db/repos/PrefRepository'
import { reminderRepository } from '../db/repos/ReminderRepository'
import { notesRepository } from '../db/repos/NotesRepository'
import { pomodoroRepository } from '../db/repos/PomodoroRepository'
import { log } from './LogService'
import { askAi } from './AIService'
import { calendarService } from './CalendarService'
import { runScriptCommand } from './ScriptCommandsService'
import { NotificationService, NotificationType } from '../../services/NotificationService'
import { collectDigestContext, digestAiPrompt, renderDigest } from './automation/digest'
import { runHeadlessPluginCommand } from '../windows/PluginWindowManager'
import {
  tick,
  mergeRunHistory,
  sanitizeTasks,
  planPluginTask,
  type PluginScheduleInput,
  type TickDeps
} from '@shared/frond/automationRules'
import { ownerPluginId } from '@shared/frond/automation'
import type {
  AIDigestAction,
  AutomationAction,
  AutomationTask,
  AutomationTaskView,
  DigestContext,
  DigestRunSummary,
  DigestSource
} from '@shared/frond/automation'
import { parseCron, cronError } from '@shared/frond/cron'

const PREF_KEY = 'frond.automations.tasks'
const LAST_DIGEST_KEY = 'frond.automations.lastDigest'
const TICK_MS = 30_000

export function readTasks(): AutomationTask[] {
  const raw = prefRepository.get(PREF_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed as AutomationTask[]
  } catch {
    return []
  }
}

export function writeTasks(tasks: AutomationTask[]): void {
  prefRepository.set(PREF_KEY, JSON.stringify(tasks))
}

export function taskViews(): AutomationTaskView[] {
  return readTasks().map((t) => {
    const spec = parseCron(t.cron)
    return {
      ...t,
      cronValid: !!spec,
      ...(spec ? {} : { cronError: cronError(t.cron) ?? '不合法' })
    }
  })
}

export function saveTasksFrom(raw: unknown): {
  tasks: AutomationTaskView[]
  rejected: Array<{ index: number; reason: string }>
} {
  const { tasks, rejected } = sanitizeTasks(raw)
  writeTasks(mergeRunHistory(tasks, readTasks()))
  return { tasks: taskViews(), rejected }
}

export function setTaskEnabled(id: string, enabled: boolean): AutomationTaskView[] {
  writeTasks(readTasks().map((t) => (t.id === id ? { ...t, enabled: !!enabled } : t)))
  return taskViews()
}

export function lastDigestSummary(): DigestRunSummary | null {
  try {
    const raw = prefRepository.get(LAST_DIGEST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DigestRunSummary
    if (!parsed || typeof parsed.title !== 'string' || !Array.isArray(parsed.sources)) return null
    return parsed
  } catch {
    return null
  }
}

async function executeDigest(
  action: AIDigestAction
): Promise<{ ok: boolean; error?: string; digest?: DigestRunSummary }> {
  const digestDeps = {
    now: () => Date.now(),
    async calendar() {
      const { events } = await calendarService.getSchedule(action.template === 'weekly' ? 7 : 1)
      return events.map((e) => ({
        title: e.title,
        startMs: e.startMs,
        endMs: e.endMs,
        allDay: e.isAllDay
      }))
    },
    reminders() {
      return reminderRepository.list({ isDeleted: false }).map((r) => ({
        title: r.title,
        dueAt: r.dueAt,
        remindAt: r.remindAt,
        completed: r.isCompleted
      }))
    },
    focus() {
      const s = pomodoroRepository.getStatistics()
      return { today: s.today.work, week: s.week.work, month: s.month.work }
    },
    notes(sinceMs: number) {
      return notesRepository
        .getNotes({ isDeleted: false })
        .filter((n) => n.updatedAt >= sinceMs)
        .map((n) => ({ id: n.id, title: n.title, updatedAt: n.updatedAt }))
    }
  }
  const ctx: DigestContext = await collectDigestContext(action, digestDeps)
  const local = renderDigest(action, ctx)
  const title = local.title
  let markdown = local.markdown
  if (action.useAI) {
    const res = await askAi(digestAiPrompt(action, ctx))
    if (!res.ok || !res.text?.trim()) {
      return { ok: false, error: `AI 生成简报失败：${res.error ?? '空回答'}` }
    }
    markdown = res.text.trim() + '\n'
  }
  let noteId: string | undefined
  if (action.output === 'note') {
    const note = notesRepository.addNote({ title, content: markdown })
    noteId = note.id
  } else {
    const body = markdown
      .replace(/^#+\s*/gm, '')
      .replace(/^>\s?/gm, '')
      .replace(/\n{2,}/g, '\n')
      .trim()
      .slice(0, 900)
    NotificationService.getInstance().show(NotificationType.INFO, title, body)
  }
  const counts: Record<DigestSource, number> = {
    calendar: ctx.calendar.length,
    reminders: ctx.reminders.length,
    focus: ctx.focus?.today ?? 0,
    notes: ctx.notes.length
  }
  const digest: DigestRunSummary = {
    title,
    generatedAt: ctx.generatedAt,
    output: action.output,
    sources: action.sources.map((source) => ({ source, count: counts[source] })),
    ...(noteId ? { noteId } : {})
  }
  try {
    prefRepository.set(LAST_DIGEST_KEY, JSON.stringify(digest))
  } catch (error) {
    log.warn('automation', '保存简报摘要失败：' + (error as Error).message)
  }
  return { ok: true, digest }
}

async function executeAction(
  action: AutomationAction,
  pluginId: string | null
): Promise<{ ok: boolean; error?: string; digest?: DigestRunSummary }> {
  if (action.type === 'aiDigest') return executeDigest(action)
  if (action.type === 'ai') {
    const res = await askAi(action.prompt)
    return res.ok ? { ok: true } : { ok: false, error: res.error }
  }
  if (action.type === 'plugin') {
    if (!pluginId) return { ok: false, error: '插件命令任务缺少归属插件' }
    return runHeadlessPluginCommand(pluginId, action.cmd, action.arguments ?? {})
  }
  try {
    switch (action.type) {
      case 'copyText':
        clipboard.writeText(action.text.slice(0, 20_000))
        return { ok: true }
      case 'openUrl': {
        if (!/^https?:\/\//i.test(action.url)) return { ok: false, error: '仅支持 http(s) 链接' }
        await shell.openExternal(action.url)
        return { ok: true }
      }
      case 'app': {
        const error = await shell.openPath(action.path)
        return error ? { ok: false, error } : { ok: true }
      }
      case 'system': {
        const res = await runScriptCommand(action.cmdId)
        return res.ok ? { ok: true } : { ok: false, error: res.error ?? '脚本执行失败' }
      }
    }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

let timer: ReturnType<typeof setInterval> | null = null

export function startAutomationEngine(): void {
  if (timer) return
  const deps: TickDeps = {
    now: () => new Date(),
    tasks: readTasks,
    save: writeTasks,
    run: (action, pluginId) => executeAction(action, pluginId)
  }
  const beat = async (): Promise<void> => {
    try {
      const fired = await tick(deps)
      if (fired.length > 0) log.info('automation', `触发 ${fired.join(', ')}`)
    } catch (error) {
      log.error('automation', '心跳失败', error)
    }
  }
  timer = setInterval(() => void beat(), TICK_MS)
  timer.unref?.()
  void beat()
}

export function stopAutomationEngine(): void {
  if (timer) clearInterval(timer)
  timer = null
}

export async function runTaskNow(
  id: string
): Promise<{ ok: boolean; error?: string; digest?: DigestRunSummary }> {
  const t = readTasks().find((x) => x.id === id)
  if (!t) return { ok: false, error: '没有这个任务' }
  try {
    const res = await executeAction(t.action, ownerPluginId(t.owner))
    writeTasks(
      readTasks().map((x) =>
        x.id === id
          ? {
              ...x,
              lastOk: res.ok,
              lastFiredAt: Date.now(),
              ...(res.ok ? { lastError: undefined } : { lastError: res.error ?? '执行失败' })
            }
          : x
      )
    )
    return res
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

// ─── 插件定时任务（launcherApi.schedule，owner 由 sender 身份决定）───

export function listPluginTasks(pluginId: string): AutomationTask[] {
  const owner = `plugin:${pluginId}`
  return readTasks().filter((t) => t.owner === owner)
}

export function addPluginTask(
  pluginId: string,
  input: PluginScheduleInput,
  isHeadlessCmd: (cmd: string) => boolean
): { ok: true; task: AutomationTask } | { ok: false; error: string } {
  const existing = readTasks()
  const planned = planPluginTask(pluginId, input, existing, isHeadlessCmd)
  if (!planned.ok) return planned
  writeTasks([...existing, planned.task])
  log.info('automation', `插件 ${pluginId} 登记定时任务 ${planned.task.id}`)
  return planned
}

export function removePluginTask(
  pluginId: string,
  taskId: string
): { ok: boolean; error?: string } {
  const owner = `plugin:${pluginId}`
  const existing = readTasks()
  const target = existing.find((t) => t.id === taskId && t.owner === owner)
  if (!target) return { ok: false, error: '没有这个插件任务' }
  writeTasks(existing.filter((t) => t.id !== taskId))
  return { ok: true }
}
