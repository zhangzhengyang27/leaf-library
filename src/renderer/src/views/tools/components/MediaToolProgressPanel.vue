<script setup lang="ts">
import { computed } from 'vue'
import UButton from '@components/ui/UButton.vue'
import type { MediaJobProgress } from '@shared/mediaTools'

const props = defineProps<{ job: MediaJobProgress | null }>()
const emit = defineEmits<{ cancel: [jobId: string] }>()

const percent = computed(() => {
  const job = props.job
  if (!job || job.total <= 0) return 0
  return Math.min(100, Math.round((job.completed / job.total) * 100))
})

const statusText = computed(() => {
  const job = props.job
  if (!job) return ''
  if (job.state === 'queued') return `排队中，共 ${job.total} 项，等待当前任务完成…`
  if (job.state === 'running') {
    if (job.cancelling) return `正在取消…（已完成 ${job.completed}/${job.total}）`
    const file = job.currentFile ? ` · ${job.currentFile}` : ''
    return `正在处理 ${job.completed}/${job.total} 项${file}`
  }
  return ''
})

const visible = computed(
  () => !!props.job && (props.job.state === 'queued' || props.job.state === 'running')
)
</script>

<template>
  <div
    v-if="visible && job"
    class="mt-4 rounded-md border border-line-subtle bg-surface-1 p-3"
    data-testid="media-tool-progress"
    role="status"
    aria-live="polite"
  >
    <div class="flex items-center justify-between gap-2">
      <p class="min-w-0 truncate text-xs text-fg-secondary">{{ statusText }}</p>
      <UButton
        v-if="!job.cancelling"
        size="sm"
        variant="ghost"
        data-testid="media-tool-cancel"
        @click="emit('cancel', job.jobId)"
      >
        取消
      </UButton>
    </div>
    <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
      <div
        class="h-full rounded-full bg-brand-500 transition-all"
        :style="{ width: `${job.state === 'running' ? percent : 0}%` }"
      />
    </div>
  </div>
</template>
