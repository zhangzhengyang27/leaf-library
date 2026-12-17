<template>
  <div
    class="mb-3 rounded-md border border-line-default bg-surface-0 p-2 text-[11px] text-fg-tertiary"
  >
    已选中
    <span class="text-fg-primary">{{ photosCount }}</span>
    张素材，以下操作将统一应用到全部。
  </div>

  <div class="mb-3">
    <p class="mb-1 text-[11px] font-medium text-fg-secondary">统一评分</p>
    <div class="flex items-center gap-1">
      <button
        v-for="r in 5"
        :key="r"
        type="button"
        class="text-lg transition-colors"
        :class="r <= batchRating ? 'text-amber-400' : 'text-fg-muted hover:text-amber-300'"
        @click="applyBatchRating(r)"
      >
        ★
      </button>
      <button
        v-if="batchRating > 0"
        type="button"
        class="ml-1 text-[11px] text-fg-muted hover:text-danger"
        @click="applyBatchRating(0)"
      >
        清除
      </button>
    </div>
  </div>

  <div class="mb-3">
    <p class="mb-1 text-[11px] font-medium text-fg-secondary">添加标签</p>
    <input
      v-model="newBatchTag"
      type="text"
      placeholder="回车应用到全部"
      class="h-6 w-full rounded-sm border border-line-default bg-surface-0 px-1.5 text-[11px] text-fg-primary focus:outline-none focus:border-brand-500"
      @keyup.enter="applyBatchTag"
    />
  </div>

  <div class="mb-3">
    <p class="mb-1 text-[11px] font-medium text-fg-secondary">统一备注</p>
    <textarea
      v-model="batchDesc"
      rows="3"
      placeholder="应用到全部（覆盖）"
      class="w-full resize-none rounded-md border border-line-default bg-surface-0 px-2 py-1.5 text-[11px] text-fg-primary focus:outline-none focus:border-brand-500"
    />
    <button
      type="button"
      class="mt-1 w-full rounded-md bg-brand-500 py-1 text-[11px] text-white transition-colors hover:bg-brand-600"
      @click="applyBatchDescription"
    >
      应用备注
    </button>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  photosCount: number
  applyBatchRating: (r: number) => Promise<void>
  applyBatchTag: () => Promise<void>
  applyBatchDescription: () => Promise<void>
}>()
const batchRating = defineModel<number>('batchRating', { required: true })
const newBatchTag = defineModel<string>('newBatchTag', { required: true })
const batchDesc = defineModel<string>('batchDesc', { required: true })
const { applyBatchRating, applyBatchTag, applyBatchDescription } = props
</script>
