<template>
  <UModal :model-value="true" size="md" @update:model-value="$emit('close')">
    <template #title>
      <span class="flex items-center gap-2">
        <AppIcon icon="ic-modal-status-warning" />
        导入结果
      </span>
    </template>

    <div class="space-y-3 text-sm">
      <div class="flex flex-wrap gap-2 text-xs">
        <span class="rounded-full bg-surface-2 px-2.5 py-1 text-fg-secondary">
          新增 {{ report?.photos.length ?? 0 }}
        </span>
        <span
          v-if="report?.skipped"
          class="rounded-full bg-surface-2 px-2.5 py-1 text-fg-secondary"
        >
          跳过 {{ report.skipped }}
        </span>
        <span
          v-if="report?.replaced"
          class="rounded-full bg-surface-2 px-2.5 py-1 text-fg-secondary"
        >
          替换 {{ report.replaced }}
        </span>
        <span
          v-if="report?.metadataOnly"
          class="rounded-full bg-surface-2 px-2.5 py-1 text-fg-secondary"
        >
          仅元数据 {{ report.metadataOnly }}
        </span>
        <span
          v-if="report?.failedDirs"
          class="rounded-full bg-danger-500/10 px-2.5 py-1 text-danger-500"
        >
          读取失败目录 {{ report.failedDirs }}
        </span>
      </div>

      <div
        v-if="report?.truncated"
        class="rounded-md border border-warning-500/30 bg-warning-500/10 px-3 py-2 text-xs text-warning-600"
      >
        扫描达到上限（文件数 / 目录深度），部分文件没有导入。建议缩小范围后分批导入。
      </div>

      <div>
        <p class="mb-1.5 text-xs text-fg-muted">
          失败/跳过清单（{{ failures.length }} 项，导出 CSV 可交给排查）
        </p>
        <div
          v-if="failures.length > 0"
          class="max-h-64 overflow-y-auto rounded-md border border-line-subtle app-scroll"
        >
          <table class="w-full text-left text-xs">
            <thead class="sticky top-0 bg-surface-2 text-fg-muted">
              <tr>
                <th class="px-2 py-1.5 font-medium">路径</th>
                <th class="w-40 px-2 py-1.5 font-medium">原因</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(f, i) in failures"
                :key="`${f.path}:${i}`"
                class="border-t border-line-subtle"
              >
                <td class="break-all px-2 py-1.5 text-fg-secondary">{{ f.path }}</td>
                <td class="px-2 py-1.5 text-fg-muted">{{ f.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="rounded-md bg-surface-2 px-3 py-2 text-xs text-fg-muted">
          没有逐文件失败；只有扫描截断提示。
        </p>
      </div>
    </div>

    <template #footer>
      <UButton variant="ghost" @click="$emit('export')">导出 CSV</UButton>
      <UButton
        v-if="retryable.length > 0"
        variant="secondary"
        :disabled="busy"
        @click="$emit('retry')"
      >
        重试失败项（{{ retryable.length }}）
      </UButton>
      <UButton variant="primary" @click="$emit('close')">关闭</UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { ImportReport } from '@shared/importTypes'
import type { Photo } from '@renderer/types/photo'
import UModal from '@components/ui/UModal.vue'
import UButton from '@components/ui/UButton.vue'
import AppIcon from '@components/AppIcon.vue'

const props = defineProps<{
  report: ImportReport<Photo> | null
  busy?: boolean
}>()

defineEmits<{
  (e: 'close'): void
  (e: 'retry'): void
  (e: 'export'): void
}>()

const failures = computed(() => {
  const r = props.report
  if (!r) return []
  return [
    ...r.failures,
    ...r.failedPaths.map((f) => ({ path: f.path, reason: `扫描：${f.reason}` }))
  ]
})

const retryable = computed(() =>
  Array.from(new Set((props.report?.failures ?? []).map((f) => f.path).filter(Boolean)))
)
</script>
