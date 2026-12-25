<script setup lang="ts">
interface ActionItem {
  id: string
  label: string
  hint?: string
  run: () => void | Promise<void>
}

defineProps<{
  title: string
  actions: ActionItem[]
  actionIndex: number
}>()

const emit = defineEmits<{
  (e: 'update:actionIndex', index: number): void
  (e: 'close'): void
  (e: 'run', action: ActionItem): void
}>()
</script>

<template>
  <div
    data-testid="launcher-action-panel"
    class="mb-1.5 rounded-xl border border-line-subtle bg-surface-1 p-1.5"
  >
    <div class="truncate px-2.5 pb-1 pt-1 text-2xs text-fg-muted">
      动作 · {{ title }} · ↑↓ 选择 · Enter 执行 · Esc 返回
    </div>
    <div v-if="actions.length === 0" class="px-2.5 py-2 text-xs text-fg-muted">没有可用动作</div>
    <button
      v-for="(act, index) in actions"
      :key="act.id"
      type="button"
      class="launcher-action-item flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors"
      :class="
        index === actionIndex
          ? 'bg-brand-500/15 text-fg-primary'
          : 'text-fg-secondary hover:bg-surface-hover'
      "
      @mouseenter="emit('update:actionIndex', index)"
      @mousedown.prevent="emit('run', act)"
    >
      <span class="min-w-0 flex-1 truncate">{{ act.label }}</span>
      <kbd
        v-if="act.hint"
        class="shrink-0 rounded border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-muted"
      >
        {{ act.hint }}
      </kbd>
    </button>
  </div>
</template>
