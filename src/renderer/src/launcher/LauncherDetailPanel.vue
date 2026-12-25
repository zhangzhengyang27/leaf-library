<script setup lang="ts">
interface DetailMeta {
  label: string
  value: string
}

defineProps<{
  badge: string
  title: string
  subtitle: string
  meta: DetailMeta[]
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'run'): void
}>()
</script>

<template>
  <div
    data-testid="launcher-detail-panel"
    class="rounded-xl border border-line-subtle bg-surface-1 p-3"
  >
    <div class="mb-2 flex items-start gap-2.5">
      <span
        class="mt-0.5 shrink-0 rounded-md bg-brand-500/15 px-1.5 py-0.5 text-2xs font-medium text-brand-600"
      >
        {{ badge }}
      </span>
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold text-fg-primary">{{ title }}</div>
        <div class="mt-0.5 truncate text-xs text-fg-muted">{{ subtitle }}</div>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-md border border-line-subtle px-2 py-1 text-2xs text-fg-muted hover:bg-surface-hover"
        @click="emit('close')"
      >
        返回
      </button>
    </div>

    <div v-if="loading" class="px-1 py-3 text-xs text-fg-muted">读取详情中…</div>
    <dl
      v-else
      class="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-surface-2/60"
    >
      <div
        v-for="item in meta"
        :key="item.label"
        class="grid grid-cols-[88px_1fr] gap-2 px-2.5 py-2"
      >
        <dt class="text-2xs text-fg-muted">{{ item.label }}</dt>
        <dd class="whitespace-pre-wrap break-words text-xs text-fg-secondary">{{ item.value }}</dd>
      </div>
      <div v-if="meta.length === 0" class="px-2.5 py-2 text-xs text-fg-muted">暂无详情</div>
    </dl>

    <div class="mt-2 flex items-center justify-between gap-2 px-1 text-2xs text-fg-muted">
      <span>Enter 执行 · Esc 返回列表</span>
      <button
        type="button"
        class="rounded-md bg-brand-500 px-2 py-1 text-2xs font-medium text-white hover:bg-brand-600"
        @click="emit('run')"
      >
        执行
      </button>
    </div>
  </div>
</template>
