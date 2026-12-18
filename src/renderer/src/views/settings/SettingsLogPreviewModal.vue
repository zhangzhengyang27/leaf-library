<script setup lang="ts">
import { NButton, NModal, NCheckbox } from 'naive-ui'
/**
 * 导出日志前的脱敏预览模态（I-13）。
 */
import type { LogPreview } from '@shared/types'

defineProps<{ logPreview: LogPreview | null }>()
const emit = defineEmits<{ export: [] }>()
const open = defineModel<boolean>({ required: true })
const logOnlyErrorsModel = defineModel<boolean>('logOnlyErrors', { required: true })
</script>

<template>
  <!-- I-13：导出前预览。条目在写入日志时已脱敏，这里再让用户肉眼确认一次 -->
  <NModal
    :show="open"
    preset="card"
    title="导出日志前确认"
    :bordered="false"
    :style="{ width: '512px' }"
    @update:show="
      (v: boolean) => {
        open = v
      }
    "
  >
    <div v-if="logPreview" class="space-y-3 text-xs text-fg-secondary">
      <p>
        内存中最近 <b class="text-fg-primary">{{ logPreview.total }}</b> 条：错误
        {{ logPreview.error }} · 警告 {{ logPreview.warn }} · 信息 {{ logPreview.info }}。
        导出时会自动把 home/userData 路径、URL token、Authorization/Bearer 替换为 ~ /
        &lt;userData&gt; / &lt;redacted&gt;。
      </p>
      <label class="flex items-center gap-2 rounded-md border border-line-subtle px-3 py-2">
        <NCheckbox v-model:checked="logOnlyErrorsModel" />
        <span>只导出错误（{{ logPreview.error }} 条）</span>
      </label>
      <div>
        <p class="mb-1 text-[11px] text-fg-tertiary">最近 5 条（已脱敏）</p>
        <ul class="max-h-56 space-y-1 overflow-y-auto rounded-md bg-surface-1 p-2 font-mono">
          <li v-for="(entry, i) in logPreview.sample" :key="i" class="leading-5">
            <span class="text-fg-tertiary">{{ new Date(entry.ts).toLocaleTimeString() }}</span>
            <span
              class="mx-1"
              :class="entry.level === 'error' ? 'text-danger' : 'text-fg-secondary'"
              >{{ entry.level }}</span
            >
            <span class="text-fg-tertiary">[{{ entry.scope }}]</span>
            <span class="break-all text-fg-primary">{{ entry.msg }}</span>
          </li>
        </ul>
      </div>
    </div>
    <div class="mt-4 flex justify-end gap-2">
      <NButton size="small" @click="open = false">取消</NButton>
      <NButton size="small" type="primary" @click="emit('export')">导出</NButton>
    </div>
  </NModal>
</template>
