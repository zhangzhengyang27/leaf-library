<script setup lang="ts">
/**
 * 设置 · 效率模块 · 定时任务 + 脚本命令
 *
 * - 定时任务：cron 按本机本地时间判定（应用没在跑不补跑）；预置今日简报/复盘/周报
 * - 脚本命令：userData/scripts 下 .sh / .ps1 文件，启动器根搜索可按文件名运行
 */
import { onMounted, reactive, ref } from 'vue'
import { NButton, NInput, NSwitch, NTag } from 'naive-ui'
import { useToast } from '@composables/useToast'
import {
  ownerPluginId,
  type AutomationTaskView,
  type DigestRunSummary,
  type DigestSource
} from '@shared/frond/automation'
import type { ScriptCommandSummary } from '@shared/frond/scriptCommands'

const toast = useToast()

// ── 定时任务 ──
const autoTasks = ref<AutomationTaskView[]>([])
const autoJson = ref('[]')
const autoMsg = ref('')
const autoBusyId = ref<string | null>(null)
const lastDigest = ref<DigestRunSummary | null>(null)

const DIGEST_SOURCE_LABEL: Record<DigestSource, string> = {
  calendar: '日程',
  reminders: '提醒',
  focus: '专注',
  notes: '笔记'
}
const DIGEST_SOURCE_ROUTE: Record<DigestSource, string> = {
  calendar: '/calendar',
  reminders: '/reminders',
  focus: '/pomodoro',
  notes: '/notes'
}

function openDigestSource(source: DigestSource): void {
  void window.api.frond.launcher.openRoute(DIGEST_SOURCE_ROUTE[source])
}

async function loadLastDigest(): Promise<void> {
  try {
    lastDigest.value = await window.api.frond.automation.lastDigest()
  } catch {
    lastDigest.value = null
  }
}

function serializeTasks(tasks: AutomationTaskView[]): string {
  return JSON.stringify(
    tasks.map((t) => ({
      id: t.id,
      label: t.label,
      cron: t.cron,
      enabled: t.enabled,
      action: t.action,
      ...(t.owner ? { owner: t.owner } : {})
    })),
    null,
    2
  )
}

async function loadAutomations(): Promise<void> {
  try {
    autoTasks.value = await window.api.frond.automation.list()
    autoJson.value = serializeTasks(autoTasks.value)
  } catch {
    autoMsg.value = '读取定时任务失败'
  }
}

async function saveAutomations(): Promise<void> {
  autoMsg.value = ''
  let parsed: unknown
  try {
    parsed = JSON.parse(autoJson.value)
  } catch (error) {
    autoMsg.value = `JSON 不合法：${(error as Error).message}`
    return
  }
  const res = await window.api.frond.automation.save(parsed)
  autoMsg.value =
    res.rejected.length > 0
      ? `已保存 ${res.tasks.length} 条，拒绝 ${res.rejected.length} 条：` +
        res.rejected.map((r) => `第 ${r.index + 1} 条 ${r.reason}`).join('；')
      : `已保存 ${res.tasks.length} 条`
  autoTasks.value = res.tasks
  autoJson.value = serializeTasks(res.tasks)
}

function automationOwner(t: AutomationTaskView): string {
  const id = ownerPluginId(t.owner)
  return id ? `来自插件 ${id}` : ''
}

function automationActionLabel(t: AutomationTaskView): string {
  const a = t.action
  if (a.type === 'plugin') return `插件命令 ${a.cmd}（完整插件运行时阶段接入）`
  if (a.type === 'aiDigest') {
    const template =
      a.template === 'morning'
        ? '今日简报'
        : a.template === 'evening'
          ? '今日复盘'
          : a.template === 'weekly'
            ? '本周回顾'
            : '自定义简报'
    return `${template} → ${a.output === 'note' ? '笔记' : '通知'}${a.useAI ? '（调用模型）' : '（本地）'}`
  }
  if (a.type === 'ai') return `AI 提问：${a.prompt.slice(0, 28)}`
  if (a.type === 'copyText') return `写入剪贴板：${a.text.slice(0, 28)}`
  if (a.type === 'openUrl') return `打开链接：${a.url}`
  if (a.type === 'app') return `打开应用：${a.path}`
  return `运行脚本：${a.cmdId}`
}

function automationResultLabel(t: AutomationTaskView): string {
  if (ownerPluginId(t.owner)) return t.lastOk ? '已交给插件' : `失败：${t.lastError ?? '未知错误'}`
  return t.lastOk ? '成功' : `失败：${t.lastError ?? '未知错误'}`
}

async function runAutomationNow(id: string): Promise<void> {
  autoBusyId.value = id
  autoMsg.value = ''
  try {
    const res = await window.api.frond.automation.runNow(id)
    autoMsg.value = res.ok ? '已执行一次' : `执行失败：${res.error ?? '未知错误'}`
    if (res.digest) lastDigest.value = res.digest
    else await loadLastDigest()
    await loadAutomations()
  } finally {
    autoBusyId.value = null
  }
}

async function toggleAutomation(task: AutomationTaskView): Promise<void> {
  autoBusyId.value = task.id
  try {
    autoTasks.value = await window.api.frond.automation.setEnabled(task.id, !task.enabled)
    autoJson.value = serializeTasks(autoTasks.value)
  } finally {
    autoBusyId.value = null
  }
}

async function addDigestPreset(kind: 'morning' | 'evening' | 'weekly'): Promise<void> {
  autoMsg.value = ''
  const presets = {
    morning: {
      id: 'daily-brief-morning',
      label: '今日简报',
      cron: '0 9 * * *',
      action: {
        type: 'aiDigest',
        template: 'morning',
        sources: ['calendar', 'reminders', 'focus', 'notes'],
        output: 'notification'
      }
    },
    evening: {
      id: 'daily-brief-evening',
      label: '今日复盘',
      cron: '30 18 * * *',
      action: {
        type: 'aiDigest',
        template: 'evening',
        sources: ['calendar', 'reminders', 'focus', 'notes'],
        output: 'notification'
      }
    },
    weekly: {
      id: 'daily-brief-weekly',
      label: '本周回顾',
      cron: '0 18 * * 5',
      action: {
        type: 'aiDigest',
        template: 'weekly',
        sources: ['calendar', 'reminders', 'focus', 'notes'],
        output: 'note'
      }
    }
  } as const
  const p = presets[kind]
  if (autoTasks.value.some((t) => t.id === p.id)) {
    autoMsg.value = `已存在「${p.label}」，未覆盖`
    return
  }
  autoBusyId.value = p.id
  try {
    const existing = autoTasks.value.map((t) => ({
      id: t.id,
      label: t.label,
      cron: t.cron,
      enabled: t.enabled,
      action: t.action,
      ...(t.owner ? { owner: t.owner } : {})
    }))
    const res = await window.api.frond.automation.save([
      ...existing,
      { ...p, enabled: true, lastFiredAt: null, lastOk: null }
    ])
    autoTasks.value = res.tasks
    autoJson.value = serializeTasks(res.tasks)
    if (res.rejected.length > 0) {
      autoMsg.value = res.rejected.map((r) => `第 ${r.index + 1} 条 ${r.reason}`).join('；')
    } else {
      autoMsg.value = `已添加「${p.label}」，默认本地生成、不调用远程模型`
    }
  } finally {
    autoBusyId.value = null
  }
}

// ── 脚本命令 ──
const scripts = ref<ScriptCommandSummary[]>([])
const scriptsLoading = ref(false)
const scriptRunningId = ref<string | null>(null)
const scriptResults = reactive<Record<string, { ok: boolean; output?: string; error?: string }>>({})

async function loadScripts(): Promise<void> {
  scriptsLoading.value = true
  try {
    scripts.value = await window.api.frond.scripts.list()
  } catch (error) {
    toast.error('读取脚本命令失败', { description: (error as Error).message })
  } finally {
    scriptsLoading.value = false
  }
}

async function openScriptsFolder(): Promise<void> {
  const res = await window.api.frond.scripts.openDir()
  if (!res.ok) {
    toast.error('打开脚本目录失败', { description: res.error })
    return
  }
  await loadScripts()
}

async function runScript(script: ScriptCommandSummary): Promise<void> {
  scriptRunningId.value = script.id
  try {
    const res = await window.api.frond.scripts.run(script.id)
    scriptResults[script.id] = res
    if (res.ok) toast.success(`已运行脚本：${script.name}`)
    else toast.error(`脚本执行失败：${script.name}`, { description: res.error })
  } finally {
    scriptRunningId.value = null
  }
}

onMounted(() => {
  void loadAutomations()
  void loadLastDigest()
  void loadScripts()
})
</script>

<template>
  <!-- 定时任务 -->
  <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
    <div class="mb-3">
      <h3 class="text-sm font-semibold text-fg-primary">定时任务</h3>
      <p class="mt-0.5 text-xs text-fg-muted">
        标准 5 字段 cron（分 时 日 月 周，本机时间）。应用没在跑的时候不会补跑；动作支持 AI
        提问、本地简报、写入剪贴板、打开链接/应用与运行脚本命令。
      </p>
    </div>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <span class="text-xs text-fg-muted">预置：</span>
      <NButton size="tiny" secondary @click="addDigestPreset('morning')">
        每日 9:00 今日简报
      </NButton>
      <NButton size="tiny" secondary @click="addDigestPreset('evening')"> 每日 18:30 复盘 </NButton>
      <NButton size="tiny" secondary @click="addDigestPreset('weekly')">
        每周五 18:00 周报
      </NButton>
      <span class="text-2xs text-fg-muted">默认本地生成，不调用远程模型</span>
    </div>

    <div
      v-if="lastDigest"
      class="mb-3 rounded-lg border border-line-subtle bg-surface-2 px-3 py-2"
      data-testid="digest-last"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs text-fg-muted">最近简报：</span>
        <span class="text-xs font-medium text-fg-primary">{{ lastDigest.title }}</span>
        <span class="text-2xs text-fg-muted">
          {{ lastDigest.output === 'note' ? '已存笔记' : '已发通知' }}
        </span>
        <button
          v-for="s in lastDigest.sources"
          :key="s.source"
          type="button"
          class="rounded-full bg-surface-0 px-2 py-0.5 text-2xs text-fg-secondary hover:text-fg-primary"
          :title="`打开${DIGEST_SOURCE_LABEL[s.source]}，核对简报来源`"
          @click="openDigestSource(s.source)"
        >
          {{ DIGEST_SOURCE_LABEL[s.source] }} {{ s.count }}
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div
        v-for="t in autoTasks"
        :key="t.id"
        class="rounded-lg border border-line-subtle bg-surface-0 px-3 py-2.5"
        data-testid="automation-row"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium text-fg-primary">{{ t.label }}</span>
          <span class="font-mono text-2xs text-fg-muted">{{ t.cron }}</span>
          <NTag v-if="!t.cronValid" size="tiny" type="error" :bordered="false"> 表达式不合法 </NTag>
          <NTag size="tiny" :type="t.enabled ? 'success' : 'default'" :bordered="false">
            {{ t.enabled ? '已启用' : '已停用' }}
          </NTag>
          <span class="min-w-0 flex-1 truncate text-2xs text-fg-muted">
            {{ automationActionLabel(t) }}
          </span>
          <span
            v-if="automationOwner(t)"
            class="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-2xs text-fg-secondary"
          >
            {{ automationOwner(t) }}
          </span>
          <NButton
            size="tiny"
            secondary
            :loading="autoBusyId === t.id"
            @click="runAutomationNow(t.id)"
          >
            立刻跑一次
          </NButton>
          <NSwitch
            size="small"
            :value="t.enabled"
            :loading="autoBusyId === t.id"
            @update:value="toggleAutomation(t)"
          />
        </div>
        <div v-if="t.lastFiredAt" class="mt-1 text-2xs text-fg-muted">
          上次 {{ new Date(t.lastFiredAt).toLocaleString('zh-CN', { hour12: false }) }} ·
          <span :class="t.lastOk ? 'text-success' : 'text-danger'">
            {{ automationResultLabel(t) }}
          </span>
        </div>
      </div>
      <div v-if="autoTasks.length === 0" class="py-4 text-center text-xs text-fg-muted">
        还没有定时任务
      </div>
    </div>

    <div class="mt-3 border-t border-line-subtle pt-3">
      <label class="mb-1.5 block text-xs font-medium text-fg-secondary">
        任务列表（JSON 数组）
      </label>
      <NInput
        v-model:value="autoJson"
        type="textarea"
        :autosize="{ minRows: 6, maxRows: 14 }"
        class="font-mono text-xs"
        placeholder='[{ "id": "morning", "label": "早上问一句", "cron": "30 9 * * *", "action": { "type": "ai", "prompt": "今天有什么安排" } }]'
      />
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <NButton size="small" type="primary" @click="saveAutomations">保存并生效</NButton>
        <NButton size="small" secondary @click="loadAutomations">重新读取</NButton>
        <span v-if="autoMsg" class="text-xs text-fg-muted" data-testid="automation-msg">
          {{ autoMsg }}
        </span>
      </div>
    </div>
  </section>

  <!-- 脚本命令 -->
  <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
    <div class="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 class="text-sm font-semibold text-fg-primary">脚本命令</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          把 .sh / .ps1 放进用户数据目录的 scripts
          文件夹（平铺），文件名即命令名、首个注释行为描述； 启动器根搜索输入文件名即可运行（30
          秒超时，输出截断 8KB）。
        </p>
      </div>
      <div class="flex shrink-0 gap-2">
        <NButton size="small" secondary @click="openScriptsFolder">打开脚本目录</NButton>
        <NButton size="small" secondary :loading="scriptsLoading" @click="loadScripts">
          刷新
        </NButton>
      </div>
    </div>

    <div v-if="scripts.length === 0" class="py-4 text-center text-xs text-fg-muted">
      还没有脚本：点击「打开脚本目录」会自动创建目录与示例脚本。
    </div>
    <div v-else class="space-y-2">
      <div
        v-for="s in scripts"
        :key="s.id"
        class="rounded-lg border border-line-subtle bg-surface-0 px-3 py-2.5"
        data-testid="script-row"
      >
        <div class="flex items-center gap-2">
          <div class="min-w-0 flex-1">
            <span class="text-sm font-medium text-fg-primary">{{ s.name }}</span>
            <span class="ml-2 font-mono text-2xs text-fg-muted">{{ s.id }}</span>
            <div v-if="s.description" class="truncate text-xs text-fg-secondary">
              {{ s.description }}
            </div>
          </div>
          <NButton
            size="tiny"
            secondary
            type="primary"
            :loading="scriptRunningId === s.id"
            @click="runScript(s)"
          >
            运行
          </NButton>
        </div>
        <div
          v-if="scriptResults[s.id]"
          class="mt-2 rounded-md border border-line-subtle bg-surface-2 p-2 text-2xs"
        >
          <div :class="scriptResults[s.id]!.ok ? 'text-success' : 'text-danger'">
            {{
              scriptResults[s.id]!.ok
                ? '执行成功'
                : `执行失败：${scriptResults[s.id]!.error ?? '未知错误'}`
            }}
          </div>
          <pre
            v-if="scriptResults[s.id]!.output"
            class="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-fg-secondary"
            >{{ scriptResults[s.id]!.output }}</pre>
        </div>
      </div>
    </div>
  </section>
</template>
