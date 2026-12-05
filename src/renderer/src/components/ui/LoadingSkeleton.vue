<script setup lang="ts">
/** G-09：统一加载骨架。grid/list/stats 三种形态，避免各视图“加载中...”文本风格漂移。 */
withDefaults(
  defineProps<{
    variant?: 'grid' | 'list' | 'stats'
    count?: number
  }>(),
  { variant: 'grid', count: 12 }
)
</script>

<template>
  <div
    v-if="variant === 'grid'"
    class="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 p-1"
    aria-busy="true"
    aria-label="正在加载素材"
  >
    <div
      v-for="i in count"
      :key="i"
      class="overflow-hidden rounded-lg border border-line-subtle bg-surface-1 motion-reduce:animate-none animate-pulse"
    >
      <div class="aspect-[4/3] bg-surface-2" />
      <div class="space-y-2 p-2.5">
        <div class="h-3 w-3/4 rounded bg-surface-2" />
        <div class="h-2.5 w-1/2 rounded bg-surface-2" />
      </div>
    </div>
  </div>

  <div
    v-else-if="variant === 'list'"
    class="space-y-2 p-1"
    aria-busy="true"
    aria-label="正在加载素材"
  >
    <div
      v-for="i in count"
      :key="i"
      class="flex items-center gap-3 rounded-md border border-line-subtle bg-surface-1 p-2.5 motion-reduce:animate-none animate-pulse"
    >
      <div class="size-10 shrink-0 rounded bg-surface-2" />
      <div class="min-w-0 flex-1 space-y-2">
        <div class="h-3 w-2/5 rounded bg-surface-2" />
        <div class="h-2.5 w-1/4 rounded bg-surface-2" />
      </div>
      <div class="h-3 w-16 rounded bg-surface-2" />
    </div>
  </div>

  <div v-else class="space-y-5" aria-busy="true" aria-label="正在统计">
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div
        v-for="i in 4"
        :key="i"
        class="h-24 rounded-lg border border-line-subtle bg-surface-1 motion-reduce:animate-none animate-pulse"
      />
    </div>
    <div
      v-for="i in 3"
      :key="i"
      class="h-32 rounded-lg border border-line-subtle bg-surface-1 motion-reduce:animate-none animate-pulse"
    />
  </div>
</template>
