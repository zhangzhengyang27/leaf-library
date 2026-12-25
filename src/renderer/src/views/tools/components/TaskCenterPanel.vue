<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NTag } from 'naive-ui'
import {
  MEDIA_TOOL_LABELS,
  isTerminalMediaJobState,
  type MediaJobProgress,
  type MediaJobState,
  type MediaToolProcessedItem
} from '@shared/mediaTools'
import { useMediaTaskCenter, useMediaToolOutputActions } from '../useMediaTools'

type BadgeVariant = 'brand' | 'success' | 'warning' | 'danger' | 'neutral'

const STATUS_META: Record<MediaJobState, { label: string; variant: BadgeVariant }> = {
  queued: { label: '排队中', variant: 'neutral' },
  running: { label: '运行中', variant: 'brand' },
  done: { label: '已完成', variant: 'success' },
  cancelled: { label: '已取消', variant: 'warning' },
  failed: { label: '失败', variant: 'danger' }
}

/** D-034 迁 Naive UI：UBadge variant → NTag type */
const BADGE_TYPE: Record<BadgeVariant, 'default' | 'info' | 'success' | 'warning' | 'error'> = {
  brand: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'error',
  neutral: 'default'
}

const OPTION_LABELS: Record<string, string> = {
  format: '格式',
  quality: '质量',
  maxEdge: '最长边',
  maxHeight: '最高',
  codec: '编码',
  crf: 'CRF',
  width: '宽度',
  startTime: '起点',
  duration: '时长',
  fps: '帧率',
  targetFormat: '目标格式',
  bitrateKbps: '码率',
  mode: '模式',
  value: '数值',
  scalePercent: '缩放',
  allowUpscale: '允许放大'
}

const router = useRouter()
const { activeJobs, historyJobs, refresh, cancel, retry } = useMediaTaskCenter()
const { viewOutput, openOutputFolder } = useMediaToolOutputActions()
const retryingJobId = ref<string | null>(null)

const runningCount = computed(
  () => activeJobs.value.filter((job) => job.state === 'running').length
)
const queuedCount = computed(() => activeJobs.value.filter((job) => job.state === 'queued').length)

/** 进行中排前、历史在后；组内按创建时间倒序 */
const displayJobs = computed<MediaJobProgress[]>(() => [
  ...activeJobs.value,
  ...historyJobs.value
    .slice()
    .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt))
])

onMounted(() => {
  void refresh()
})

function isActive(job: MediaJobProgress): boolean {
  return job.state === 'queued' || job.state === 'running'
}

function formatClock(ts: number | undefined): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
}

function formatDuration(job: MediaJobProgress): string {
  if (!job.startedAt || !job.finishedAt) return ''
  const seconds = Math.max(0, (job.finishedAt - job.startedAt) / 1000)
  if (seconds < 1) return '<1 秒'
  if (seconds < 60) return `${Math.round(seconds)} 秒`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  return `${minutes} 分 ${rest} 秒`
}

function describeRequest(job: MediaJobProgress): string {
  const count = new Set(job.request.ids).size
  if (!('options' in job.request) || !job.request.options) {
    return `清理 ${count} 项元数据`
  }
  const entries = Object.entries(job.request.options).filter(
    ([, value]) => value !== undefined && value !== null && value !== ''
  )
  const parts = entries.slice(0, 5).map(([key, value]) => {
    const label = OPTION_LABELS[key] ?? key
    const text = typeof value === 'boolean' ? (value ? '是' : '否') : String(value)
    return `${label} ${text}`
  })
  const suffix = entries.length > 5 ? ' 等' : ''
  return `${count} 项${parts.length > 0 ? ` · ${parts.join(' / ')}${suffix}` : ''}`
}

function percentOf(job: MediaJobProgress): number {
  if (job.total <= 0) return 0
  return Math.min(100, Math.round((job.completed / job.total) * 100))
}

function progressText(job: MediaJobProgress): string {
  if (job.state === 'queued') return `排队中，共 ${job.total} 项，等待当前任务完成…`
  if (job.state === 'running') {
    if (job.cancelling) return `正在取消…（已完成 ${job.completed}/${job.total}）`
    const file = job.currentFile ? ` · ${job.currentFile}` : ''
    return `正在处理 ${job.completed}/${job.total} 项${file}`
  }
  return ''
}

function statusVariant(job: MediaJobProgress): BadgeVariant {
  return STATUS_META[job.state].variant
}

function statusLabel(job: MediaJobProgress): string {
  return STATUS_META[job.state].label
}

function resultLine(job: MediaJobProgress): string {
  const result = job.result
  if (!result) return ''
  const parts: string[] = []
  if (result.processed.length > 0) parts.push(`生成 ${result.processed.length} 个副本`)
  if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 项`)
  if (result.failed.length > 0) parts.push(`失败 ${result.failed.length} 项`)
  if (job.state === 'cancelled') {
    return result.processed.length > 0
      ? `任务已取消，已保留 ${result.processed.length} 个副本`
      : '任务已取消，未生成新副本'
  }
  return parts.length > 0 ? parts.join(' · ') : '没有可处理的素材'
}

function outputNames(job: MediaJobProgress): string {
  const processed = job.result?.processed ?? []
  if (processed.length === 0) return ''
  const names = processed.map((item) => item.outputName)
  return `${names.slice(0, 3).join('、')}${names.length > 3 ? ' 等' : ''}`
}

function primaryOutput(job: MediaJobProgress): MediaToolProcessedItem | null {
  return job.result?.processed[0] ?? null
}

function retryLabel(job: MediaJobProgress): string {
  return job.state === 'done' ? '再次运行' : '重试'
}

function openToolById(tool: MediaJobProgress['tool']): void {
  void router.push({ path: '/tools', query: { tool } })
}

function openTool(job: MediaJobProgress): void {
  openToolById(job.tool)
}

function handleOpenFolder(item: MediaToolProcessedItem): void {
  void openOutputFolder(item)
}

async function onRetry(job: MediaJobProgress): Promise<void> {
  if (retryingJobId.value || !isTerminalMediaJobState(job.state)) return
  retryingJobId.value = job.jobId
  try {
    await retry(job)
  } finally {
    retryingJobId.value = null
  }
}
</script>

<template>
  <div class="app-scroll h-full min-h-0 overflow-y-auto bg-surface-0 p-5">
    <section class="max-w-3xl">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <h3 class="text-sm font-medium text-fg-primary">媒体任务</h3>
          <p class="mt-1 text-xs leading-6 text-fg-secondary">
            统一查看图片/音视频工具的排队、运行与历史任务。任务串行执行，完成后结果保留约 30
            分钟；失败或取消的任务可按原参数一键重试。
          </p>
        </div>
        <NButton size="small" quaternary data-testid="task-center-refresh" @click="refresh">
          刷新
        </NButton>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <NTag
          :type="BADGE_TYPE[runningCount > 0 ? 'brand' : 'neutral']"
          :bordered="false"
          size="small"
        >
          运行中 {{ runningCount }}
        </NTag>
        <NTag
          :type="BADGE_TYPE[queuedCount > 0 ? 'warning' : 'neutral']"
          :bordered="false"
          size="small"
        >
          排队中 {{ queuedCount }}
        </NTag>
        <NTag :bordered="false" size="small">历史 {{ historyJobs.length }}</NTag>
      </div>

      <div
        v-if="displayJobs.length === 0"
        class="mt-4 rounded-lg border border-dashed border-line-default bg-surface-1 p-6 text-center"
        data-testid="task-center-empty"
      >
        <p class="text-xs font-medium text-fg-secondary">暂无媒体任务</p>
        <p class="mt-1.5 text-[11px] leading-5 text-fg-tertiary">
          在「图片压缩 / 格式转换 / 视频转码 / 视频转
          GIF」等工具中执行任务后，会在这里统一显示进度与历史记录。
        </p>
        <NButton size="small" quaternary class="mt-2" @click="openToolById('image-compress')">
          去图片压缩工具
        </NButton>
      </div>

      <ul v-else class="mt-4 space-y-2.5" data-testid="task-center-list">
        <li
          v-for="job in displayJobs"
          :key="job.jobId"
          class="rounded-lg border border-line-subtle bg-surface-2 p-4"
          data-testid="task-center-job"
          :data-job-state="job.state"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <NTag :type="BADGE_TYPE[statusVariant(job)]" :bordered="false" size="small">
                {{ statusLabel(job) }}
              </NTag>
              <p class="truncate text-xs font-medium text-fg-primary">
                {{ MEDIA_TOOL_LABELS[job.tool] }}
              </p>
              <span class="text-[11px] text-fg-tertiary">{{ describeRequest(job) }}</span>
            </div>
            <span class="shrink-0 text-[11px] text-fg-tertiary">
              {{ formatClock(job.createdAt) }}
              <template v-if="formatDuration(job)"> · 耗时 {{ formatDuration(job) }}</template>
            </span>
          </div>

          <!-- 排队 / 运行进度 -->
          <div v-if="isActive(job)" class="mt-3" data-testid="task-center-progress">
            <div class="flex items-center justify-between gap-2">
              <p
                class="min-w-0 truncate text-[11px] text-fg-secondary"
                role="status"
                aria-live="polite"
              >
                {{ progressText(job) }}
              </p>
              <NButton
                v-if="!job.cancelling"
                size="small"
                quaternary
                data-testid="task-center-cancel"
                @click="cancel(job.jobId)"
              >
                取消
              </NButton>
            </div>
            <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
              <div
                class="h-full rounded-full bg-brand-500 transition-all"
                :style="{ width: `${job.state === 'running' ? percentOf(job) : 0}%` }"
              />
            </div>
          </div>

          <!-- 终态摘要 -->
          <div v-else class="mt-2.5 text-[11px] leading-5">
            <p v-if="job.state === 'failed'" class="text-danger" data-testid="task-center-error">
              {{ job.error || '任务执行失败' }}
            </p>
            <template v-else>
              <p
                class="text-fg-secondary"
                :class="job.state === 'cancelled' ? 'text-warning' : ''"
                data-testid="task-center-result"
              >
                {{ resultLine(job) }}
              </p>
              <p v-if="outputNames(job)" class="mt-0.5 text-fg-tertiary">
                产物：{{ outputNames(job) }}
              </p>
              <ul
                v-if="job.result && job.result.failed.length > 0"
                class="mt-1 space-y-0.5 text-warning"
              >
                <li v-for="item in job.result.failed.slice(0, 3)" :key="item.sourceId">
                  {{ item.fileName || '素材' }}：{{ item.reason }}
                </li>
              </ul>
            </template>
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <NButton
              v-if="!isActive(job)"
              size="small"
              secondary
              :loading="retryingJobId === job.jobId"
              data-testid="task-center-retry"
              @click="onRetry(job)"
            >
              {{ retryLabel(job) }}
            </NButton>
            <NButton
              size="small"
              quaternary
              data-testid="task-center-open-tool"
              @click="openTool(job)"
            >
              打开工具
            </NButton>
            <template v-if="primaryOutput(job)">
              <NButton
                size="small"
                quaternary
                data-testid="task-center-view-output"
                @click="viewOutput(primaryOutput(job)!)"
              >
                查看产物
              </NButton>
              <NButton
                v-if="primaryOutput(job)?.outputPath"
                size="small"
                quaternary
                data-testid="task-center-open-folder"
                @click="handleOpenFolder(primaryOutput(job)!)"
              >
                打开所在文件夹
              </NButton>
            </template>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
