<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import UButton from '@components/ui/UButton.vue'
import { useToast } from '@composables/useToast'
import { usePhotoData } from '../composables/usePhotoData'
import { useOperationLog, type OperationLogEntry } from '../composables/useOperationLog'

/**
 * A-08：操作历史。展示 localStorage 里的批量动作记录；
 * 有逆操作的条目可撤销（删除 ↔ 恢复、导入 → 移入回收站、加/移除标签、移动文件夹、
 * 批量重命名、评分/收藏/描述回写）。
 */
defineProps<{ open?: boolean; embedded?: boolean }>()
const emit = defineEmits<{ close: [] }>()

const { entries, undoOperation, clearHistory } = useOperationLog()
const data = usePhotoData()
const toast = useToast()
const query = ref('')
const undoing = ref<string | null>(null)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return entries.value
  return entries.value.filter((e) => `${e.label} ${e.detail} ${e.action}`.toLowerCase().includes(q))
})

function fmtTime(at: number): string {
  const d = new Date(at)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const time = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  return sameDay ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`
}

function canUndo(e: OperationLogEntry): boolean {
  return !!e.undo && !e.undoneAt
}

async function undo(e: OperationLogEntry): Promise<void> {
  if (undoing.value) return
  undoing.value = e.id
  try {
    await undoOperation(e.id)
    await Promise.all([data.loadPhotos(), data.loadRecycleBin()])
    toast.success(`已撤销：${e.label}`)
  } catch (error) {
    toast.error('撤销失败', { description: (error as Error).message })
  } finally {
    undoing.value = null
  }
}

function clearAll(): void {
  clearHistory()
  toast.info('操作历史已清空')
}
</script>

<template>
  <Teleport to="body" :disabled="embedded">
    <div
      v-if="open || embedded"
      :class="
        embedded
          ? 'flex h-full min-h-0 flex-col bg-surface-0'
          : 'fixed inset-0 grid place-items-center bg-black/50 p-6'
      "
      :style="embedded ? undefined : 'z-index: 1080'"
      @click.self="!embedded && emit('close')"
    >
      <div
        :class="
          embedded
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'flex max-h-[min(640px,90vh)] w-[560px] max-w-full flex-col overflow-hidden rounded-xl border border-line-default bg-surface-1 shadow-2xl'
        "
        :role="embedded ? undefined : 'dialog'"
        :aria-modal="embedded ? undefined : 'true'"
        aria-labelledby="operation-history-title"
      >
        <header class="flex items-center justify-between border-b border-line-subtle px-5 py-3.5">
          <div class="flex items-center gap-2">
            <AppIcon icon="ic_clock" :size="15" class="text-fg-secondary" />
            <h2 id="operation-history-title" class="text-sm font-semibold text-fg-primary">
              操作历史
            </h2>
            <span class="text-[11px] text-fg-muted">{{ entries.length }} 条</span>
          </div>
          <button
            v-if="!embedded"
            type="button"
            class="flex size-6 items-center justify-center rounded-md text-fg-secondary hover:bg-surface-hover hover:text-fg-primary"
            aria-label="关闭操作历史"
            @click="emit('close')"
          >
            <AppIcon icon="ic-modal-close" :size="12" />
          </button>
        </header>

        <div class="flex items-center gap-2 border-b border-line-subtle px-5 py-2.5">
          <div class="relative min-w-0 flex-1">
            <AppIcon
              icon="ic_search"
              :size="12"
              class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
            />
            <input
              v-model="query"
              type="text"
              placeholder="搜索动作、标签或数量…"
              class="h-7 w-full rounded-md border border-line-subtle bg-surface-1 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:border-brand-500 focus:outline-none"
            />
          </div>
          <UButton variant="ghost" size="sm" :disabled="entries.length === 0" @click="clearAll">
            清空
          </UButton>
        </div>

        <div class="app-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2">
          <p v-if="filtered.length === 0" class="px-3 py-10 text-center text-xs text-fg-muted">
            {{ entries.length === 0 ? '还没有批量操作记录。' : '没有匹配的记录。' }}
          </p>
          <div
            v-for="e in filtered"
            :key="e.id"
            class="flex items-start gap-3 rounded-lg px-2.5 py-2 hover:bg-surface-hover"
          >
            <span
              class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full"
              :class="e.undoneAt ? 'bg-surface-3 text-fg-muted' : 'bg-brand-500/15 text-brand-600'"
            >
              <AppIcon :icon="e.undoneAt ? 'ic-check' : 'ic_clock'" :size="13" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline gap-2">
                <span class="text-xs font-medium text-fg-primary">{{ e.label }}</span>
                <span class="text-[10px] tabular-nums text-fg-muted">{{ fmtTime(e.at) }}</span>
                <span v-if="e.undoneAt" class="text-[10px] text-fg-muted">已撤销</span>
              </div>
              <p class="mt-0.5 break-words text-[11px] leading-relaxed text-fg-secondary">
                {{ e.detail }}
              </p>
              <p class="mt-0.5 text-[10px] text-fg-muted">影响 {{ e.affected }} 项</p>
            </div>
            <UButton
              v-if="canUndo(e)"
              variant="secondary"
              size="sm"
              :loading="undoing === e.id"
              @click="undo(e)"
            >
              撤销
            </UButton>
            <span v-else class="mt-1 shrink-0 text-[10px] text-fg-muted">
              {{ e.undoneAt ? '已撤销' : '不可撤销' }}
            </span>
          </div>
        </div>

        <footer
          class="border-t border-line-subtle px-5 py-2.5 text-[10px] leading-relaxed text-fg-muted"
        >
          记录只在本机保存（最多200条）。删除↔恢复、标签增删、移动文件夹、批量重命名/评分/收藏/描述、AI批量摘要可撤销；彻底删除、清空回收站、删除标签、转换格式只记录、不可撤销。
        </footer>
      </div>
    </div>
  </Teleport>
</template>
