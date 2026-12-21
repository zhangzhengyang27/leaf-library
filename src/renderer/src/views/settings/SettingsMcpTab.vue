<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NInput, NPopconfirm, NSelect, NSwitch, NTag } from 'naive-ui'
import { useToast } from '@composables/useToast'
import type { McpOverview } from '@shared/frond/wire/mcp'
import type { SettingsCtx } from './settingsCtx'
import SettingsMcpLocalSection from './SettingsMcpLocalSection.vue'

defineProps<{ ctx: SettingsCtx }>()

interface DraftServer {
  id: string
  label: string
  transport: 'stdio' | 'http'
  command: string
  argsText: string
  url: string
  envText: string
  headerText: string
  enabled: boolean
  policyText: string
}

const toast = useToast()
const overview = ref<McpOverview | null>(null)
const drafts = ref<DraftServer[]>([])
const loading = ref(false)
const saving = ref(false)
const busyId = ref('')

const TRANSPORT_OPTIONS = [
  { label: 'stdio（本地进程）', value: 'stdio' },
  { label: 'HTTP（远程端点）', value: 'http' }
]

function parseArgs(text: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m[1] ?? m[2] ?? m[3] ?? '')
  return out.filter((x) => x !== '')
}

function parsePairs(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx <= 0) continue
    const key = trimmed.slice(0, idx).trim()
    const value = trimmed.slice(idx + 1).trim()
    if (key) out[key] = value
  }
  return out
}

function parseToolPolicy(d: DraftServer): Record<string, unknown> | null {
  const raw = d.policyText.trim()
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('必须是 JSON 对象，例如 {"default":"ask","tools":{"toolName":"allow"}}')
    }
    return parsed as Record<string, unknown>
  } catch (error) {
    throw new Error(`服务器「${d.label || d.id || '未命名'}」工具策略错误：${(error as Error).message}`)
  }
}

function toDraft(s: McpOverview['servers'][number]): DraftServer {
  return {
    id: s.id,
    label: s.label,
    transport: s.transport === 'http' ? 'http' : 'stdio',
    command: s.command,
    argsText: s.args.join(' '),
    url: s.url ?? '',
    envText: '',
    headerText: '',
    enabled: s.enabled,
    policyText: s.toolPolicy ? JSON.stringify(s.toolPolicy) : ''
  }
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const data = await window.api.frond.mcp.overview()
    overview.value = data
    drafts.value = data.servers.map(toDraft)
  } catch (error) {
    toast.error('读取 MCP 配置失败', { description: (error as Error).message })
  } finally {
    loading.value = false
  }
}

function addDraft(): void {
  drafts.value.push({
    id: '',
    label: '',
    transport: 'stdio',
    command: '',
    argsText: '',
    url: '',
    envText: '',
    headerText: '',
    enabled: true,
    policyText: ''
  })
}

function removeDraft(index: number): void {
  drafts.value.splice(index, 1)
}

async function save(): Promise<boolean> {
  saving.value = true
  try {
    const servers = drafts.value.map((d) => {
      const env = parsePairs(d.envText)
      const headers = parsePairs(d.headerText)
      const toolPolicy = parseToolPolicy(d)
      return {
        id: d.id.trim().toLowerCase(),
        label: d.label.trim() || d.id.trim(),
        transport: d.transport,
        command: d.transport === 'stdio' ? d.command.trim() : '',
        args: d.transport === 'stdio' ? parseArgs(d.argsText) : [],
        url: d.transport === 'http' ? d.url.trim() : '',
        enabled: d.enabled,
        ...(Object.keys(env).length > 0 ? { env } : {}),
        ...(d.transport === 'http' && Object.keys(headers).length > 0 ? { headers } : {}),
        ...(toolPolicy ? { toolPolicy } : {})
      }
    })
    const res = await window.api.frond.mcp.setServers({ servers })
    if (res.rejected.length > 0) {
      toast.warning('部分服务器配置被拒', {
        description: res.rejected.map((r) => `#${r.index + 1}：${r.reason}`).join('；')
      })
    } else {
      toast.success('MCP 配置已保存')
    }
    await load()
    return res.rejected.length === 0
  } catch (error) {
    toast.error('保存 MCP 配置失败', { description: (error as Error).message })
    return false
  } finally {
    saving.value = false
  }
}

async function connect(id: string): Promise<void> {
  if (!id) {
    toast.warning('请先填写服务器 id')
    return
  }
  if (!(await save())) return
  busyId.value = id
  try {
    const view = await window.api.frond.mcp.connect(id)
    if (view.status === 'ready') {
      toast.success(`已连接 ${view.label}`, { description: `${view.tools.length} 个工具可用` })
    } else {
      toast.error('连接失败', { description: view.error ?? '未知错误' })
    }
    await load()
  } catch (error) {
    toast.error('连接失败', { description: (error as Error).message })
  } finally {
    busyId.value = ''
  }
}

async function stop(id: string): Promise<void> {
  busyId.value = id
  try {
    await window.api.frond.mcp.stop(id)
    toast.success('已断开连接')
    await load()
  } catch (error) {
    toast.error('断开失败', { description: (error as Error).message })
  } finally {
    busyId.value = ''
  }
}

function statusOf(id: string): McpOverview['servers'][number] | undefined {
  return overview.value?.servers.find((s) => s.id === id)
}

function statusLabel(status: string): string {
  if (status === 'ready') return '已连接'
  if (status === 'connecting') return '连接中'
  if (status === 'error') return '错误'
  return '未连接'
}

function statusType(status: string): 'success' | 'info' | 'warning' | 'error' | 'default' {
  if (status === 'ready') return 'success'
  if (status === 'connecting') return 'info'
  if (status === 'error') return 'error'
  return 'default'
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="space-y-4" data-testid="settings-mcp">
    <SettingsMcpLocalSection :ctx="ctx" />

    <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
      <div class="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 class="text-sm font-semibold text-fg-primary">外部 MCP 客户端（连接工具服务器）</h3>
          <p class="mt-0.5 text-xs text-fg-muted">
            连接自有的 MCP 服务器（stdio 本地进程或 HTTP 端点），服务器工具可在胶囊启动器输入
            &gt;
            搜索并执行。首次连接或配置变更后会弹出系统确认，确认后才启动进程；单次工具调用默认需人工确认（可在每个服务器的工具策略
            JSON 按工具设置 allow/ask/disable，破坏性工具不可绕过审批）。
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <NButton size="small" :loading="loading" @click="load">刷新</NButton>
          <NButton size="small" @click="addDraft">新增服务器</NButton>
        </div>
      </div>

      <div
        v-if="drafts.length === 0 && !loading"
        class="rounded-lg border border-dashed border-line-subtle p-5 text-center text-xs text-fg-muted"
      >
        还没有 MCP 服务器。点击「新增服务器」填写本地命令或 HTTP 端点。
      </div>

      <div class="space-y-3">
        <div
          v-for="(d, index) in drafts"
          :key="`${index}-${d.id}`"
          class="rounded-lg border border-line-subtle bg-surface-2 p-3"
        >
          <div class="mb-2 flex items-center gap-2">
            <NTag
              v-if="statusOf(d.id)"
              size="small"
              :type="statusType(statusOf(d.id)?.status ?? 'stopped')"
            >
              {{ statusLabel(statusOf(d.id)?.status ?? 'stopped') }}
            </NTag>
            <span class="min-w-0 flex-1 truncate text-xs text-fg-muted">
              {{ d.id || '（未命名服务器）' }}
            </span>
            <NSwitch v-model:value="d.enabled" size="small" />
            <NPopconfirm @positive-click="removeDraft(index)">
              <template #trigger>
                <NButton size="tiny" quaternary type="error">删除</NButton>
              </template>
              删除该服务器配置？
            </NPopconfirm>
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <NInput v-model:value="d.id" size="small" placeholder="id（小写字母数字-_）" />
            <NInput v-model:value="d.label" size="small" placeholder="显示名称" />
            <NSelect v-model:value="d.transport" size="small" :options="TRANSPORT_OPTIONS" />
          </div>

          <div v-if="d.transport === 'stdio'" class="mt-2 space-y-2">
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <NInput
                v-model:value="d.command"
                size="small"
                placeholder="可执行文件路径，如 npx / node"
              />
              <NInput
                v-model:value="d.argsText"
                size="small"
                placeholder="参数（空格分隔，可用引号）"
              />
            </div>
            <NInput
              v-model:value="d.envText"
              type="textarea"
              size="small"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder="环境变量 KEY=VALUE，每行一条；留空表示保持已保存的 env 不变"
            />
          </div>

          <div v-else class="mt-2 space-y-2">
            <NInput v-model:value="d.url" size="small" placeholder="https://example.com/mcp" />
            <NInput
              v-model:value="d.headerText"
              type="textarea"
              size="small"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder="请求头 Header=Value，每行一条；留空表示保持已保存的 headers 不变"
            />
          </div>

          <div class="mt-2">
            <NInput
              v-model:value="d.policyText"
              type="textarea"
              size="small"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder='工具策略 JSON（可选）：{"default":"ask","tools":{"toolName":"allow|ask|disable"}}'
            />
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <NButton
              v-if="statusOf(d.id)?.status === 'ready'"
              size="small"
              :loading="busyId === d.id"
              @click="stop(d.id)"
            >
              断开
            </NButton>
            <NButton
              v-else
              size="small"
              type="primary"
              :loading="busyId === d.id"
              @click="connect(d.id)"
            >
              保存并连接
            </NButton>
            <span v-if="statusOf(d.id)?.error" class="text-xs text-danger-500">
              {{ statusOf(d.id)?.error }}
            </span>
          </div>

          <div
            v-if="statusOf(d.id) && (statusOf(d.id)?.tools.length ?? 0) > 0"
            class="mt-2 border-t border-line-subtle pt-2"
          >
            <div class="mb-1 text-xs text-fg-muted">
              可用工具（{{ statusOf(d.id)?.tools.length ?? 0 }}）
            </div>
            <div class="flex flex-wrap gap-1.5">
              <NTag
                v-for="t in statusOf(d.id)?.tools ?? []"
                :key="t.name"
                size="small"
                :bordered="false"
              >
                {{ t.name }}
              </NTag>
            </div>
          </div>
          <div v-if="statusOf(d.id)?.skipped" class="mt-1 text-xs text-fg-muted">
            另有 {{ statusOf(d.id)?.skipped }} 个非法工具已忽略
          </div>
        </div>
      </div>

      <div
        v-if="drafts.length > 0"
        class="mt-4 flex items-center gap-2 border-t border-line-subtle pt-3"
      >
        <NButton size="small" type="primary" :loading="saving" @click="save">保存全部配置</NButton>
        <span class="text-xs text-fg-muted">
          凭据（env / headers）只保存在本机应用域数据库，不会回显到界面。
        </span>
      </div>
    </section>
  </div>
</template>
