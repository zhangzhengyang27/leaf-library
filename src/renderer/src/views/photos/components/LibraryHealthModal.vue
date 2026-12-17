/** * A-05 / A-06：库体检与存储分析弹窗。 *
只读展示；唯一写动作是复用现有“重新扫描断链”，不在这里删文件。 */
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useToast } from '@composables/useToast'
import { ANALYSIS_STAGE_LABELS, type AnalysisStage } from '@shared/analysis'

const props = defineProps<{ open?: boolean; embedded?: boolean }>()
const emit = defineEmits<{
  close: []
  openDuplicates: []
  openSmartAlbum: [
    view: {
      missing?: boolean
      thumbFailed?: boolean
      thumbPending?: boolean
      vectorMissing?: boolean
      analysisFailed?: boolean
    }
  ]
}>()

type Report = Awaited<ReturnType<typeof window.api.libraryHealth.getReport>>

const loading = ref(false)
const error = ref('')
const report = ref<Report | null>(null)
const busyAction = ref('')
type DbCheck = Awaited<ReturnType<typeof window.api.libraryHealth.checkDb>>
const dbCheck = ref<DbCheck | null>(null)
const dbBusy = ref<'check' | 'optimize' | 'vacuum' | ''>('')
const dbMsg = ref('')
const autoCheck = ref<Awaited<ReturnType<typeof window.api.libraryHealth.getAutoCheck>> | null>(
  null
)
const cacheBusy = ref(false)
const cacheMsg = ref('')
const thumbLimitMb = ref(2048)
const thumbLastAutoAt = ref(0)
const rebuildBusy = ref(false)
const analysisStageFilter = ref<'all' | AnalysisStage>('all')
const analysisBusy = ref('')
const filteredAnalysisFailures = computed(() => {
  const list = report.value?.analysisFailures ?? []
  return analysisStageFilter.value === 'all'
    ? list
    : list.filter((f) => f.stage === analysisStageFilter.value)
})

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = bytes
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i += 1
  }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`
}

function formatDate(ts: number | null): string {
  if (!ts) return '从未'
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const maxKindBytes = computed(() =>
  Math.max(1, ...(report.value?.storage.byKind.map((b) => b.bytes) ?? [0]))
)
const maxFolderBytes = computed(() =>
  Math.max(1, ...(report.value?.storage.byFolder.map((b) => b.bytes) ?? [0]))
)
const maxExtBytes = computed(() =>
  Math.max(1, ...(report.value?.storage.byExt.map((b) => b.bytes) ?? [0]))
)

const kindLabel: Record<string, string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
  document: '文档',
  font: '字体',
  other: '其它'
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    report.value = await window.api.libraryHealth.getReport()
    autoCheck.value = await window.api.libraryHealth.getAutoCheck()
    const thumbCfg = await window.api.libraryHealth.getThumbCacheConfig()
    thumbLimitMb.value = thumbCfg.limitMb
    thumbLastAutoAt.value = thumbCfg.lastAutoPruneAt
  } catch (e) {
    error.value = (e as Error).message || '读取失败'
  } finally {
    loading.value = false
  }
}

watch(
  () => props.open || props.embedded,
  (visible) => {
    if (visible) void load()
  },
  { immediate: true }
)

async function runAction(
  action: 'rescanMissing' | 'openDuplicates' | 'pruneOrphans'
): Promise<void> {
  if (action === 'openDuplicates') {
    emit('openDuplicates')
    emit('close')
    return
  }
  if (action === 'pruneOrphans') {
    await runPruneCache()
    return
  }
  busyAction.value = action
  try {
    await window.api.storage.scanMissing()
    useToast().success('断链扫描完成', { description: '报告已刷新' })
    await load()
  } catch (e) {
    useToast().error('扫描失败', { description: (e as Error).message })
  } finally {
    busyAction.value = ''
  }
}

/** A-05：把问题项下推成只读临时智能夹，不保存、不改库 */
function openIssueView(issue: {
  view?: {
    missing?: boolean
    thumbFailed?: boolean
    thumbPending?: boolean
    vectorMissing?: boolean
    analysisFailed?: boolean
  }
}): void {
  if (!issue.view) return
  emit('openSmartAlbum', issue.view)
  emit('close')
}

async function runDbCheck(): Promise<void> {
  dbBusy.value = 'check'
  dbMsg.value = ''
  try {
    dbCheck.value = await window.api.libraryHealth.checkDb()
    dbMsg.value = dbCheck.value.ok ? '完整性检查通过' : '发现异常，请先导出备份再处理'
  } catch (e) {
    dbMsg.value = `检查失败：${(e as Error).message}`
  } finally {
    dbBusy.value = ''
  }
}

async function runOptimize(): Promise<void> {
  dbBusy.value = 'optimize'
  dbMsg.value = ''
  try {
    const r = await window.api.libraryHealth.optimizeDb()
    dbMsg.value = `整理完成，用时 ${r.elapsedMs}ms${
      r.checkpoint ? ` · WAL 已合并 ${r.checkpoint.checkpointed} 页` : ''
    }`
  } catch (e) {
    dbMsg.value = `整理失败：${(e as Error).message}`
  } finally {
    dbBusy.value = ''
  }
}

async function runVacuum(): Promise<void> {
  dbBusy.value = 'vacuum'
  dbMsg.value = ''
  try {
    const r = await window.api.libraryHealth.vacuumDb()
    if (r.skipped) {
      dbMsg.value = `未执行：${r.reason ?? '未达阈值'}（可回收 ${formatBytes(r.reclaimableBytes ?? 0)}）`
    } else {
      dbMsg.value = `VACUUM 完成，用时 ${r.elapsedMs ?? 0}ms；压缩前可回收 ${formatBytes(
        r.reclaimableBytesBefore ?? 0
      )}`
      dbCheck.value = await window.api.libraryHealth.checkDb()
    }
    autoCheck.value = await window.api.libraryHealth.getAutoCheck()
  } catch (e) {
    dbMsg.value = `压缩失败：${(e as Error).message}`
  } finally {
    dbBusy.value = ''
  }
}

async function runPruneCache(maxBytes?: number): Promise<void> {
  cacheBusy.value = true
  cacheMsg.value = ''
  try {
    const r = await window.api.libraryHealth.pruneThumbs(maxBytes ? { maxBytes } : undefined)
    cacheMsg.value = `已释放 ${formatBytes(r.freedBytes)}：孤儿目录 ${r.removedOrphanDirs} 个${
      r.removedFiles ? `，LRU 删除 ${r.removedFiles} 个文件` : ''
    }；缓存现有 ${formatBytes(r.totalBytes)}`
    await load()
  } catch (e) {
    cacheMsg.value = `清理失败：${(e as Error).message}`
  } finally {
    cacheBusy.value = false
  }
}

async function saveThumbLimit(): Promise<void> {
  cacheBusy.value = true
  cacheMsg.value = ''
  try {
    const r = await window.api.libraryHealth.setThumbCacheLimit(thumbLimitMb.value)
    thumbLimitMb.value = r.limitMb
    cacheMsg.value = `上限已设为 ${r.limitMb}MB；本次释放 ${formatBytes(r.result.freedBytes)}`
    await load()
  } catch (e) {
    cacheMsg.value = `保存失败：${(e as Error).message}`
  } finally {
    cacheBusy.value = false
  }
}

async function rebuildThumbs(): Promise<void> {
  rebuildBusy.value = true
  cacheMsg.value = ''
  try {
    const r = await window.api.libraryHealth.rebuildThumbs(200)
    cacheMsg.value = `重建完成：新生成 ${r.rebuilt} 张，失败 ${r.failed} 张，已有 ${r.skipped} 张`
    await load()
  } catch (e) {
    cacheMsg.value = `重建失败：${(e as Error).message}`
  } finally {
    rebuildBusy.value = false
  }
}

async function copyPath(path: string): Promise<void> {
  await window.api.photos.copyText(path)
  useToast().info('已复制路径')
}

async function retryFailure(item: {
  photoId: string
  stage: string
  fileName: string
}): Promise<void> {
  analysisBusy.value = `${item.photoId}:${item.stage}`
  try {
    const r = await window.api.photos.retryAnalysis(item.photoId, item.stage as AnalysisStage)
    if (r.ok) useToast().success('已重新排队', { description: item.fileName })
    else useToast().error('重试失败', { description: r.error ?? '未知错误' })
    await load()
  } catch (e) {
    useToast().error('重试失败', { description: (e as Error).message })
  } finally {
    analysisBusy.value = ''
  }
}

async function ignoreFailure(item: {
  photoId: string
  stage: string
  fileName: string
}): Promise<void> {
  analysisBusy.value = `${item.photoId}:${item.stage}`
  try {
    const r = await window.api.photos.ignoreAnalysis(item.photoId, item.stage as AnalysisStage)
    if (r.ok) useToast().success('已忽略', { description: item.fileName })
    else useToast().error('忽略失败', { description: r.error ?? '未知错误' })
    await load()
  } catch (e) {
    useToast().error('忽略失败', { description: (e as Error).message })
  } finally {
    analysisBusy.value = ''
  }
}
</script>

<template>
  <Teleport to="body" :disabled="embedded">
    <div
      v-if="open || embedded"
      :class="
        embedded
          ? 'flex h-full min-h-0 flex-col bg-surface-0'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6'
      "
      @click.self="!embedded && emit('close')"
    >
      <div
        :class="
          embedded
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line-default bg-surface-1 shadow-2xl'
        "
      >
        <div
          class="flex shrink-0 items-center justify-between border-b border-line-subtle px-5 py-3"
        >
          <div>
            <div class="text-base font-medium text-fg-primary">库体检与存储分析</div>
            <div v-if="report" class="mt-0.5 text-[11px] text-fg-muted">
              {{ report.libraryName }} · {{ report.root }}
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
              :disabled="loading"
              @click="load"
            >
              {{ loading ? '扫描中…' : '重新体检' }}
            </button>
            <button
              v-if="!embedded"
              type="button"
              class="rounded-md px-2 py-1 text-lg leading-none text-fg-muted hover:bg-surface-hover hover:text-fg-primary"
              title="关闭"
              @click="emit('close')"
            >
              ×
            </button>
          </div>
        </div>

        <div v-if="error" class="p-8 text-center text-sm text-danger-600">{{ error }}</div>
        <div v-else-if="loading && !report" class="p-10 text-center text-sm text-fg-muted">
          正在统计库内文件与缓存…
        </div>

        <div v-else-if="report" class="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <!-- 总览 -->
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div class="rounded-lg border border-line-subtle bg-surface-2 p-3">
              <div class="text-[11px] text-fg-muted">素材总数</div>
              <div class="mt-1 text-xl font-medium text-fg-primary">
                {{ report.totals.photos.toLocaleString() }}
              </div>
              <div class="text-[11px] text-fg-secondary">
                {{ formatBytes(report.totals.bytes) }}
              </div>
            </div>
            <div class="rounded-lg border border-line-subtle bg-surface-2 p-3">
              <div class="text-[11px] text-fg-muted">回收站</div>
              <div class="mt-1 text-xl font-medium text-fg-primary">
                {{ report.totals.trashPhotos.toLocaleString() }}
              </div>
              <div class="text-[11px] text-fg-secondary">
                {{ formatBytes(report.totals.trashBytes) }} · 可清理
              </div>
            </div>
            <div class="rounded-lg border border-line-subtle bg-surface-2 p-3">
              <div class="text-[11px] text-fg-muted">数据库 + 备份</div>
              <div class="mt-1 text-xl font-medium text-fg-primary">
                {{ formatBytes(report.totals.dbBytes + report.totals.backupBytes) }}
              </div>
              <div class="text-[11px] text-fg-secondary">
                库 {{ formatBytes(report.totals.dbBytes) }} / 备份
                {{ formatBytes(report.totals.backupBytes) }}
              </div>
            </div>
            <div class="rounded-lg border border-line-subtle bg-surface-2 p-3">
              <div class="text-[11px] text-fg-muted">缩略图缓存</div>
              <div class="mt-1 text-xl font-medium text-fg-primary">
                {{ formatBytes(report.storage.thumbBytes) }}
              </div>
              <div class="text-[11px] text-fg-secondary">
                {{ report.storage.thumbFiles.toLocaleString() }} 个文件
              </div>
            </div>
          </div>

          <!-- 问题清单 -->
          <section>
            <div class="mb-2 flex items-center justify-between">
              <h3 class="text-sm font-medium text-fg-primary">需要处理</h3>
              <span v-if="report.issues.length === 0" class="text-xs text-emerald-600">
                未发现明显问题
              </span>
            </div>
            <div
              v-if="report.issues.length === 0"
              class="rounded-lg bg-emerald-500/10 p-3 text-xs text-emerald-700"
            >
              断链、缩略图失败、重复与未建向量均为 0。建议定期体检并保留一份备份。
            </div>
            <div v-else class="space-y-2">
              <div
                v-for="issue in report.issues"
                :key="issue.key"
                class="flex items-start justify-between gap-3 rounded-lg border border-line-subtle p-3"
              >
                <div class="min-w-0">
                  <div class="text-sm text-fg-primary">
                    {{ issue.label }}
                    <span class="ml-1 font-medium text-amber-600">{{ issue.count }}</span>
                  </div>
                  <div class="mt-0.5 text-[11px] leading-5 text-fg-muted">{{ issue.hint }}</div>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    v-if="issue.view"
                    type="button"
                    class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
                    title="打开预置条件的智能夹编辑器，可先看匹配数量再决定是否保存"
                    @click="openIssueView(issue)"
                  >
                    筛选
                  </button>
                  <button
                    v-if="issue.action"
                    type="button"
                    class="shrink-0 rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                    :disabled="
                      busyAction === issue.action || (issue.action === 'pruneOrphans' && cacheBusy)
                    "
                    @click="runAction(issue.action)"
                  >
                    {{
                      issue.action === 'openDuplicates'
                        ? '打开查重'
                        : issue.action === 'pruneOrphans'
                          ? cacheBusy
                            ? '清理中…'
                            : '清理'
                          : busyAction === issue.action
                            ? '处理中…'
                            : '重新扫描'
                    }}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- E-10：分析失败明细（最多 50 条；可按阶段筛选并就地重试/忽略） -->
          <section v-if="report.analysisFailures?.length">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-medium text-fg-primary">分析失败明细</h3>
              <div class="flex items-center gap-2">
                <select
                  v-model="analysisStageFilter"
                  class="h-7 rounded-md border border-line-subtle bg-surface-1 px-2 text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
                >
                  <option value="all">全部阶段</option>
                  <option
                    v-for="(label, stage) in ANALYSIS_STAGE_LABELS"
                    :key="stage"
                    :value="stage"
                  >
                    {{ label }}
                  </option>
                </select>
                <span class="text-[11px] text-fg-muted">
                  {{ filteredAnalysisFailures.length }} / {{ report.analysisFailures.length }} 条
                </span>
              </div>
            </div>
            <div class="space-y-1.5">
              <div
                v-for="item in filteredAnalysisFailures"
                :key="`${item.photoId}-${item.stage}`"
                class="rounded-lg border border-line-subtle px-3 py-2"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="truncate text-xs text-fg-primary">{{ item.fileName }}</span>
                  <span class="shrink-0 text-[11px] text-danger">
                    {{ ANALYSIS_STAGE_LABELS[item.stage as AnalysisStage] ?? item.stage }}
                  </span>
                </div>
                <p class="mt-0.5 line-clamp-2 break-words text-[11px] leading-4 text-fg-muted">
                  {{ item.error || '未记录原因' }}
                </p>
                <p class="mt-0.5 truncate text-[10px] text-fg-tertiary" :title="item.filePath">
                  {{ item.filePath }}
                </p>
                <div class="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    class="rounded-md border border-line-default px-2 py-0.5 text-[11px] text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                    :disabled="analysisBusy === `${item.photoId}:${item.stage}`"
                    @click="retryFailure(item)"
                  >
                    重试
                  </button>
                  <button
                    type="button"
                    class="rounded-md border border-line-default px-2 py-0.5 text-[11px] text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                    :disabled="analysisBusy === `${item.photoId}:${item.stage}`"
                    @click="ignoreFailure(item)"
                  >
                    忽略
                  </button>
                </div>
              </div>
              <p v-if="filteredAnalysisFailures.length === 0" class="text-[11px] text-fg-muted">
                该阶段没有失败项。
              </p>
            </div>
          </section>

          <!-- 存储分布 -->
          <section class="grid gap-4 md:grid-cols-3">
            <div>
              <h3 class="mb-2 text-sm font-medium text-fg-primary">按类型</h3>
              <div class="space-y-2">
                <div v-for="b in report.storage.byKind" :key="b.label">
                  <div class="flex justify-between text-[11px] text-fg-secondary">
                    <span>{{ kindLabel[b.label] ?? b.label }} · {{ b.count }}</span>
                    <span>{{ formatBytes(b.bytes) }}</span>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div
                      class="h-full bg-brand-500"
                      :style="{ width: `${Math.max(2, (b.bytes / maxKindBytes) * 100)}%` }"
                    />
                  </div>
                </div>
                <div v-if="report.storage.byKind.length === 0" class="text-xs text-fg-muted">
                  暂无素材
                </div>
              </div>
            </div>
            <div>
              <h3 class="mb-2 text-sm font-medium text-fg-primary">按文件夹</h3>
              <div class="space-y-2">
                <div v-for="b in report.storage.byFolder" :key="b.label">
                  <div class="flex justify-between text-[11px] text-fg-secondary">
                    <span class="truncate pr-2">{{ b.label }} · {{ b.count }}</span>
                    <span>{{ formatBytes(b.bytes) }}</span>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div
                      class="h-full bg-sky-500"
                      :style="{ width: `${Math.max(2, (b.bytes / maxFolderBytes) * 100)}%` }"
                    />
                  </div>
                </div>
                <div v-if="report.storage.byFolder.length === 0" class="text-xs text-fg-muted">
                  暂无文件夹
                </div>
              </div>
            </div>
            <div>
              <h3 class="mb-2 text-sm font-medium text-fg-primary">按格式</h3>
              <div class="space-y-2">
                <div v-for="b in report.storage.byExt" :key="b.label">
                  <div class="flex justify-between text-[11px] text-fg-secondary">
                    <span>{{ b.label }} · {{ b.count }}</span>
                    <span>{{ formatBytes(b.bytes) }}</span>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div
                      class="h-full bg-violet-500"
                      :style="{ width: `${Math.max(2, (b.bytes / maxExtBytes) * 100)}%` }"
                    />
                  </div>
                </div>
                <div v-if="report.storage.byExt.length === 0" class="text-xs text-fg-muted">
                  暂无素材
                </div>
              </div>
            </div>
          </section>

          <!-- 最大文件 -->
          <section>
            <div class="mb-2 flex items-center justify-between">
              <h3 class="text-sm font-medium text-fg-primary">占用最大的 20 个文件</h3>
              <span class="text-[11px] text-fg-muted">点击可复制路径</span>
            </div>
            <div class="overflow-hidden rounded-lg border border-line-subtle">
              <button
                v-for="f in report.storage.topFiles"
                :key="f.id"
                type="button"
                class="flex w-full items-center justify-between gap-3 border-b border-line-subtle px-3 py-2 text-left last:border-b-0 hover:bg-surface-hover"
                :title="f.filePath"
                @click="copyPath(f.filePath)"
              >
                <span class="min-w-0 flex-1 truncate text-xs text-fg-primary">{{
                  f.fileName
                }}</span>
                <span class="shrink-0 text-[11px] text-fg-secondary">{{
                  formatBytes(f.size)
                }}</span>
              </button>
              <div v-if="report.storage.topFiles.length === 0" class="p-4 text-xs text-fg-muted">
                暂无素材
              </div>
            </div>
          </section>

          <!-- 备份与缓存 -->
          <section class="grid gap-3 md:grid-cols-2">
            <div class="rounded-lg border border-line-subtle p-3 text-xs text-fg-secondary">
              <div class="mb-1 font-medium text-fg-primary">备份</div>
              <div>
                {{ report.backup.enabled ? '自动备份已开启' : '自动备份未开启' }} · 每
                {{ report.backup.intervalDays }} 天 · 保留 {{ report.backup.keep }} 份
              </div>
              <div class="mt-1 text-fg-muted">
                上次备份 {{ formatDate(report.backup.lastAt) }} · 当前 {{ report.backup.count }} 份
                /
                {{ formatBytes(report.totals.backupBytes) }}
              </div>
            </div>
            <div class="rounded-lg border border-line-subtle p-3 text-xs text-fg-secondary">
              <div class="mb-1 font-medium text-fg-primary">缩略图缓存</div>
              <div>
                {{ report.storage.thumbFiles.toLocaleString() }} 个文件 ·
                {{ formatBytes(report.storage.thumbBytes) }}
              </div>
              <div class="mt-1 text-fg-muted">
                孤儿目录 {{ report.storage.orphanThumbDirs }} 个 ·
                {{ formatBytes(report.storage.orphanThumbBytes) }}
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <label class="text-[11px] text-fg-muted">上限</label>
                <input
                  v-model.number="thumbLimitMb"
                  type="number"
                  min="128"
                  max="10240"
                  class="h-7 w-20 rounded-md border border-line-default bg-surface-1 px-2 text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
                />
                <span class="text-[11px] text-fg-muted">MB</span>
                <button
                  type="button"
                  class="rounded-md border border-line-default px-2 py-1 text-[11px] text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                  :disabled="cacheBusy"
                  @click="saveThumbLimit"
                >
                  保存并整理
                </button>
                <button
                  type="button"
                  class="rounded-md border border-line-default px-2 py-1 text-[11px] text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                  :disabled="cacheBusy || rebuildBusy"
                  @click="rebuildThumbs"
                >
                  {{ rebuildBusy ? '重建中…' : '重建缺失缩略图' }}
                </button>
              </div>
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  class="rounded-md border border-line-default px-2 py-1 text-[11px] text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                  :disabled="cacheBusy"
                  @click="runPruneCache()"
                >
                  {{ cacheBusy ? '清理中…' : '清理孤儿缩略图' }}
                </button>
              </div>
              <p class="mt-1 text-[11px] text-fg-muted">
                自动整理：启动 90 秒后首次，之后每 6 小时检查、24 小时内最多一次（上次
                {{ formatDate(thumbLastAutoAt || null) }}）
              </p>
              <p v-if="cacheMsg" class="mt-1 text-[11px] text-fg-secondary">{{ cacheMsg }}</p>
            </div>
          </section>

          <!-- H-10：数据库完整性检查 / 整理 -->
          <section class="rounded-lg border border-line-subtle p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-medium text-fg-primary">数据库维护</h3>
                <p class="mt-0.5 text-[11px] text-fg-muted">
                  integrity_check + 外键检查；整理会执行 optimize 并合并 WAL，不删除素材。
                </p>
              </div>
              <div class="flex gap-2">
                <button
                  type="button"
                  class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                  :disabled="!!dbBusy"
                  @click="runDbCheck"
                >
                  {{ dbBusy === 'check' ? '检查中…' : '完整性检查' }}
                </button>
                <button
                  type="button"
                  class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                  :disabled="!!dbBusy"
                  @click="runOptimize"
                >
                  {{ dbBusy === 'optimize' ? '整理中…' : '整理数据库' }}
                </button>
                <button
                  type="button"
                  class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
                  :disabled="!!dbBusy"
                  @click="runVacuum"
                >
                  {{ dbBusy === 'vacuum' ? '压缩中…' : '压缩数据库' }}
                </button>
              </div>
            </div>
            <p v-if="autoCheck" class="mt-1 text-[11px] text-fg-muted">
              自动体检：每 {{ autoCheck.intervalDays }} 天一次 · 上次
              {{ formatDate(autoCheck.lastAt) }}
              <template v-if="autoCheck.ok === false">
                · <span class="text-danger-600">未通过</span>
              </template>
              <template v-else-if="autoCheck.ok === true"> · 通过</template>
            </p>
            <p
              v-if="dbMsg"
              class="mt-2 text-[11px]"
              :class="dbCheck && !dbCheck.ok ? 'text-danger-600' : 'text-fg-secondary'"
            >
              {{ dbMsg }}
            </p>
            <div v-if="dbCheck" class="mt-2 grid gap-1 text-[11px] text-fg-muted md:grid-cols-3">
              <span>完整性：{{ dbCheck.integrity.join(' / ') }}</span>
              <span>外键冲突：{{ dbCheck.foreignKeyViolations.length }}</span>
              <span>可回收空间：{{ formatBytes(dbCheck.reclaimableBytes) }}</span>
              <span>页数：{{ dbCheck.pageCount.toLocaleString() }}</span>
              <span>空闲页：{{ dbCheck.freelistPages.toLocaleString() }}</span>
              <span>耗时：{{ dbCheck.elapsedMs }}ms</span>
            </div>
            <div
              v-if="dbCheck && dbCheck.foreignKeyViolations.length > 0"
              class="mt-2 max-h-24 overflow-y-auto rounded bg-danger-500/10 p-2 text-[11px] text-danger-700"
            >
              <div
                v-for="v in dbCheck.foreignKeyViolations"
                :key="`${v.table}-${v.rowid}-${v.fkid}`"
              >
                {{ v.table }} rowid={{ v.rowid }} → {{ v.parent }}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </Teleport>
</template>
