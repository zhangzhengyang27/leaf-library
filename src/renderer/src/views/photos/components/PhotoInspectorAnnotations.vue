<template>
  <!-- 标注 comments[]：素材级批注可直接增删；区域/时间点等 overlay 落地后再填 -->
  <div class="mt-3 border-t border-line-default pt-3">
    <div class="mb-2 flex items-center gap-2">
      <p class="text-xs text-fg-tertiary">标注（{{ annotations.length }}）</p>
      <span class="flex-1" />
      <button
        v-if="annotations.length"
        type="button"
        class="text-[11px] text-fg-muted hover:text-fg-primary"
        title="导出当前素材标注 JSON"
        @click="exportAnnotations('json')"
      >
        JSON
      </button>
      <button
        v-if="annotations.length"
        type="button"
        class="text-[11px] text-fg-muted hover:text-fg-primary"
        title="导出当前素材标注 CSV"
        @click="exportAnnotations('csv')"
      >
        CSV
      </button>
    </div>
    <ul
      v-if="annotations.length"
      :ref="(el: unknown) => setListEl(el as HTMLElement | null)"
      class="mb-2 flex flex-col gap-1"
    >
      <li
        v-for="a in annotations"
        :key="a.id"
        :data-annotation-id="a.id"
        class="flex items-start gap-1.5 rounded px-0.5 py-0.5 text-[11px] text-fg-secondary transition-colors duration-fast"
        :class="focusedAnnotationId === a.id ? 'bg-surface-hover text-fg-primary' : ''"
        @mouseenter="setAnnotationFocus(a.id)"
        @mouseleave="clearAnnotationFocus()"
        @click="setAnnotationFocus(a.id)"
      >
        <span
          v-if="annotationStamp(a)"
          class="shrink-0 rounded bg-surface-hover px-1 font-mono text-[10px]"
          >{{ annotationStamp(a) }}</span
        >
        <span class="min-w-0 flex-1 break-words">{{ a.body }}</span>
        <button
          type="button"
          class="shrink-0 text-fg-muted hover:text-danger"
          title="删除这条标注"
          @click="removeAnnotation(a.id)"
        >
          ×
        </button>
      </li>
    </ul>
    <input
      v-model="annotationDraft"
      type="text"
      placeholder="写一条标注，回车保存"
      class="h-8 w-full rounded-[10px] border border-transparent bg-surface-hover px-3 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none focus:border-brand-500 dark:bg-surface-0"
      @keyup.enter="addAnnotation"
    />
    <p v-if="annotationError" class="mt-1 text-[11px] text-danger">{{ annotationError }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { PhotoAnnotation } from '@shared/annotations'
import { useAnnotationFocus } from '../composables/useAnnotationFocus'

const props = defineProps<{
  annotations: PhotoAnnotation[]
  annotationError: string
  annotationStamp: (a: PhotoAnnotation) => string
  addAnnotation: () => Promise<void>
  removeAnnotation: (id: string) => Promise<void>
  exportAnnotations: (format: 'json' | 'csv') => void
  setListEl: (el: HTMLElement | null) => void
}>()
const annotationDraft = defineModel<string>('annotationDraft', { required: true })
const annotations = computed(() => props.annotations)
const annotationError = computed(() => props.annotationError)
const { annotationStamp, addAnnotation, removeAnnotation, exportAnnotations, setListEl } = props
const {
  activeAnnotationId: focusedAnnotationId,
  setAnnotationFocus,
  clearAnnotationFocus
} = useAnnotationFocus()
</script>
