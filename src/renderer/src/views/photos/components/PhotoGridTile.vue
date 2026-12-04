<template>
  <div
    :data-photo-id="photo.id"
    class="photo-item group relative flex cursor-pointer flex-col"
    :class="cut ? 'opacity-40' : ''"
    draggable="true"
    @click="emit('click', { photo, e: $event })"
    @dblclick="emit('dblclick', { photo, e: $event })"
    @contextmenu.prevent="emit('contextmenu', { photo, x: $event.clientX, y: $event.clientY })"
    @dragstart="emit('dragstart', { photo, e: $event })"
  >
    <div
      :class="[
        'thumb-wrap relative w-full overflow-hidden rounded-[3px] border-2 transition-all duration-fast',
        thumbHeight === undefined ? 'aspect-square' : '',
        thumbBgClass,
        selected || navActive ? 'border-brand-500' : 'border-transparent'
      ]"
      :style="thumbHeight === undefined ? undefined : { height: `${thumbHeight}px` }"
      :title="tooltip"
    >
      <HoverPreview :photo="photo" />
      <PhotoGridOverlay
        :photo="photo"
        :selected="selected"
        :mode="mode"
        :show-bar="display.showHoverBar"
        @restore="emit('restore', photo.id)"
        @preview="emit('preview', photo)"
      />
    </div>
    <CardMeta
      :selected="selected"
      :show-name="display.showName"
      :show-summary="display.showSummary !== 'none'"
      :renaming="renaming"
      :rename-value="renameValue"
      :name="name"
      :summary="summary"
      @update:rename-value="emit('update:rename-value', $event)"
      @rename-commit="emit('rename-commit')"
      @rename-cancel="emit('rename-cancel')"
    />
    <!-- D-07：搜索页命中字段（title 里是片段，不额外占一行） -->
    <div v-if="photo.searchHits?.length" class="mt-0.5 flex flex-wrap gap-1 px-0.5">
      <span
        v-for="hit in photo.searchHits"
        :key="hit.field"
        :title="hit.snippet"
        class="rounded-sm bg-brand-500/10 px-1 py-px text-[10px] leading-4 text-brand-600"
      >
        {{ hit.label }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Photo } from '../../../types/photo'
import type { DisplayOptions } from '@renderer/stores/libraryTabs'
import HoverPreview from './HoverPreview.vue'
import PhotoGridOverlay from './PhotoGridOverlay.vue'
import CardMeta from './CardMeta.vue'

withDefaults(
  defineProps<{
    photo: Photo
    selected: boolean
    navActive?: boolean
    cut?: boolean
    mode?: 'normal' | 'trash'
    display: DisplayOptions
    thumbBgClass: string
    /** 自适应行布局用固定缩略图高度；不传则 aspect-square */
    thumbHeight?: number
    name: string
    summary: string
    tooltip: string
    renaming?: boolean
    renameValue?: string
  }>(),
  {
    navActive: false,
    cut: false,
    mode: 'normal',
    renaming: false,
    renameValue: ''
  }
)

const emit = defineEmits<{
  click: [payload: { photo: Photo; e: MouseEvent }]
  dblclick: [payload: { photo: Photo; e: MouseEvent }]
  contextmenu: [payload: { photo: Photo; x: number; y: number }]
  dragstart: [payload: { photo: Photo; e: DragEvent }]
  restore: [photoId: string]
  preview: [photo: Photo]
  'update:rename-value': [value: string]
  'rename-commit': []
  'rename-cancel': []
}>()
</script>
