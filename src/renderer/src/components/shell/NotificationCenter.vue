<script setup lang="ts">
/**
 * NotificationCenter · 工具栏铃铛 + 下拉通知面板（阶段 4.6）
 *
 * 数据源：photos:processing（整批完成/失败）+ update:event（新版本/下载完成/失败）。
 * 弹层模式沿用 LayoutPopover：relative + absolute + document capture mousedown 点外关闭。
 * 打开面板即标记全部已读；未读数显示为铃铛红点徽标。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import { useNotifications, type NotificationItem } from '@composables/useNotifications'

const notif = useNotifications()
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const retrying = ref(false)

/** G-08：统一任务中心（导入/索引/备份/合并 + 后台处理队列适配） */
interface TaskView {
  id: string
  kind: 'import' | 'index' | 'backup' | 'merge' | 'export'
  title: string
  status: 'running' | 'paused' | 'done' | 'failed' | 'cancelled'
  current: number
  total: number
  detail: string
  speedPerSec: number
  etaSec: number | null
  failedItems: string[]
  pausable: boolean
  cancellable: boolean
  error: string
}
const tasks = ref<TaskView[]>([])
let queueTimer: ReturnType<typeof setInterval> | null = null

async function refreshQueue(): Promise<void> {
  try {
    tasks.value = await window.api.tasks.list()
  } catch {
    tasks.value = []
  }
}

function startQueuePolling(): void {
  void refreshQueue()
  if (queueTimer) return
  queueTimer = setInterval(() => void refreshQueue(), 1_500)
}

function stopQueuePolling(): void {
  if (!queueTimer) return
  clearInterval(queueTimer)
  queueTimer = null
}

async function toggleTaskPaused(task: TaskView): Promise<void> {
  await window.api.tasks.setPaused(task.id, task.status !== 'paused')
  await refreshQueue()
}

async function cancelTask(task: TaskView): Promise<void> {
  await window.api.tasks.cancel(task.id)
  await refreshQueue()
}

function taskPercent(task: TaskView): number {
  if (task.status === 'done') return 100
  if (task.total <= 0) return 0
  return Math.min(100, Math.round((task.current / task.total) * 100))
}

function taskMeta(task: TaskView): string {
  if (task.status === 'failed') return task.error || '失败'
  if (task.status === 'cancelled') return '已取消'
  if (task.status === 'paused') return '已暂停'
  const eta = task.etaSec === null ? '' : ` · 剩余 ${task.etaSec}s`
  const speed = task.speedPerSec > 0 ? ` · ${task.speedPerSec.toFixed(1)}/s` : ''
  return `${task.current}/${task.total}${speed}${eta}`
}

async function retryUpdate(item: NotificationItem): Promise<void> {
  if (retrying.value) return
  retrying.value = true
  try {
    await window.api.update.check()
    notif.markRead(item.id)
  } catch (e) {
    // 错误会经 update:event 再推一条；这里只保证按钮恢复可点
    console.warn('[notification] retry update failed:', e)
  } finally {
    retrying.value = false
  }
}

function toggle(): void {
  open.value = !open.value
  if (open.value) {
    notif.markAllRead()
    startQueuePolling()
  } else {
    stopQueuePolling()
  }
}

function onDocDown(e: MouseEvent): void {
  if (open.value && rootRef.value && !rootRef.value.contains(e.target as Node)) {
    open.value = false
    stopQueuePolling()
  }
}

function fmtTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  const d = new Date(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

function iconOf(item: NotificationItem): string {
  if (item.kind === 'update') return 'ic_refresh'
  return item.title.includes('失败') ? 'ic-modal-status-error' : 'ic-modal-status-success'
}

function colorOf(item: NotificationItem): string {
  if (item.kind === 'update') return 'text-sky-500'
  return item.title.includes('失败') ? 'text-danger' : 'text-emerald-500'
}

onMounted(() => {
  notif.bind()
  document.addEventListener('mousedown', onDocDown, true)
})
onBeforeUnmount(() => {
  stopQueuePolling()
  document.removeEventListener('mousedown', onDocDown, true)
})

/** 与 TitleBar 图标按钮一致的基类 */
const iconBtn =
  'flex h-8 w-8 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary focus-visible:shadow-ring-focus focus-visible:outline-none'
</script>

<template>
  <div ref="rootRef" class="relative">
    <button
      type="button"
      :class="iconBtn"
      :aria-label="notif.hasUnread.value ? `通知（${notif.unreadCount.value} 条未读）` : '通知'"
      @click="toggle"
    >
      <span class="relative">
        <AppIcon icon="ic_notification" />
        <span
          v-if="notif.hasUnread.value"
          class="absolute -right-1 -top-1 flex size-3.5 items-center justify-center rounded-full bg-danger text-[8px] font-semibold leading-none text-white"
        >
          {{ notif.unreadCount.value > 9 ? '9+' : notif.unreadCount.value }}
        </span>
      </span>
    </button>

    <!-- 铃铛在标题栏左段（距窗口左缘仅 ~209px），面板必须向右展开，否则被窗口裁掉 -->
    <div
      v-if="open"
      class="absolute left-0 top-full z-[1100] mt-1 w-[340px] overflow-hidden rounded-lg border border-line-default bg-surface-3 shadow-lg animate-in fade-in slide-in-from-top-1 duration-100"
    >
      <header class="flex items-center justify-between border-b border-line-subtle px-3 py-2">
        <span class="text-xs font-semibold text-fg-primary">通知</span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="text-[10px] text-fg-muted transition-colors hover:text-fg-primary"
            :disabled="notif.items.value.length === 0"
            @click="notif.clearAll"
          >
            清空
          </button>
        </div>
      </header>

      <div v-if="tasks.length > 0" class="border-b border-line-subtle px-3 py-2">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-medium text-fg-primary">任务中心</span>
          <span class="text-[10px] text-fg-muted">{{ tasks.length }} 个任务</span>
        </div>
        <ul class="mt-2 flex flex-col gap-2">
          <li v-for="task in tasks" :key="task.id" class="rounded-md bg-surface-2/60 px-2 py-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-[11px] font-medium text-fg-primary">
                {{ task.title }}
              </span>
              <span class="shrink-0 text-[10px] text-fg-muted">{{ taskMeta(task) }}</span>
            </div>
            <div class="mt-1 h-1 overflow-hidden rounded-full bg-surface-hover">
              <div
                class="h-full rounded-full bg-brand-500 transition-all"
                :class="task.status === 'paused' ? 'opacity-50' : ''"
                :style="{ width: `${taskPercent(task)}%` }"
              />
            </div>
            <div
              v-if="
                task.status === 'running' || task.status === 'paused' || task.status === 'failed'
              "
              class="mt-1.5 flex items-center gap-2"
            >
              <button
                v-if="task.pausable"
                type="button"
                class="rounded border border-line-default px-2 py-0.5 text-[10px] text-fg-secondary hover:bg-surface-hover"
                @click="toggleTaskPaused(task)"
              >
                {{ task.status === 'paused' ? '继续' : '暂停' }}
              </button>
              <button
                v-if="task.cancellable"
                type="button"
                class="rounded border border-line-default px-2 py-0.5 text-[10px] text-fg-secondary hover:bg-surface-hover"
                @click="cancelTask(task)"
              >
                取消
              </button>
              <span v-if="task.failedItems.length > 0" class="text-[10px] text-danger">
                {{ task.failedItems.length }} 个失败项
              </span>
            </div>
          </li>
        </ul>
      </div>

      <div class="max-h-80 overflow-y-auto">
        <p
          v-if="notif.items.value.length === 0"
          class="px-4 py-10 text-center text-xs text-fg-muted"
        >
          暂无通知。素材处理完成、发现新版本时会出现在这里。
        </p>
        <ul v-else class="flex flex-col py-1">
          <li v-for="item in notif.items.value" :key="item.id">
            <button
              type="button"
              class="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors duration-instant hover:bg-surface-hover"
              :class="item.read ? 'opacity-60' : ''"
              @click="notif.markRead(item.id)"
            >
              <span :class="['mt-0.5 shrink-0', colorOf(item)]">
                <AppIcon :icon="iconOf(item)" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-xs font-medium text-fg-primary">
                  {{ item.title }}
                </span>
                <span
                  v-if="item.description"
                  class="mt-0.5 block truncate text-[11px] text-fg-tertiary"
                  :title="item.description"
                >
                  {{ item.description }}
                </span>
              </span>
              <span class="shrink-0 text-[10px] text-fg-muted">{{ fmtTime(item.ts) }}</span>
            </button>
            <div v-if="item.action === 'retry-update'" class="px-3 pb-2">
              <button
                type="button"
                class="rounded-md border border-line-default px-2 py-1 text-[10px] text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg-primary disabled:opacity-50"
                :disabled="retrying"
                @click.stop="retryUpdate(item)"
              >
                {{ retrying ? '检查中…' : '重试检查' }}
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
