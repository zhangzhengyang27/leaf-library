<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[1200] flex items-center justify-center bg-black/70 p-4"
      @click.self="emit('close')"
    >
      <div class="w-full max-w-3xl rounded-xl border border-white/10 bg-bg-elevated shadow-2xl">
        <div class="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h3 class="text-sm font-semibold text-fg">裁切封面</h3>
            <p class="mt-0.5 text-xs text-fg-muted">
              在原图上拖一个框；只改封面，不改原图。应用后写入 crop sidecar，可随时恢复。
            </p>
          </div>
          <button class="rounded p-1 text-fg-muted hover:bg-white/10 hover:text-fg" @click="emit('close')">
            ✕
          </button>
        </div>

        <div class="max-h-[65vh] overflow-auto p-4">
          <div
            ref="stageEl"
            class="relative mx-auto w-fit max-w-full cursor-crosshair select-none overflow-hidden rounded bg-black"
            @mousedown.prevent="startDrag"
          >
            <img
              :src="src"
              alt=""
              class="block max-h-[58vh] max-w-full object-contain"
              draggable="false"
            />
            <div
              v-if="box"
              class="pointer-events-none absolute border-2 border-primary bg-primary/20"
              :style="{
                left: `${box.x * 100}%`,
                top: `${box.y * 100}%`,
                width: `${box.w * 100}%`,
                height: `${box.h * 100}%`
              }"
            />
          </div>
          <p v-if="box" class="mt-2 text-center text-xs text-fg-muted">
            选区 {{ Math.round(box.w * 100) }}% × {{ Math.round(box.h * 100) }}%
          </p>
          <p v-else class="mt-2 text-center text-xs text-fg-muted">拖拽选择要作为封面的区域</p>
        </div>

        <div class="flex items-center justify-end gap-2 border-t border-white/10 px-4 py-3">
          <button class="rounded-md px-3 py-1.5 text-xs text-fg-muted hover:bg-white/10" @click="emit('close')">
            取消
          </button>
          <button
            class="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            :disabled="!box || busy"
            @click="confirm"
          >
            {{ busy ? '生成中…' : '应用裁切' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { CropRect } from '@shared/cropRect'

const props = defineProps<{
  open: boolean
  src: string
  busy?: boolean
}>()

const emit = defineEmits<{
  close: []
  apply: [rect: CropRect]
}>()

const stageEl = ref<HTMLElement | null>(null)
const box = ref<CropRect | null>(null)
let start: { x: number; y: number } | null = null

watch(
  () => props.open,
  (open) => {
    if (!open) box.value = null
  }
)

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function pointOf(e: MouseEvent): { x: number; y: number } | null {
  const el = stageEl.value
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return null
  return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) }
}

function startDrag(e: MouseEvent): void {
  const p = pointOf(e)
  if (!p) return
  start = p
  box.value = { x: p.x, y: p.y, w: 0, h: 0 }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp, { once: true })
}

function onMove(e: MouseEvent): void {
  if (!start) return
  const p = pointOf(e)
  if (!p) return
  box.value = {
    x: Math.min(start.x, p.x),
    y: Math.min(start.y, p.y),
    w: Math.abs(p.x - start.x),
    h: Math.abs(p.y - start.y)
  }
}

function onUp(): void {
  window.removeEventListener('mousemove', onMove)
  start = null
  if (box.value && (box.value.w < 0.01 || box.value.h < 0.01)) box.value = null
}

function confirm(): void {
  if (!box.value) return
  emit('apply', box.value)
}
</script>
