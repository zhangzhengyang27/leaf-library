import { computed, onMounted, ref, type ComputedRef, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@composables/useToast'
import {
  MEDIA_TOOL_LABELS,
  isTerminalMediaJobState,
  type MediaJobHandle,
  type MediaJobProgress,
  type MediaToolBatchResult,
  type MediaToolKind,
  type MediaToolProcessedItem,
  type MediaToolRequest,
  type MediaToolsCapabilities
} from '@shared/mediaTools'
import type { Photo } from '@renderer/types/photo'
import { useOperationLog } from '../photos/composables/useOperationLog'
import { usePhotoData } from '../photos/composables/usePhotoData'
import { usePhotoSelection } from '../photos/composables/usePhotoSelection'

export interface MediaToolStats {
  processedCount: number
  failedCount: number
  skipped: number
  totalBefore: number
  totalAfter: number
  savedPercent: number
  failed: MediaToolBatchResult['failed']
  outputNames: string[]
  outputs: MediaToolProcessedItem[]
}

/** 工具箱媒体类面板共用的「当前选中素材 + 可处理范围」派生逻辑 */
export function useMediaToolSelection(eligiblePredicate: (photo: Photo) => boolean): {
  selectedIds: Ref<string[]>
  selectedCount: ComputedRef<number>
  eligiblePhotos: ComputedRef<Photo[]>
  skippedCount: ComputedRef<number>
} {
  const data = usePhotoData()
  const { selectedIds } = usePhotoSelection()

  onMounted(() => {
    if (data.allPhotos.value.length === 0) void data.loadPhotos()
  })

  const selectedCount = computed(() => selectedIds.value.length)
  const selectedPhotos = computed<Photo[]>(() =>
    selectedIds.value.length > 0 ? data.byIds(selectedIds.value) : []
  )
  const eligiblePhotos = computed<Photo[]>(() => selectedPhotos.value.filter(eligiblePredicate))
  const skippedCount = computed(() =>
    Math.max(0, selectedCount.value - eligiblePhotos.value.length)
  )

  return { selectedIds, selectedCount, eligiblePhotos, skippedCount }
}

// ── 后台任务 store（模块级单例：切工具/切页后任务继续跑，回到面板可恢复进度与结果） ──

const jobs = ref<MediaJobProgress[]>([])
const capabilities = ref<MediaToolsCapabilities | null>(null)
const notifiedJobs = new Set<string>()
let jobsInitPromise: Promise<void> | null = null
let capabilitiesPromise: Promise<void> | null = null

function cloneJob(job: MediaJobProgress): MediaJobProgress {
  return {
    ...job,
    result: job.result
      ? {
          ...job.result,
          processed: job.result.processed.map((item) => ({ ...item })),
          failed: job.result.failed.map((item) => ({ ...item }))
        }
      : undefined
  }
}

function notifyTerminalJob(job: MediaJobProgress): void {
  const toast = useToast()
  const result = job.result
  const processed = result?.processed ?? []
  const failed = result?.failed ?? []
  const skipped = result?.skipped ?? 0

  if (job.state === 'cancelled') {
    toast.info('已取消任务', {
      description:
        processed.length > 0 ? `已保留已生成的 ${processed.length} 个副本` : '未生成新副本'
    })
  } else if (job.state === 'failed') {
    toast.error('处理失败', { description: job.error ?? '媒体任务执行失败' })
  } else {
    const parts = [`生成 ${processed.length} 个副本`]
    if (skipped > 0) parts.push(`跳过 ${skipped} 项`)
    if (failed.length > 0) parts.push(`失败 ${failed.length} 项`)
    if (processed.length === 0 && failed.length === 0) {
      toast.warning('没有可处理的素材', {
        description: skipped > 0 ? `已跳过 ${skipped} 项不支持的素材` : undefined
      })
    } else if (failed.length > 0) {
      toast.warning(parts.join('，'), {
        description: failed
          .slice(0, 3)
          .map((item) => `${item.fileName || '素材'}：${item.reason}`)
          .join('；')
      })
    } else {
      toast.success(parts.join('，'))
    }
  }

  if (processed.length > 0) {
    const { logOperation } = useOperationLog()
    const names = processed.map((item) => item.outputName)
    logOperation({
      action: `media:${job.tool}`,
      label: `媒体工具 · ${MEDIA_TOOL_LABELS[job.tool]}`,
      detail: `生成 ${processed.length} 个副本：${names.slice(0, 3).join('、')}${names.length > 3 ? ' 等' : ''}${skipped > 0 ? `（跳过 ${skipped} 项）` : ''}`,
      affected: processed.length,
      undo: { kind: 'deletePhotos', ids: processed.map((item) => item.outputId) }
    })
    void usePhotoData()
      .loadPhotos()
      .catch(() => {
        /* 后台刷新失败不打断工具结果提示，回到素材库会再次加载 */
      })
  }
}

function upsertJob(job: MediaJobProgress, hydrate = false): void {
  const index = jobs.value.findIndex((item) => item.jobId === job.jobId)
  if (index >= 0) {
    const existing = jobs.value[index]
    // 乱序到达的旧快照（已终态之后又收到 running/queued）直接丢弃
    if (isTerminalMediaJobState(existing.state) && !isTerminalMediaJobState(job.state)) return
    const next = [...jobs.value]
    next[index] = cloneJob(job)
    jobs.value = next
  } else {
    jobs.value = [...jobs.value, cloneJob(job)]
  }
  if (!isTerminalMediaJobState(job.state)) return
  if (notifiedJobs.has(job.jobId)) return
  notifiedJobs.add(job.jobId)
  if (!hydrate) notifyTerminalJob(job)
}

function ensureMediaToolsStore(): Promise<void> {
  if (!jobsInitPromise) {
    jobsInitPromise = (async () => {
      window.api.mediaTools.onProgress((progress) => upsertJob(progress))
      try {
        const list = await window.api.mediaTools.list()
        for (const job of list) {
          if (!jobs.value.some((item) => item.jobId === job.jobId)) upsertJob(job, true)
        }
      } catch {
        /* 主进程暂未就绪：忽略，后续事件到达仍会更新 */
      }
    })()
  }
  return jobsInitPromise
}

function upsertPlaceholder(request: MediaToolRequest, handle: MediaJobHandle): void {
  if (jobs.value.some((item) => item.jobId === handle.jobId)) return
  const placeholder: MediaJobProgress = {
    jobId: handle.jobId,
    tool: request.tool,
    state: 'queued',
    total: handle.total,
    completed: 0,
    processed: 0,
    failed: 0,
    skipped: 0,
    createdAt: Date.now()
  }
  upsertJob(placeholder, true)
}

/** 探测媒体工具可选能力（ExifTool 等），结果全局缓存一次 */
export function useMediaToolCapabilities(): { capabilities: Ref<MediaToolsCapabilities | null> } {
  onMounted(() => {
    if (!capabilitiesPromise) {
      capabilitiesPromise = window.api.mediaTools
        .capabilities()
        .then((result) => {
          capabilities.value = result
        })
        .catch(() => {
          capabilities.value = { exiftoolAvailable: false }
        })
    }
  })
  return { capabilities }
}

/** 工具箱媒体类面板共用的后台任务提交、进度、取消与统计 */
export function useMediaToolRun(kind: MediaToolKind): {
  activeJob: ComputedRef<MediaJobProgress | null>
  latestJob: ComputedRef<MediaJobProgress | null>
  running: ComputedRef<boolean>
  stats: ComputedRef<MediaToolStats | null>
  execute: (request: MediaToolRequest) => Promise<void>
  cancel: (jobId: string) => Promise<void>
} {
  const toast = useToast()
  void ensureMediaToolsStore()

  const toolJobs = computed<MediaJobProgress[]>(() =>
    jobs.value
      .filter((job) => job.tool === kind)
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
  )
  const activeJob = computed<MediaJobProgress | null>(
    () => toolJobs.value.find((job) => job.state === 'queued' || job.state === 'running') ?? null
  )
  const latestJob = computed<MediaJobProgress | null>(() => toolJobs.value[0] ?? null)
  const latestFinished = computed<MediaJobProgress | null>(
    () => toolJobs.value.find((job) => isTerminalMediaJobState(job.state)) ?? null
  )
  const running = computed<boolean>(() => activeJob.value !== null)

  const stats = computed<MediaToolStats | null>(() => {
    const result = latestFinished.value?.result
    if (!result) return null
    const processed = result.processed as MediaToolProcessedItem[]
    const totalBefore = processed.reduce((sum, item) => sum + (item.beforeBytes || 0), 0)
    const totalAfter = processed.reduce((sum, item) => sum + (item.afterBytes || 0), 0)
    const savedPercent =
      totalBefore > 0 && totalAfter < totalBefore
        ? Math.round((1 - totalAfter / totalBefore) * 100)
        : 0
    return {
      processedCount: processed.length,
      failedCount: result.failed.length,
      skipped: result.skipped,
      totalBefore,
      totalAfter,
      savedPercent,
      failed: result.failed,
      outputNames: processed.map((item) => item.outputName).slice(0, 3),
      outputs: processed
    }
  })

  async function execute(request: MediaToolRequest): Promise<void> {
    if (activeJob.value) return
    try {
      const handle = await window.api.mediaTools.start(request)
      upsertPlaceholder(request, handle)
    } catch (error) {
      toast.error('无法启动任务', { description: (error as Error).message })
    }
  }

  async function cancel(jobId: string): Promise<void> {
    try {
      await window.api.mediaTools.cancel(jobId)
    } catch (error) {
      toast.error('取消任务失败', { description: (error as Error).message })
    }
  }

  return { activeJob, latestJob, running, stats, execute, cancel }
}

/** 结果摘要里的「在素材库查看 / 打开所在文件夹」动作 */
export function useMediaToolOutputActions(): {
  viewOutput: (item: MediaToolProcessedItem) => void
  openOutputFolder: (item: MediaToolProcessedItem) => Promise<void>
} {
  const router = useRouter()
  const toast = useToast()

  function viewOutput(item: MediaToolProcessedItem): void {
    const selection = usePhotoSelection()
    selection.clearSelection()
    selection.handleSelectPhoto(item.outputId, true)
    void router.push('/photos')
  }

  async function openOutputFolder(item: MediaToolProcessedItem): Promise<void> {
    try {
      if (!item.outputPath) throw new Error('缺少输出文件路径')
      await window.api.photos.showInFolder(item.outputPath)
    } catch (error) {
      toast.error('无法打开所在文件夹', { description: (error as Error).message })
    }
  }

  return { viewOutput, openOutputFolder }
}
