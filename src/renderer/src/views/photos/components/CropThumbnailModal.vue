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
              在原图上拖一个框；拖动框可移动，拖边角可缩放。只改封面，不改原图。
            </p>
          </div>
          <NButton
            class="rounded p-1 text-fg-muted hover:bg-white/10 hover:text-fg"
            @click="emit('close')"
          >
            ✕
          </NButton>
        </div>

        <div class="max-h-[65vh] overflow-auto p-4">
          <div
            ref="stageEl"
            data-testid="crop-stage"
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
              data-testid="crop-box"
              class="absolute cursor-move border-2 border-primary bg-primary/20"
              :style="{
                left: `${box.x * 100}%`,
                top: `${box.y * 100}%`,
                width: `${box.w * 100}%`,
                height: `${box.h * 100}%`
              }"
              @mousedown.stop.prevent="startMove"
            >
              <span
                v-for="handle in HANDLES"
                :key="handle.name"
                :data-handle="handle.name"
                class="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-primary bg-white shadow-sm"
                :style="{
                  left: `${handle.x * 100}%`,
                  top: `${handle.y * 100}%`,
                  cursor: handle.cursor
                }"
                @mousedown.stop.prevent="startResize(handle.name, $event)"
              />
            </div>
          </div>
          <p v-if="box" class="mt-2 text-center text-xs text-fg-muted">
            选区 {{ Math.round(box.w * 100) }}% × {{ Math.round(box.h * 100) }}%
          </p>
          <p v-else class="mt-2 text-center text-xs text-fg-muted">拖拽选择要作为封面的区域</p>
        </div>

        <div class="flex items-center justify-end gap-2 border-t border-white/10 px-4 py-3">
          <NButton
            class="rounded-md px-3 py-1.5 text-xs text-fg-muted hover:bg-white/10"
            @click="emit('close')"
          >
            取消
          </NButton>
          <NButton
            class="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            :disabled="!box || busy"
            @click="confirm"
          >
            {{ busy ? '生成中…' : '应用裁切' }}
          </NButton>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { NButton } from 'naive-ui'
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

const MIN_SIZE = 0.01
const HANDLES = [
  { name: 'nw', x: 0, y: 0, cursor: 'nwse-resize' },
  { name: 'n', x: 0.5, y: 0, cursor: 'ns-resize' },
  { name: 'ne', x: 1, y: 0, cursor: 'nesw-resize' },
  { name: 'e', x: 1, y: 0.5, cursor: 'ew-resize' },
  { name: 'se', x: 1, y: 1, cursor: 'nwse-resize' },
  { name: 's', x: 0.5, y: 1, cursor: 'ns-resize' },
  { name: 'sw', x: 0, y: 1, cursor: 'nesw-resize' },
  { name: 'w', x: 0, y: 0.5, cursor: 'ew-resize' }
] as const
type HandleName = (typeof HANDLES)[number]['name']
type DragMode = 'new' | 'move' | HandleName
interface DragState {
  mode: DragMode
  from: { x: number; y: number }
  initial: CropRect | null
}
let drag: DragState | null = null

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

function beginDrag(mode: DragMode, from: { x: number; y: number }, initial: CropRect | null): void {
  drag = { mode, from, initial }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp, { once: true })
}

function startDrag(e: MouseEvent): void {
  const p = pointOf(e)
  if (!p) return
  box.value = { x: p.x, y: p.y, w: 0, h: 0 }
  beginDrag('new', p, null)
}

function startMove(e: MouseEvent): void {
  if (!box.value) return
  const p = pointOf(e)
  if (!p) return
  beginDrag('move', p, { ...box.value })
}

function startResize(name: HandleName, e: MouseEvent): void {
  if (!box.value) return
  const p = pointOf(e)
  if (!p) return
  beginDrag(name, p, { ...box.value })
}

function moveBox(
  initial: CropRect,
  from: { x: number; y: number },
  p: { x: number; y: number }
): CropRect {
  return {
    ...initial,
    x: clamp01(Math.min(initial.x + p.x - from.x, 1 - initial.w)),
    y: clamp01(Math.min(initial.y + p.y - from.y, 1 - initial.h))
  }
}

/** 拖边/角：对边为锚点，最小边 0.01，不越过舞台边界。 */
function resizeBox(initial: CropRect, mode: HandleName, p: { x: number; y: number }): CropRect {
  let x = initial.x
  let y = initial.y
  let w = initial.w
  let h = initial.h
  if (mode.includes('w')) {
    const right = initial.x + initial.w
    x = Math.max(0, Math.min(clamp01(p.x), right - MIN_SIZE))
    w = right - x
  }
  if (mode.includes('e')) {
    const left = initial.x
    const right = Math.max(clamp01(p.x), left + MIN_SIZE)
    w = Math.min(1, right) - left
  }
  if (mode.includes('n')) {
    const bottom = initial.y + initial.h
    y = Math.max(0, Math.min(clamp01(p.y), bottom - MIN_SIZE))
    h = bottom - y
  }
  if (mode.includes('s')) {
    const top = initial.y
    const bottom = Math.max(clamp01(p.y), top + MIN_SIZE)
    h = Math.min(1, bottom) - top
  }
  return { x, y, w, h }
}

function onMove(e: MouseEvent): void {
  if (!drag) return
  const p = pointOf(e)
  if (!p) return
  if (drag.mode === 'new') {
    box.value = {
      x: Math.min(drag.from.x, p.x),
      y: Math.min(drag.from.y, p.y),
      w: Math.abs(p.x - drag.from.x),
      h: Math.abs(p.y - drag.from.y)
    }
    return
  }
  if (!drag.initial) return
  box.value =
    drag.mode === 'move'
      ? moveBox(drag.initial, drag.from, p)
      : resizeBox(drag.initial, drag.mode, p)
}

function onUp(): void {
  window.removeEventListener('mousemove', onMove)
  const mode = drag?.mode
  drag = null
  if (mode === 'new' && box.value && (box.value.w < MIN_SIZE || box.value.h < MIN_SIZE)) {
    box.value = null
  }
}

function confirm(): void {
  if (!box.value) return
  // IPC 使用结构化克隆，不能直接传响应式 Proxy
  emit('apply', { ...box.value })
}
</script>
