<script setup lang="ts">
/**
 * 悬停放大浮层（单例）：挂在 PhotoGrid 根部，经 Teleport 到 body。
 * 只负责渲染 useHoverEnlarge 的 session 与 Z 键按住状态，不逐卡持有计时器。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  cancelHideHoverEnlarge,
  computeHoverEnlargePosition,
  scheduleHideHoverEnlarge,
  setZHeld,
  useHoverEnlarge
} from '../composables/useHoverEnlarge'

const PANEL_WIDTH = 560
const PANEL_ESTIMATED_HEIGHT = 600

const { session } = useHoverEnlarge()
const imageFailed = ref(false)

watch(
  () => session.value?.photo.id,
  () => {
    imageFailed.value = false
  }
)

const previewSrc = computed(() => {
  const photo = session.value?.photo
  if (!photo) return ''
  if (imageFailed.value) return `thumb://256/${photo.id}`
  return `thumb://1024/${photo.id}`
})

const position = computed(() => {
  const current = session.value
  if (!current) return null
  return computeHoverEnlargePosition(
    current.anchor,
    { width: window.innerWidth, height: window.innerHeight },
    PANEL_WIDTH,
    PANEL_ESTIMATED_HEIGHT
  )
})

const dimensions = computed(() => {
  const photo = session.value?.photo
  if (!photo?.width || !photo.height) return ''
  return `${photo.width} × ${photo.height}`
})

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key.toLowerCase() !== 'z' || e.repeat) return
  if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) return
  setZHeld(true)
}

function onKeyUp(e: KeyboardEvent): void {
  if (e.key.toLowerCase() !== 'z') return
  setZHeld(false)
}

function onWindowBlur(): void {
  setZHeld(false)
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onWindowBlur)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  setZHeld(false)
})
</script>

<template>
  <Teleport to="body">
    <figure
      v-if="session && position"
      data-test="hover-enlarge-layer"
      class="pointer-events-auto fixed z-[100] m-0 overflow-hidden rounded-lg border border-line-default bg-surface-2 p-2 shadow-2xl"
      :style="{
        left: `${position.left}px`,
        top: `${position.top}px`,
        width: `${position.width}px`
      }"
      :aria-label="`放大预览：${session.photo.fileName}`"
      @mouseenter="cancelHideHoverEnlarge"
      @mouseleave="scheduleHideHoverEnlarge"
    >
      <div class="flex items-center justify-center overflow-hidden rounded-md bg-surface-1">
        <img
          :src="previewSrc"
          :alt="session.photo.fileName"
          class="block max-h-[min(68vh,560px)] w-auto max-w-full object-contain"
          draggable="false"
          @error="imageFailed = true"
        />
      </div>
      <figcaption class="mt-1.5 flex items-center justify-between gap-3 px-0.5">
        <span class="min-w-0 truncate text-2xs font-medium text-fg-primary">
          {{ session.photo.fileName }}
        </span>
        <span class="shrink-0 text-2xs text-fg-tertiary">
          {{ dimensions || '悬停放大' }}
          <template v-if="session.source === 'z'"> · 松开 Z 关闭</template>
        </span>
      </figcaption>
    </figure>
  </Teleport>
</template>
