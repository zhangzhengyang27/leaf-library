/**
 * Leaf × Frond · Automations 纯逻辑（动作/任务清洗、触发历史合并、调度 tick）
 *
 * 不依赖 Electron / 数据库，便于单测；真正读写偏好与执行动作在
 * `src/main/frond/services/AutomationService.ts`。
 */
import { cronError, cronMatches, firesPerDay, parseCron } from './cron'
import {
  AUTOMATION_ACTION_TYPES,
  AUTOMATION_ID_MAX,
  AUTOMATION_MAX_FIRES_PER_DAY,
  DIGEST_SOURCES,
  DIGEST_TEMPLATES,
  MAX_AUTOMATION_TASKS,
  MAX_AUTOMATION_TASKS_PER_PLUGIN,
  ownerPluginId,
  type AutomationAction,
  type AutomationOwner,
  type AutomationTask,
  type DigestSource,
  type DigestTemplate
} from './automation'

const PLUGIN_MAX_ARGUMENTS = 16
const MINUTE_MS = 60_000

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/** 动作清洗：认不出的形态返回 null */
export function sanitizeAction(raw: unknown): AutomationAction | null {
  if (!raw || typeof raw !== 'object') return null
  const a = raw as Record<string, unknown>
  if (typeof a.type !== 'string' || !AUTOMATION_ACTION_TYPES.includes(a.type as never)) return null
  switch (a.type) {
    case 'aiDigest': {
      const template = a.template
      if (!DIGEST_TEMPLATES.includes(template as never)) return null
      const sources = Array.isArray(a.sources)
        ? [
            ...new Set(
              a.sources.filter((s): s is DigestSource => DIGEST_SOURCES.includes(s as never))
            )
          ]
        : []
      if (sources.length === 0) return null
      const output =
        a.output === 'note' ? 'note' : a.output === 'notification' ? 'notification' : null
      if (!output) return null
      const prompt = str(a.prompt, 2000)
      return {
        type: 'aiDigest',
        template: template as DigestTemplate,
        sources,
        output,
        ...(prompt ? { prompt } : {}),
        ...(a.useAI === true ? { useAI: true } : {})
      }
    }
    case 'ai': {
      const prompt = str(a.prompt, 4000)
      return prompt ? { type: 'ai', prompt } : null
    }
    case 'copyText': {
      const text = typeof a.text === 'string' ? a.text.slice(0, 20_000) : ''
      return text ? { type: 'copyText', text } : null
    }
    case 'openUrl': {
      const url = str(a.url, 2000)
      if (!/^https?:\/\//i.test(url)) return null
      return { type: 'openUrl', url }
    }
    case 'app': {
      const path = str(a.path, 1000)
      if (!path.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(path)) return null
      return { type: 'app', path }
    }
    case 'system': {
      const cmdId = str(a.cmdId, 80)
      return /^[A-Za-z0-9._:-]+$/.test(cmdId) ? { type: 'system', cmdId } : null
    }
    case 'plugin': {
      const cmd = str(a.cmd, 64)
      if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(cmd)) return null
      const raw =
        a.arguments && typeof a.arguments === 'object' && !Array.isArray(a.arguments)
          ? (a.arguments as Record<string, unknown>)
          : {}
      const args: Record<string, string> = {}
      for (const [k, v] of Object.entries(raw)) {
        if (Object.keys(args).length >= PLUGIN_MAX_ARGUMENTS) break
        if (typeof k !== 'string' || !k || typeof v !== 'string') continue
        args[k.slice(0, 64)] = v.slice(0, 2000)
      }
      return Object.keys(args).length
        ? { type: 'plugin', cmd, arguments: args }
        : { type: 'plugin', cmd }
    }
  }
  return null
}

/** 任务清洗：id 重复、条数超限、cron 写坏都会被拒并带回原因 */
export function sanitizeTasks(raw: unknown): {
  tasks: AutomationTask[]
  rejected: Array<{ index: number; reason: string }>
} {
  const tasks: AutomationTask[] = []
  const rejected: Array<{ index: number; reason: string }> = []
  if (!Array.isArray(raw)) return { tasks, rejected: [{ index: -1, reason: '不是数组' }] }
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (tasks.length >= MAX_AUTOMATION_TASKS) {
      rejected.push({ index, reason: `超过 ${MAX_AUTOMATION_TASKS} 条上限` })
      return
    }
    if (!item || typeof item !== 'object') {
      rejected.push({ index, reason: '不是对象' })
      return
    }
    const e = item as Record<string, unknown>
    const id = str(e.id, AUTOMATION_ID_MAX)
    if (!id || seen.has(id)) {
      rejected.push({ index, reason: id ? `id 重复：${id}` : '缺 id' })
      return
    }
    const cron = str(e.cron, 80)
    if (!parseCron(cron)) {
      rejected.push({ index, reason: `cron 不合法：${cronError(cron) ?? cron}` })
      return
    }
    const action = sanitizeAction(e.action)
    if (!action) {
      rejected.push({ index, reason: 'action 不合法（类型未知或关键字段为空）' })
      return
    }
    const owner = str(e.owner, 80)
    const plugin = ownerPluginId(owner || undefined)
    if (owner && !plugin) {
      rejected.push({ index, reason: `owner 形态不认识：${owner}` })
      return
    }
    if (action.type === 'plugin' && !plugin) {
      rejected.push({ index, reason: '插件命令任务必须由插件自己登记（owner 形如 plugin:<id>）' })
      return
    }
    if (plugin) {
      const mine = tasks.filter((t) => ownerPluginId(t.owner) === plugin).length
      if (mine >= MAX_AUTOMATION_TASKS_PER_PLUGIN) {
        rejected.push({ index, reason: `每个插件最多 ${MAX_AUTOMATION_TASKS_PER_PLUGIN} 条` })
        return
      }
      const spec = parseCron(cron)
      const perDay = spec ? firesPerDay(spec) : 0
      if (spec && perDay > AUTOMATION_MAX_FIRES_PER_DAY) {
        rejected.push({
          index,
          reason: `太密了：一天 ${perDay} 次，插件任务上限 ${AUTOMATION_MAX_FIRES_PER_DAY} 次（约每 15 分钟一次）`
        })
        return
      }
    }
    seen.add(id)
    tasks.push({
      id,
      label: str(e.label, 60) || id,
      cron,
      enabled: e.enabled !== false,
      action,
      ...(owner ? { owner } : {}),
      lastFiredAt: null,
      lastOk: null
    })
  })
  return { tasks, rejected }
}

/** 配置回写时保留未改动任务的触发历史（cron/action 变化则清零） */
export function mergeRunHistory(
  next: AutomationTask[],
  previous: AutomationTask[]
): AutomationTask[] {
  const byId = new Map(previous.map((t) => [t.id, t]))
  return next.map((t) => {
    const old = byId.get(t.id)
    if (!old || old.cron !== t.cron || JSON.stringify(old.action) !== JSON.stringify(t.action))
      return t
    return {
      ...t,
      lastFiredAt: old.lastFiredAt,
      lastOk: old.lastOk,
      ...(old.lastError ? { lastError: old.lastError } : {})
    }
  })
}

export interface PluginScheduleInput {
  label?: unknown
  cron?: unknown
  cmd?: unknown
  arguments?: unknown
}

/** 判断插件能否登记一条定时任务（纯函数，四道闸） */
export function planPluginTask(
  pluginId: string,
  input: PluginScheduleInput,
  existing: AutomationTask[],
  isHeadlessCmd: (cmd: string) => boolean
): { ok: true; task: AutomationTask } | { ok: false; error: string } {
  const owner: AutomationOwner = `plugin:${pluginId}`
  if (existing.length >= MAX_AUTOMATION_TASKS) {
    return { ok: false, error: `定时任务总数已到上限 ${MAX_AUTOMATION_TASKS} 条` }
  }
  if (existing.filter((t) => t.owner === owner).length >= MAX_AUTOMATION_TASKS_PER_PLUGIN) {
    return { ok: false, error: `每个插件最多 ${MAX_AUTOMATION_TASKS_PER_PLUGIN} 条定时任务` }
  }
  const cmd = str(input.cmd, 64)
  if (!cmd) return { ok: false, error: '没写要跑哪条命令' }
  if (!isHeadlessCmd(cmd)) {
    return { ok: false, error: `只能排 mode:'action' 的命令：${cmd} 不是（或不存在）` }
  }
  const cron = str(input.cron, 80)
  const spec = parseCron(cron)
  if (!spec) return { ok: false, error: `cron 不合法：${cronError(cron) ?? cron}` }
  const perDay = firesPerDay(spec)
  if (perDay > AUTOMATION_MAX_FIRES_PER_DAY) {
    return {
      ok: false,
      error: `太密了：一天 ${perDay} 次，上限 ${AUTOMATION_MAX_FIRES_PER_DAY} 次（约每 15 分钟一次）`
    }
  }
  const action = sanitizeAction({ type: 'plugin', cmd, arguments: input.arguments })
  if (!action || action.type !== 'plugin') return { ok: false, error: '参数形态不认识' }
  const id = (
    's' +
    pluginId.slice(-6) +
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 6)
  ).slice(0, AUTOMATION_ID_MAX)
  const label = str(input.label, 60) || `插件任务 · ${cmd}`
  const { tasks: checked, rejected } = sanitizeTasks([
    { id, label, cron, enabled: true, action, owner }
  ])
  if (rejected.length > 0 || checked.length === 0) {
    return { ok: false, error: rejected[0]?.reason ?? '没存下' }
  }
  return { ok: true, task: checked[0]! }
}

export interface TickDeps {
  now: () => Date
  tasks: () => AutomationTask[]
  save: (tasks: AutomationTask[]) => void
  run: (
    action: AutomationAction,
    pluginId: string | null
  ) => Promise<{ ok: boolean; error?: string | undefined }>
}

let tickInFlight = false

/**
 * 一次心跳：把当前分钟该跑的启用的任务跑掉，返回触发的 id 列表。
 * - 同一分钟桶只跑一次
 * - 重入保护：上一拍未结束时直接返回空
 * - 落盘前重读合并，避免覆盖 await 期间旁路写入的触发历史
 */
export async function tick(deps: TickDeps): Promise<string[]> {
  if (tickInFlight) return []
  tickInFlight = true
  try {
    const now = deps.now()
    const bucket = Math.floor(now.getTime() / MINUTE_MS)
    const tasks = deps.tasks()
    const fired: string[] = []
    const updated: AutomationTask[] = []

    for (const t of tasks) {
      let next = t
      if (t.enabled) {
        const spec = parseCron(t.cron)
        const alreadyFired =
          t.lastFiredAt !== null && Math.floor(t.lastFiredAt / MINUTE_MS) === bucket
        if (spec && cronMatches(spec, now) && !alreadyFired) {
          next = { ...t, lastFiredAt: now.getTime() }
          fired.push(t.id)
          try {
            const res = await deps.run(t.action, ownerPluginId(t.owner))
            next = {
              ...next,
              lastOk: res.ok,
              ...(res.ok ? {} : { lastError: res.error ?? '执行失败' })
            }
          } catch (error) {
            next = { ...next, lastOk: false, lastError: (error as Error).message }
          }
        }
      }
      updated.push(next)
    }
    if (fired.length > 0) {
      const fresh = deps.tasks()
      const firedById = new Map(updated.filter((t) => fired.includes(t.id)).map((t) => [t.id, t]))
      deps.save(fresh.map((t) => firedById.get(t.id) ?? t))
    }
    return fired
  } finally {
    tickInFlight = false
  }
}
