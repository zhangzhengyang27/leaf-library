<script setup lang="ts">
import { NButton } from 'naive-ui'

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
    <NButton type="primary" class="mt-5" @click="$emit('retry')">
      {{ retryLabel }}
    </NButton>
  </div>
</template>
