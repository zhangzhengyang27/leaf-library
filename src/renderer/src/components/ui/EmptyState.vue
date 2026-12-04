<script setup lang="ts">
/**
 * A-04：统一空态。说明 + 主 CTA + 次要动作，文案最多两行。
 * 图标用 emoji（与网格空态插画并存），紧凑模式用于侧栏/弹窗内的空列表。
 */
withDefaults(
  defineProps<{
    emoji?: string
    title: string
    description?: string
    primaryLabel?: string
    secondaryLabel?: string
    compact?: boolean
  }>(),
  {
    emoji: '',
    description: '',
    primaryLabel: '',
    secondaryLabel: '',
    compact: false
  }
)

defineEmits<{ primary: []; secondary: [] }>()
</script>

<template>
  <div
    class="flex flex-col items-center justify-center px-6 text-center"
    :class="compact ? 'py-10' : 'py-20'"
  >
    <div v-if="emoji" class="mb-4 text-6xl" aria-hidden="true">{{ emoji }}</div>
    <div class="mb-2 text-xl text-fg-primary">{{ title }}</div>
    <p v-if="description" class="max-w-md text-sm leading-6 text-fg-secondary">
      {{ description }}
    </p>
    <div v-if="primaryLabel || secondaryLabel" class="mt-5 flex items-center gap-2">
      <button
        v-if="primaryLabel"
        type="button"
        class="rounded-md bg-brand-500 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus-visible:shadow-ring-focus focus-visible:outline-none"
        @click="$emit('primary')"
      >
        {{ primaryLabel }}
      </button>
      <button
        v-if="secondaryLabel"
        type="button"
        class="rounded-md border border-line-default bg-surface-1 px-3 py-1.5 text-sm text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg-primary focus-visible:shadow-ring-focus focus-visible:outline-none"
        @click="$emit('secondary')"
      >
        {{ secondaryLabel }}
      </button>
    </div>
    <slot />
  </div>
</template>
