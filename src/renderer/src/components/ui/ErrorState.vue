<script setup lang="ts">
/** G-09：统一失败态。说明 + 重试 CTA，避免各视图只弹 toast 后留下空白。 */
withDefaults(
  defineProps<{
    title?: string
    description?: string
    retryLabel?: string
    emoji?: string
  }>(),
  {
    title: '加载失败',
    description: '',
    retryLabel: '重试',
    emoji: '⚠️'
  }
)

defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="flex flex-col items-center justify-center px-6 py-20 text-center" role="alert">
    <div class="mb-4 text-5xl" aria-hidden="true">{{ emoji }}</div>
    <div class="mb-2 text-lg text-fg-primary">{{ title }}</div>
    <p v-if="description" class="max-w-md text-sm leading-6 text-fg-secondary">
      {{ description }}
    </p>
    <button
      type="button"
      class="mt-5 rounded-md bg-brand-500 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus-visible:shadow-ring-focus focus-visible:outline-none"
      @click="$emit('retry')"
    >
      {{ retryLabel }}
    </button>
  </div>
</template>
