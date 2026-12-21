<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  NButton,
  NInput,
  NModal,
  NPopconfirm,
  NProgress,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NSwitch,
  NTag
} from 'naive-ui'
import { useToast } from '@composables/useToast'
import type {
  FrondAppInfo,
  FrondImportConflictPolicy,
  FrondImportProgress,
  FrondImportReport,
  FrondLauncherConfig
} from '@shared/frond/types'
import {
  LAUNCHER_MODULE_COMMANDS,
  launcherPageKey,
  moduleCommandKey
} from '@shared/frond/launcherCommands'
import { LAUNCHER_PAGES } from '@shared/frond/launcherPages'
import type { CommandAliasMap } from '@shared/frond/wire/launcher'
import { addQuickLink, parseQuickLinks, type QuickLinkItem } from '@shared/frond/quicklinks'
import SettingsAutomationsPanel from './SettingsAutomationsPanel.vue'
import SettingsExpansionPanel from './SettingsExpansionPanel.vue'

const toast = useToast()

const config = ref<FrondLauncherConfig>({
  hotkey: 'Alt+Space',
  showInTray: true,
  hideOnBlur: true,
  confirmBeforeQuit: false
})
const configLoading = ref(true)
const saving = ref(false)

async function loadConfig(): Promise<void> {
  configLoading.value = true
  try {
    config.value = await window.api.frond.launcher.getConfig()
  } catch (error) {
    toast.error('读取启动器配置失败', { description: (error as Error).message })
  } finally {
    configLoading.value = false
  }
}

async function patchConfig(patch: Partial<FrondLauncherConfig>): Promise<void> {
  saving.value = true
  try {
    config.value = await window.api.frond.launcher.setConfig(patch)
  } catch (error) {
    toast.error('保存启动器配置失败', { description: (error as Error).message })
    await loadConfig()
  } finally {
    saving.value = false
  }
}

function testLauncher(): void {
  void window.api.frond.launcher.show()
}

// ── 命令别名（启动器搜索可输入别名命中） ──
const aliasMap = ref<CommandAliasMap>({})
const aliasTarget = ref('cmd:snippets')
const aliasInput = ref('')
const aliasSaving = ref(false)

const aliasTargetOptions = computed(() => [
  ...LAUNCHER_MODULE_COMMANDS.map((c) => ({
    label: `模块 · ${c.label}`,
    value: moduleCommandKey(c.id)
  })),
  ...LAUNCHER_PAGES.map((p) => ({
    label: `启动器页 · ${p.title}`,
    value: launcherPageKey(p.id)
  }))
])

const aliasTargetLabels = computed(
  () => new Map(aliasTargetOptions.value.map((o) => [o.value, o.label]))
)

const aliasRows = computed(() =>
  Object.entries(aliasMap.value).flatMap(([commandKey, list]) =>
    list.map((alias) => ({
      commandKey,
      alias,
      label: aliasTargetLabels.value.get(commandKey) ?? commandKey
    }))
  )
)

async function loadAliases(): Promise<void> {
  try {
    aliasMap.value = await window.api.frond.aliases.getAll()
  } catch {
    aliasMap.value = {}
  }
}

async function addAlias(): Promise<void> {
  const alias = aliasInput.value.trim()
  if (!alias) {
    toast.warning('请输入别名')
    return
  }
  aliasSaving.value = true
  try {
    const ok = await window.api.frond.aliases.set(aliasTarget.value, alias)
    if (!ok) {
      toast.warning('别名未保存', { description: '可能重复、过长或该命令别名已达上限（8 个）' })
      return
    }
    aliasInput.value = ''
    await loadAliases()
    toast.success('已添加命令别名')
  } catch (error) {
    toast.error('保存别名失败', { description: (error as Error).message })
  } finally {
    aliasSaving.value = false
  }
}

async function removeAlias(commandKey: string, alias: string): Promise<void> {
  try {
    const ok = await window.api.frond.aliases.remove(commandKey, alias)
    if (ok) await loadAliases()
  } catch (error) {
    toast.error('删除别名失败', { description: (error as Error).message })
  }
}

// ── 启动器快捷链接 ──
const quicklinks = ref<QuickLinkItem[]>([])
const quicklinkName = ref('')
const quicklinkTemplate = ref('')
const quicklinkSaving = ref(false)

async function loadQuicklinks(): Promise<void> {
  try {
    quicklinks.value = parseQuickLinks(await window.api.frond.prefs.get('frond.quicklinks'))
  } catch {
    quicklinks.value = []
  }
}

async function saveQuicklinks(next: QuickLinkItem[]): Promise<boolean> {
  quicklinkSaving.value = true
  try {
    const ok = await window.api.frond.prefs.set('frond.quicklinks', JSON.stringify(next))
    if (!ok) {
      toast.warning('快捷链接未保存')
      return false
    }
    quicklinks.value = next
    return true
  } catch (error) {
    toast.error('保存快捷链接失败', { description: (error as Error).message })
    return false
  } finally {
    quicklinkSaving.value = false
  }
}

async function addQuicklink(): Promise<void> {
  const res = addQuickLink(quicklinks.value, quicklinkName.value, quicklinkTemplate.value)
  if (!res.ok) {
    const message =
      res.reason === 'empty-name'
        ? '请输入快捷链接名称'
        : res.reason === 'invalid-template'
          ? '链接模板需以 http:// 或 https:// 开头'
          : '已存在同名或相同地址的快捷链接'
    toast.warning(message)
    return
  }
  const ok = await saveQuicklinks(res.next)
  if (!ok) return
  quicklinkName.value = ''
  quicklinkTemplate.value = ''
  toast.success('已添加快捷链接')
}

async function removeQuicklink(index: number): Promise<void> {
  const next = quicklinks.value.filter((_, i) => i !== index)
  const ok = await saveQuicklinks(next)
  if (ok) toast.success('已删除快捷链接')
}

// ── 剪贴板历史自动记录 ──
const captureEnabled = ref(true)
const captureSaving = ref(false)
async function loadCaptureEnabled(): Promise<void> {
  try {
    captureEnabled.value = await window.api.frond.clipboard.getCaptureEnabled()
  } catch {
    captureEnabled.value = false
  }
}
async function setCaptureEnabled(value: boolean): Promise<void> {
  captureSaving.value = true
  try {
    captureEnabled.value = await window.api.frond.clipboard.setCaptureEnabled(value)
    toast.success(value ? '已开启剪贴板文本自动记录' : '已关闭剪贴板文本自动记录')
  } catch (error) {
    toast.error('保存剪贴板设置失败', { description: (error as Error).message })
    await loadCaptureEnabled()
  } finally {
    captureSaving.value = false
  }
}

// ── 旧 Frond 数据导入 ──
const candidates = ref<string[]>([])
const sourcePath = ref<string>('')
const picking = ref(false)
const running = ref(false)
const report = ref<FrondImportReport | null>(null)
const conflictPolicy = ref<FrondImportConflictPolicy>('skip')
const importProgress = ref<FrondImportProgress | null>(null)
const showOverwriteConfirm = ref(false)

const importProgressPercent = computed(() => {
  const p = importProgress.value
  if (!p) return 0
  if (p.phase === 'done') return 100
  if (p.phase === 'tables' && p.total && p.total > 0) {
    return Math.min(95, Math.round(10 + ((p.current ?? 0) / p.total) * 80))
  }
  if (p.phase === 'preferences') return 8
  if (p.phase === 'clipboard') return 92
  if (p.phase === 'plugins') return 97
  return 3
})

const sourceOptions = computed(() => candidates.value.map((p) => ({ label: p, value: p })))

async function loadCandidates(): Promise<void> {
  try {
    candidates.value = await window.api.frond.legacyImport.candidates()
    if (!sourcePath.value && candidates.value.length > 0) sourcePath.value = candidates.value[0]!
  } catch {
    candidates.value = []
  }
}

async function pickSource(): Promise<void> {
  picking.value = true
  try {
    const picked = await window.api.frond.legacyImport.pickSource()
    if (picked) sourcePath.value = picked
  } catch (error) {
    toast.error('选择数据库文件失败', { description: (error as Error).message })
  } finally {
    picking.value = false
  }
}

async function runImport(dryRun: boolean): Promise<void> {
  if (!sourcePath.value.trim()) {
    toast.warning('请先选择旧 Frond 数据库文件（frond.db）')
    return
  }
  running.value = true
  importProgress.value = null
  try {
    const res = await window.api.frond.legacyImport.run({
      sourcePath: sourcePath.value.trim(),
      dryRun,
      conflictPolicy: conflictPolicy.value
    })
    report.value = res
    if (res.ok) {
      toast.success(dryRun ? '试运行完成（未写入数据）' : '旧 Frond 数据导入完成', {
        description: `共 ${res.totalRows} 行，偏好 ${res.preferences} 项${
          res.clipboardEntries ? `，剪贴板历史 ${res.clipboardEntries} 条` : ''
        }${res.plugins ? `，启动器插件 ${res.plugins} 个` : ''}${
          res.warnings && res.warnings.length > 0 ? `（${res.warnings.join('；')}）` : ''
        }`
      })
    } else {
      toast.warning('未执行导入', { description: res.skippedReason ?? '未知原因' })
    }
  } catch (error) {
    toast.error('导入失败', { description: (error as Error).message })
  } finally {
    running.value = false
    importProgress.value = null
  }
}

function requestImport(): void {
  if (!sourcePath.value.trim()) {
    toast.warning('请先选择旧 Frond 数据库文件（frond.db）')
    return
  }
  if (conflictPolicy.value === 'overwrite') {
    showOverwriteConfirm.value = true
    return
  }
  void runImport(false)
}

function confirmOverwriteImport(): void {
  showOverwriteConfirm.value = false
  void runImport(false)
}

// ── 应用域信息 ──
const appInfo = ref<FrondAppInfo | null>(null)
async function loadAppInfo(): Promise<void> {
  try {
    appInfo.value = await window.api.frond.app.info()
  } catch {
    appInfo.value = null
  }
}

let offImportDone: (() => void) | null = null
let offImportProgress: (() => void) | null = null
onMounted(() => {
  void Promise.all([
    loadConfig(),
    loadCandidates(),
    loadAppInfo(),
    loadCaptureEnabled(),
    loadAliases(),
    loadQuicklinks()
  ])
  offImportDone = window.api.frond.legacyImport.onDone((r) => {
    report.value = r
  })
  offImportProgress = window.api.frond.legacyImport.onProgress((p) => {
    if (running.value) importProgress.value = p
  })
})
onBeforeUnmount(() => {
  offImportDone?.()
  offImportDone = null
  offImportProgress?.()
  offImportProgress = null
})
</script>

<template>
  <div class="space-y-4">
    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="mb-3">
        <h3 class="text-sm font-semibold text-fg-primary">胶囊启动器</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          全局快捷键默认 Alt+Space，可在「快捷键」页签中修改。唤起后可搜索代码片段，输入 &gt;
          打开模块。
        </p>
      </div>
      <div class="space-y-2.5">
        <div class="flex items-center justify-between gap-4">
          <div>
            <div class="text-sm text-fg-primary">显示在托盘菜单</div>
            <div class="text-xs text-fg-muted">托盘菜单中保留启动器入口</div>
          </div>
          <NSwitch
            :value="config.showInTray"
            :disabled="configLoading || saving"
            @update:value="(v: boolean) => patchConfig({ showInTray: v })"
          />
        </div>
        <div class="flex items-center justify-between gap-4">
          <div>
            <div class="text-sm text-fg-primary">失焦自动收起</div>
            <div class="text-xs text-fg-muted">点击启动器外部区域时自动隐藏</div>
          </div>
          <NSwitch
            :value="config.hideOnBlur"
            :disabled="configLoading || saving"
            @update:value="(v: boolean) => patchConfig({ hideOnBlur: v })"
          />
        </div>
        <div class="flex items-center justify-between gap-4">
          <div>
            <div class="text-sm text-fg-primary">退出前确认</div>
            <div class="text-xs text-fg-muted">退出应用前弹出确认提示</div>
          </div>
          <NSwitch
            :value="config.confirmBeforeQuit"
            :disabled="configLoading || saving"
            @update:value="(v: boolean) => patchConfig({ confirmBeforeQuit: v })"
          />
        </div>
      </div>
      <div class="mt-4 flex items-center gap-2 border-t border-line-subtle pt-3">
        <NButton size="small" @click="testLauncher">测试唤起</NButton>
        <span class="text-xs text-fg-muted">快捷键：{{ config.hotkey }}</span>
      </div>
    </section>

    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="mb-3">
        <h3 class="text-sm font-semibold text-fg-primary">命令别名</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          为启动器模块或内联页设置别名（如给「代码片段」设为 ch），唤起启动器后直接输入别名即可命中。
        </p>
      </div>
      <div class="flex flex-col gap-2 sm:flex-row">
        <NSelect
          v-model:value="aliasTarget"
          class="min-w-0 sm:w-56"
          size="small"
          filterable
          :options="aliasTargetOptions"
          placeholder="选择命令"
        />
        <NInput
          v-model:value="aliasInput"
          class="min-w-0 flex-1"
          size="small"
          maxlength="40"
          placeholder="输入别名（不区分大小写）"
          @keyup.enter="addAlias"
        />
        <NButton size="small" type="primary" :loading="aliasSaving" @click="addAlias">添加</NButton>
      </div>
      <div v-if="aliasRows.length > 0" class="mt-3 flex flex-wrap gap-2">
        <div
          v-for="row in aliasRows"
          :key="`${row.commandKey}:${row.alias}`"
          class="flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface-2 px-2 py-1"
        >
          <span class="text-2xs text-fg-muted">{{ row.label }}</span>
          <NTag size="small" closable :bordered="false" @close="removeAlias(row.commandKey, row.alias)">
            {{ row.alias }}
          </NTag>
        </div>
      </div>
      <p v-else class="mt-3 text-xs text-fg-muted">还没有别名。</p>
    </section>

    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="mb-3">
        <h3 class="text-sm font-semibold text-fg-primary">快捷链接</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          在启动器「快捷链接」页输入关键词后点击即可打开；模板中使用 {q} 占位关键词（如
          https://www.baidu.com/s?wd={q}）。内置 6 个搜索模板始终可用，自定义链接追加显示。
        </p>
      </div>
      <div class="flex flex-col gap-2 sm:flex-row">
        <NInput
          v-model:value="quicklinkName"
          class="min-w-0 sm:w-40"
          size="small"
          maxlength="30"
          placeholder="名称（如 淘宝）"
        />
        <NInput
          v-model:value="quicklinkTemplate"
          class="min-w-0 flex-1"
          size="small"
          placeholder="https://example.com/search?q={q}"
          @keyup.enter="addQuicklink"
        />
        <NButton size="small" type="primary" :loading="quicklinkSaving" @click="addQuicklink">
          添加
        </NButton>
      </div>
      <div v-if="quicklinks.length > 0" class="mt-3 space-y-1.5">
        <div
          v-for="(link, index) in quicklinks"
          :key="`${link.name}:${link.template}`"
          class="flex items-center gap-2 rounded-lg border border-line-subtle bg-surface-2 px-2.5 py-1.5"
        >
          <span class="shrink-0 text-xs font-medium text-fg-primary">{{ link.name }}</span>
          <span class="min-w-0 flex-1 truncate text-2xs text-fg-muted">{{ link.template }}</span>
          <NButton
            size="tiny"
            quaternary
            type="error"
            :disabled="quicklinkSaving"
            @click="removeQuicklink(index)"
          >
            删除
          </NButton>
        </div>
      </div>
      <p v-else class="mt-3 text-xs text-fg-muted">还没有自定义快捷链接。</p>
    </section>

    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h3 class="text-sm font-semibold text-fg-primary">剪贴板历史自动记录</h3>
          <p class="mt-0.5 text-xs text-fg-muted">
            与素材自动导入共用同一个 1 秒轮询器，记录文本/富文本（HTML/RTF 回写）与图片（离线 OCR、二维码识别），AES
            加密、最多 200 条、置顶不淘汰； 关闭后启动器「剪贴板历史」不再捕获新内容。
          </p>
        </div>
        <NSwitch
          :value="captureEnabled"
          :loading="captureSaving"
          @update:value="(v: boolean) => setCaptureEnabled(v)"
        />
      </div>
    </section>

    <SettingsAutomationsPanel />

    <SettingsExpansionPanel />

    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="mb-3">
        <h3 class="text-sm font-semibold text-fg-primary">从旧版 Frond 导入数据</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          只读打开旧版
          frond.db，将代码片段、番茄钟、笔记、提醒等数据导入到当前应用的独立应用域数据库（leaf-app.db），并同步迁移旧版剪贴板历史与启动器插件目录。
          导入前会自动备份当前应用域数据库，数据库写入失败整体回滚；可先「试运行」查看导入计划。
        </p>
      </div>
      <div class="space-y-3">
        <div class="flex flex-col gap-2 sm:flex-row">
          <NSelect
            v-model:value="sourcePath"
            class="min-w-0 flex-1"
            size="small"
            filterable
            tag
            :options="sourceOptions"
            placeholder="选择或粘贴旧 Frond 数据库路径（frond.db）"
          />
          <NButton size="small" :loading="picking" @click="pickSource">浏览…</NButton>
        </div>
        <div v-if="candidates.length > 0" class="text-xs text-fg-muted">
          已探测到 {{ candidates.length }} 个候选数据库
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-fg-secondary">已有数据处理：</span>
          <NRadioGroup v-model:value="conflictPolicy" size="small" :disabled="running">
            <NRadioButton value="skip">跳过（保留当前数据）</NRadioButton>
            <NRadioButton value="overwrite">覆盖同名记录（以旧库为准）</NRadioButton>
          </NRadioGroup>
        </div>
        <p class="text-xs text-fg-muted">
          {{
            conflictPolicy === 'overwrite'
              ? '覆盖模式：旧库中主键相同的片段、笔记、偏好等会覆盖当前数据；当前库中旧库没有的记录保留。导入前会再次确认。'
              : '跳过模式：当前表已有数据则整张表跳过，偏好只补缺，适合首次导入或增量补录。'
          }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <NButton
            size="small"
            :loading="running"
            :disabled="!sourcePath"
            @click="runImport(true)"
          >
            试运行（不写入）
          </NButton>
          <NPopconfirm @positive-click="requestImport">
            <template #trigger>
              <NButton size="small" type="primary" :loading="running" :disabled="!sourcePath">
                开始导入
              </NButton>
            </template>
            {{
              conflictPolicy === 'overwrite'
                ? '将覆盖当前应用中与旧库同名的记录，确认继续？'
                : '确认将旧版 Frond 数据导入到当前应用？导入前会自动备份。'
            }}
          </NPopconfirm>
          <NButton
            v-if="report && !report.ok"
            size="small"
            :disabled="running || !sourcePath"
            @click="requestImport"
          >
            重试导入
          </NButton>
        </div>

        <div v-if="running" class="space-y-1.5">
          <NProgress
            type="line"
            :percentage="importProgressPercent"
            :show-indicator="false"
            :height="6"
            processing
          />
          <div class="text-xs text-fg-muted">
            {{ importProgress?.message ?? '正在准备导入…' }}
          </div>
        </div>

        <div v-if="report" class="rounded-lg border border-line-subtle bg-surface-2 p-3">
          <div class="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <NTag size="small" :type="report.ok ? 'success' : 'warning'" :bordered="false">
              {{ report.ok ? '执行完成' : '未执行' }}
            </NTag>
            <span class="text-fg-secondary">总行数 {{ report.totalRows }}</span>
            <span class="text-fg-secondary">偏好 {{ report.preferences }}</span>
            <span v-if="typeof report.clipboardEntries === 'number'" class="text-fg-secondary">
              剪贴板 {{ report.clipboardEntries }} 条
            </span>
            <span v-if="typeof report.plugins === 'number'" class="text-fg-secondary">
              启动器插件 {{ report.plugins }} 个
            </span>
            <NTag v-if="report.conflictPolicy" size="small" :bordered="false">
              {{ report.conflictPolicy === 'overwrite' ? '覆盖模式' : '跳过模式' }}
            </NTag>
            <span class="text-fg-muted">耗时 {{ report.durationMs }} ms</span>
          </div>
          <p v-if="report.skippedReason" class="mb-2 text-xs text-amber-600">
            {{ report.skippedReason }}
          </p>
          <p v-if="report.backupPath" class="mb-2 break-all text-2xs text-fg-muted">
            导入前备份：{{ report.backupPath }}
          </p>
          <div v-if="report.warnings && report.warnings.length > 0" class="mb-2 space-y-1">
            <p
              v-for="(w, i) in report.warnings"
              :key="i"
              class="break-all text-xs text-amber-600"
            >
              {{ w }}
            </p>
          </div>
          <div v-if="report.tables.length > 0" class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="text-fg-muted">
                <tr>
                  <th class="py-1 pr-3 font-medium">源表</th>
                  <th class="py-1 pr-3 font-medium">目标表</th>
                  <th class="py-1 pr-3 font-medium">总数</th>
                  <th class="py-1 pr-3 font-medium">导入</th>
                  <th class="py-1 font-medium">跳过</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="t in report.tables"
                  :key="t.sourceTable"
                  class="border-t border-line-subtle text-fg-secondary"
                >
                  <td class="py-1 pr-3">{{ t.sourceTable }}</td>
                  <td class="py-1 pr-3">{{ t.targetTable }}</td>
                  <td class="py-1 pr-3">{{ t.total }}</td>
                  <td class="py-1 pr-3">{{ t.imported }}</td>
                  <td class="py-1">{{ t.skipped }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p
            v-if="report.ok && report.totalRows === 0 && report.tables.length > 0"
            class="text-xs text-fg-muted"
          >
            旧库没有需要导入的新数据。
          </p>
        </div>
      </div>

      <NModal
        v-model:show="showOverwriteConfirm"
        preset="card"
        class="max-w-md"
        title="确认覆盖导入"
      >
        <p class="text-sm text-fg-secondary">
          覆盖模式会用旧版 Frond 中主键相同的记录覆盖当前应用的数据（偏好同样以旧库为准），当前库中旧库没有的记录会保留。
        </p>
        <p class="mt-2 text-xs text-fg-muted">
          导入前会自动备份当前应用域数据库（leaf-app.db），如结果不符合预期可从备份恢复。
        </p>
        <template #footer>
          <div class="flex justify-end gap-2">
            <NButton size="small" @click="showOverwriteConfirm = false">取消</NButton>
            <NButton size="small" type="warning" @click="confirmOverwriteImport">
              确认覆盖导入
            </NButton>
          </div>
        </template>
      </NModal>
    </section>

    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="mb-2">
        <h3 class="text-sm font-semibold text-fg-primary">应用域数据库</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          Leaf 采用双域单连接：资源库数据（leaf.db）与效率模块数据（leaf-app.db）相互隔离。
        </p>
      </div>
      <div v-if="appInfo" class="space-y-1.5 text-xs">
        <div class="flex gap-2">
          <span class="w-20 shrink-0 text-fg-muted">应用域</span>
          <span class="break-all text-fg-secondary">{{ appInfo.appDbPath }}</span>
        </div>
        <div class="flex gap-2">
          <span class="w-20 shrink-0 text-fg-muted">资源库域</span>
          <span class="break-all text-fg-secondary">{{ appInfo.libraryDbPath }}</span>
        </div>
        <div class="flex gap-2">
          <span class="w-20 shrink-0 text-fg-muted">平台</span>
          <span class="text-fg-secondary">{{ appInfo.platform }}</span>
        </div>
      </div>
      <div v-else class="text-xs text-fg-muted">读取中…</div>
    </section>
  </div>
</template>
