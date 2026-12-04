<script setup lang="ts">
/**
 * A-07 · 工作区场景 popover：保存当前「视图 + 布局 + 排序 + 筛选」，
 * 或一键应用/删除已存场景。与「筛选预设」并排，但语义是完整工作现场。
 */
import { onBeforeUnmount, ref } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import type { SmartAlbumRules } from '@shared/smartAlbumRules'
import type { LibraryLayout, LibrarySort } from '@renderer/stores/libraryTabs'
import {
  addWorkspaceScene,
  loadWorkspaceScenes,
  removeWorkspaceScene,
  summarizeScene,
  type WorkspaceScene
} from '../constants/workspaceScenes'

const props = defineProps<{
  currentRules: SmartAlbumRules
  currentView: string
  currentTitle: string
  layout: LibraryLayout
  sortBy: LibrarySort
}>()

const emit = defineEmits<{ (e: 'apply', scene: WorkspaceScene): void }>()

const open = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const list = ref<WorkspaceScene[]>([])
const nameInput = ref('')
const error = ref('')

let outsideTimer: number | undefined

function toggleOpen(): void {
  open.value = !open.value
  if (open.value) {
    list.value = loadWorkspaceScenes()
    error.value = ''
    outsideTimer = window.setTimeout(() => {
      outsideTimer = undefined
      document.addEventListener('mousedown', onOutside, true)
      window.addEventListener('keydown', onEsc, true)
    }, 0)
  }
}

function onOutside(e: MouseEvent): void {
  if (rootEl.value && !rootEl.value.contains(e.target as Node)) close()
}

function onEsc(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation()
    close()
  }
}

function close(): void {
  open.value = false
  if (outsideTimer !== undefined) {
    window.clearTimeout(outsideTimer)
    outsideTimer = undefined
  }
  document.removeEventListener('mousedown', onOutside, true)
  window.removeEventListener('keydown', onEsc, true)
}

function saveCurrent(): void {
  const res = addWorkspaceScene({
    name: nameInput.value,
    view: props.currentView,
    title: props.currentTitle,
    layout: props.layout,
    sortBy: props.sortBy,
    rules: props.currentRules
  })
  error.value = res.error ?? ''
  if (!res.error) {
    list.value = res.list
    nameInput.value = ''
  }
}

function apply(scene: WorkspaceScene): void {
  emit('apply', scene)
  close()
}

function drop(id: string): void {
  list.value = removeWorkspaceScene(id)
}

onBeforeUnmount(close)
</script>

<template>
  <div ref="rootEl" class="relative">
    <button
      type="button"
      class="flex size-6 items-center justify-center rounded text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg-primary"
      :class="open ? 'bg-surface-hover text-fg-primary' : ''"
      title="工作区场景"
      aria-label="工作区场景"
      @click="toggleOpen"
    >
      <AppIcon icon="ic_clock" :size="14" />
    </button>

    <div
      v-if="open"
      class="absolute right-0 top-7 z-50 w-80 rounded-lg border border-line-default bg-surface-3 p-2 shadow-lg"
    >
      <div class="flex items-center gap-1.5">
        <input
          v-model="nameInput"
          type="text"
          placeholder="把当前工作现场存为场景…"
          class="min-w-0 flex-1 rounded border border-line-default bg-surface-1 px-2 py-1 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
          @keydown.enter.prevent="saveCurrent"
        />
        <button
          type="button"
          class="shrink-0 rounded bg-brand-500 px-2 py-1 text-xs text-white disabled:opacity-40"
          :disabled="!nameInput.trim()"
          @click="saveCurrent"
        >
          保存
        </button>
      </div>
      <p v-if="error" class="mt-1 text-[10px] text-danger-500">{{ error }}</p>

      <p v-if="list.length === 0" class="mt-2 px-0.5 text-[11px] leading-relaxed text-fg-muted">
        还没有场景。切到项目文件夹、调好筛选和布局，再起个名字存下来。
      </p>

      <ul v-else class="mt-2 max-h-72 overflow-y-auto">
        <li
          v-for="s in list"
          :key="s.id"
          class="group flex items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-surface-hover"
        >
          <button type="button" class="min-w-0 flex-1 text-left" @click="apply(s)">
            <span class="block truncate text-xs text-fg-primary">{{ s.name }}</span>
            <span class="mt-0.5 block truncate text-[10px] text-fg-muted">
              {{ summarizeScene(s) }}
            </span>
          </button>
          <button
            type="button"
            class="mt-0.5 shrink-0 rounded p-0.5 text-fg-muted opacity-0 hover:text-danger-500 group-hover:opacity-100"
            title="删除场景"
            aria-label="删除场景"
            @click.stop="drop(s.id)"
          >
            <AppIcon icon="ic_trashbin" :size="12" />
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
