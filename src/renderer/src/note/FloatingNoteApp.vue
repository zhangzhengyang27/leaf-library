<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const noteId = new URLSearchParams(window.location.search).get('noteId') ?? ''

const title = ref('')
const content = ref('')
const loading = ref(true)
const errorText = ref('')
const status = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const updatedAt = ref<number | null>(null)

let hydrating = true
let saveTimer: ReturnType<typeof setTimeout> | undefined

async function load(): Promise<void> {
  if (!noteId) {
    errorText.value = '缺少笔记 ID'
    loading.value = false
    return
  }
  try {
    const note = await window.api.frond.notes.get(noteId)
    if (!note) {
      errorText.value = '笔记不存在或已被删除'
    } else {
      title.value = note.title
      content.value = note.content
      updatedAt.value = note.updatedAt
    }
  } catch (error) {
    errorText.value = `读取失败：${(error as Error).message}`
  } finally {
    loading.value = false
    hydrating = false
  }
}

async function save(): Promise<void> {
  if (!noteId || errorText.value) return
  status.value = 'saving'
  try {
    const updated = await window.api.frond.notes.update(noteId, {
      title: title.value,
      content: content.value
    })
    if (!updated) {
      status.value = 'error'
      return
    }
    updatedAt.value = updated.updatedAt
    status.value = 'saved'
  } catch {
    status.value = 'error'
  }
}

watch([title, content], () => {
  if (hydrating) return
  status.value = 'idle'
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void save(), 500)
})

function closeWindow(): void {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = undefined
  }
  void window.api.frond.notes.closeFloating(noteId)
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    closeWindow()
  }
}

onMounted(() => {
  void load()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    class="note-shell flex h-screen w-screen flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface-1"
  >
    <div class="note-drag flex shrink-0 items-center gap-2 border-b border-line-subtle px-3 py-2">
      <span class="flex-1 truncate text-2xs font-medium uppercase tracking-wide text-fg-muted">
        浮动笔记
      </span>
      <button
        class="note-nodrag rounded-md px-1.5 py-0.5 text-xs text-fg-secondary hover:bg-surface-hover"
        title="关闭（Esc）"
        @click="closeWindow"
      >
        ×
      </button>
    </div>

    <div v-if="loading" class="flex flex-1 items-center justify-center text-xs text-fg-muted">
      加载中…
    </div>
    <div
      v-else-if="errorText"
      class="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center"
    >
      <p class="text-xs text-fg-secondary">{{ errorText }}</p>
      <button
        class="note-nodrag rounded-lg border border-line-subtle px-2 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
        @click="closeWindow"
      >
        关闭
      </button>
    </div>
    <template v-else>
      <input
        v-model="title"
        class="note-nodrag shrink-0 border-b border-line-subtle bg-transparent px-3 py-2 text-sm font-semibold text-fg-primary outline-none placeholder:text-fg-muted"
        placeholder="无标题笔记"
        spellcheck="false"
      />
      <textarea
        v-model="content"
        class="note-nodrag min-h-0 flex-1 resize-none bg-transparent px-3 py-2 text-[13px] leading-relaxed text-fg-primary outline-none placeholder:text-fg-muted"
        placeholder="开始记录…（编辑自动保存）"
        spellcheck="false"
      ></textarea>
      <div
        class="flex shrink-0 items-center justify-between border-t border-line-subtle px-3 py-1.5"
      >
        <span class="text-2xs text-fg-muted">
          <template v-if="status === 'saving'">保存中…</template>
          <template v-else-if="status === 'saved'">已保存</template>
          <template v-else-if="status === 'error'">保存失败，继续编辑后重试</template>
          <template v-else-if="updatedAt"
            >上次保存 {{ new Date(updatedAt).toLocaleTimeString() }}</template
          >
        </span>
        <span class="text-2xs text-fg-muted">Esc 关闭</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.note-shell {
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.22);
}
.note-drag {
  -webkit-app-region: drag;
  user-select: none;
}
.note-nodrag {
  -webkit-app-region: no-drag;
}
</style>
