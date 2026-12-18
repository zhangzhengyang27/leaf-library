<script setup lang="ts">
import { computed } from 'vue'
import UButton from '@components/ui/UButton.vue'
import { formatByteSize, type MediaJobProgress } from '@shared/mediaTools'
import { useMediaToolOutputActions, type MediaToolStats } from '../useMediaTools'

const props = defineProps<{
  stats: MediaToolStats | null
  job?: MediaJobProgress | null
  showSizeSaving?: boolean
}>()

const { viewOutput, openOutputFolder } = useMediaToolOutputActions()

const primaryOutput = computed(() => props.stats?.outputs[0] ?? null)
const cancelled = computed(() => props.job?.state === 'cancelled')
</script>

<template>
  <div
    v-if="stats"
    class="mt-4 rounded-md border border-line-subtle bg-surface-1 p-3 text-[11px] leading-5"
    data-testid="media-tool-result"
  >
    <p class="font-medium text-fg-primary">
      <template v-if="cancelled"> 任务已取消，已保留 {{ stats.processedCount }} 个副本 </template>
      <template v-else> 已生成 {{ stats.processedCount }} 个副本 </template>
      <span v-if="stats.skipped > 0" class="text-fg-tertiary"> · 跳过 {{ stats.skipped }} 项</span>
      <span v-if="stats.failedCount > 0" class="text-warning">
        · 失败 {{ stats.failedCount }} 项</span
      >
    </p>
    <p v-if="stats.processedCount > 0" class="mt-1 text-fg-secondary">
      <template v-if="showSizeSaving">
        原文件合计 {{ formatByteSize(stats.totalBefore) }} → 输出合计
        {{ formatByteSize(stats.totalAfter) }}
        <span v-if="stats.savedPercent > 0" class="text-success">
          （节省 {{ stats.savedPercent }}%）
        </span>
      </template>
      <template v-else> 输出文件合计 {{ formatByteSize(stats.totalAfter) }} </template>
    </p>
    <p v-if="stats.outputNames.length > 0" class="mt-1 text-fg-tertiary">
      产物：{{ stats.outputNames.join('、')
      }}<span v-if="stats.processedCount > stats.outputNames.length"> 等</span>
    </p>
    <div v-if="primaryOutput" class="mt-2 flex flex-wrap items-center gap-2">
      <UButton
        size="sm"
        variant="secondary"
        data-testid="media-tool-view-output"
        @click="viewOutput(primaryOutput)"
      >
        在素材库查看
      </UButton>
      <UButton
        size="sm"
        variant="ghost"
        data-testid="media-tool-open-folder"
        @click="openOutputFolder(primaryOutput)"
      >
        打开所在文件夹
      </UButton>
    </div>
    <ul v-if="stats.failedCount > 0" class="mt-1 space-y-0.5 text-warning">
      <li v-for="item in stats.failed.slice(0, 3)" :key="item.sourceId">
        {{ item.fileName || '素材' }}：{{ item.reason }}
      </li>
    </ul>
  </div>
</template>
