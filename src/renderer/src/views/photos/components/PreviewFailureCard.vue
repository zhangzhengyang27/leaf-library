<template>
  <div
    class="w-full max-w-md rounded-xl border border-white/15 bg-surface-1 p-4 text-left shadow-2xl"
  >
    <div class="text-sm font-medium text-fg-primary">{{ title }}</div>
    <p class="mt-1 text-xs leading-5 text-fg-secondary">{{ reason }}</p>
    <p class="mt-1 truncate text-[11px] text-fg-muted" :title="filePath">
      {{ fileName ? `${fileName} · ` : '' }}{{ filePath }}
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button
        type="button"
        class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
        @click="openWithSystem"
      >
        用系统应用打开
      </button>
      <button
        type="button"
        class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
        @click="copyPath"
      >
        复制路径
      </button>
      <button
        v-if="onRetry"
        type="button"
        class="rounded-md border border-line-default px-2.5 py-1 text-xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
        :disabled="retrying"
        @click="retry"
      >
        {{ retrying ? '处理中…' : retryLabel }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useToast } from '@composables/useToast'

const props = withDefaults(
  defineProps<{
    /** 卡片标题，默认“预览打不开” */
    title?: string
    /** 人话原因：断链 / 格式不支持 / 解码失败等 */
    reason: string
    filePath: string
    fileName?: string
    /** 可选自救动作；不传时只显示“系统打开/复制路径” */
    onRetry?: () => void | Promise<void>
    retryLabel?: string
  }>(),
  { title: '预览打不开', fileName: '', retryLabel: '重试' }
)

const retrying = ref(false)

async function openWithSystem(): Promise<void> {
  const ok = await window.api.system.openPath(props.filePath)
  if (!ok) useToast().error('系统打开失败', { description: '文件不存在或没有关联应用' })
}

async function copyPath(): Promise<void> {
  await window.api.photos.copyText(props.filePath)
  useToast().info('已复制文件路径')
}

async function retry(): Promise<void> {
  if (!props.onRetry || retrying.value) return
  retrying.value = true
  try {
    await props.onRetry()
  } catch (err) {
    useToast().error('重试失败', {
      description: err instanceof Error ? err.message : String(err)
    })
  } finally {
    retrying.value = false
  }
}
</script>
