<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NCheckbox, NEmpty, NInput, NModal, NTag } from 'naive-ui'
import FrondPageLayout from '@components/frond/FrondPageLayout.vue'
import { useToast } from '@composables/useToast'
import type { Note, NoteFolder } from '@shared/frond/wire/data'

const toast = useToast()

const notes = ref<Note[]>([])
const folders = ref<NoteFolder[]>([])
const selectedId = ref<string | null>(null)
const selected = computed(() => notes.value.find((n) => n.id === selectedId.value) ?? null)

const view = ref<'all' | 'pinned' | 'trash' | 'folder'>('all')
const folderId = ref<string | null>(null)
const search = ref('')

const draftTitle = ref('')
const draftContent = ref('')
const draftFolderId = ref<string | null>(null)
const draftPinned = ref(false)
const dirty = ref(false)
const saving = ref(false)

const folderName = computed(
  () => folders.value.find((f) => f.id === draftFolderId.value)?.name ?? '未分类'
)

function filterParams(): {
  folderId?: string | null
  isPinned?: boolean
  isDeleted?: boolean
  search?: string
} {
  const f: { folderId?: string | null; isPinned?: boolean; isDeleted?: boolean; search?: string } =
    {}
  if (view.value === 'trash') f.isDeleted = true
  else {
    f.isDeleted = false
    if (view.value === 'pinned') f.isPinned = true
    if (view.value === 'folder') f.folderId = folderId.value
  }
  if (search.value.trim()) f.search = search.value.trim()
  return f
}

async function loadNotes(): Promise<void> {
  try {
    notes.value = await window.api.frond.notes.list(filterParams())
    if (selectedId.value && !notes.value.some((n) => n.id === selectedId.value)) {
      selectedId.value = notes.value[0]?.id ?? null
    }
    if (!selectedId.value) selectedId.value = notes.value[0]?.id ?? null
    syncDraft()
  } catch (error) {
    toast.error('笔记加载失败', { description: (error as Error).message })
  }
}

async function loadFolders(): Promise<void> {
  try {
    folders.value = await window.api.frond.notes.folders()
  } catch {
    /* ignore */
  }
}

function syncDraft(): void {
  const n = selected.value
  draftTitle.value = n?.title ?? ''
  draftContent.value = n?.content ?? ''
  draftFolderId.value = n?.folderId ?? null
  draftPinned.value = n?.isPinned ?? false
  dirty.value = false
}

watch(selectedId, syncDraft)
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void loadNotes(), 180)
})
watch([view, folderId], () => void loadNotes())
watch([draftTitle, draftContent, draftFolderId, draftPinned], () => {
  if (selected.value) dirty.value = true
})

async function openFloating(): Promise<void> {
  const note = selected.value
  if (!note || note.isDeleted) {
    toast.warning('请先选择一条未删除的笔记')
    return
  }
  try {
    if (dirty.value) await saveNote()
    const ok = await window.api.frond.notes.openFloating(note.id)
    if (!ok) toast.error('无法打开浮动窗：笔记不存在')
  } catch (error) {
    toast.error('打开浮动窗失败', { description: (error as Error).message })
  }
}

async function createNote(): Promise<void> {
  try {
    const note = await window.api.frond.notes.add({
      title: '无标题笔记',
      content: '',
      folderId: view.value === 'folder' ? folderId.value : null
    })
    view.value = 'all'
    await loadNotes()
    selectedId.value = note.id
    syncDraft()
  } catch (error) {
    toast.error('新建笔记失败', { description: (error as Error).message })
  }
}

async function saveNote(): Promise<void> {
  const n = selected.value
  if (!n) return
  saving.value = true
  try {
    await window.api.frond.notes.update(n.id, {
      title: draftTitle.value.trim(),
      content: draftContent.value,
      folderId: draftFolderId.value,
      isPinned: draftPinned.value
    })
    dirty.value = false
    await loadNotes()
    toast.success('笔记已保存')
  } catch (error) {
    toast.error('保存笔记失败', { description: (error as Error).message })
  } finally {
    saving.value = false
  }
}

async function togglePin(): Promise<void> {
  const n = selected.value
  if (!n) return
  try {
    if (dirty.value) await saveNote()
    await window.api.frond.notes.togglePin(n.id)
    await loadNotes()
  } catch (error) {
    toast.error('操作失败', { description: (error as Error).message })
  }
}

async function trashNote(): Promise<void> {
  const n = selected.value
  if (!n) return
  try {
    await window.api.frond.notes.trash(n.id)
    selectedId.value = null
    await loadNotes()
  } catch (error) {
    toast.error('移入回收站失败', { description: (error as Error).message })
  }
}

async function restoreNote(): Promise<void> {
  const n = selected.value
  if (!n) return
  try {
    await window.api.frond.notes.restore(n.id)
    await loadNotes()
  } catch (error) {
    toast.error('恢复失败', { description: (error as Error).message })
  }
}

async function permanentDelete(): Promise<void> {
  const n = selected.value
  if (!n) return
  try {
    await window.api.frond.notes.permanentDelete(n.id)
    selectedId.value = null
    await loadNotes()
  } catch (error) {
    toast.error('彻底删除失败', { description: (error as Error).message })
  }
}

// 文件夹管理
const folderModal = ref(false)
const newFolderName = ref('')

async function addFolder(): Promise<void> {
  const name = newFolderName.value.trim()
  if (!name) return
  try {
    await window.api.frond.notes.addFolder(name)
    newFolderName.value = ''
    await loadFolders()
  } catch (error) {
    toast.error('创建文件夹失败', { description: (error as Error).message })
  }
}

async function deleteFolder(folder: NoteFolder): Promise<void> {
  try {
    await window.api.frond.notes.deleteFolder(folder.id)
    if (folderId.value === folder.id) {
      view.value = 'all'
      folderId.value = null
    }
    await Promise.all([loadFolders(), loadNotes()])
  } catch (error) {
    toast.error('删除文件夹失败', { description: (error as Error).message })
  }
}

function pickView(next: typeof view.value, fid: string | null = null): void {
  view.value = next
  folderId.value = fid
  selectedId.value = null
}

const unsubs: Array<() => void> = []
onMounted(() => {
  void Promise.all([loadNotes(), loadFolders()])
  unsubs.push(window.api.frond.notes.onChanged(() => void loadNotes()))
})
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  for (const off of unsubs) off()
})
</script>

<template>
  <FrondPageLayout
    title="笔记"
    subtitle="Markdown 风格笔记 · 文件夹 · 置顶 · 回收站"
    icon="ic-toolbar-action"
  >
    <template #actions>
      <NButton size="small" :disabled="!selected || selected.isDeleted" @click="openFloating">
        浮动窗
      </NButton>
      <NButton size="small" @click="folderModal = true">管理文件夹</NButton>
      <NButton type="primary" size="small" @click="createNote">新建笔记</NButton>
    </template>

    <div class="flex h-full min-h-0">
      <!-- 侧栏 -->
      <aside class="flex w-52 shrink-0 flex-col border-r border-line-subtle bg-surface-1">
        <div class="p-3">
          <NInput v-model:value="search" size="small" clearable placeholder="搜索笔记…" />
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <button
            v-for="item in [
              { key: 'all', label: '全部笔记' },
              { key: 'pinned', label: '置顶' },
              { key: 'trash', label: '回收站' }
            ]"
            :key="item.key"
            class="mb-0.5 flex w-full items-center rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-hover"
            :class="
              view === item.key
                ? 'bg-surface-hover font-medium text-fg-primary'
                : 'text-fg-secondary'
            "
            @click="pickView(item.key as typeof view)"
          >
            {{ item.label }}
          </button>
          <div class="mb-1 mt-3 px-2 text-2xs font-medium uppercase tracking-wide text-fg-muted">
            文件夹
          </div>
          <button
            v-for="f in folders"
            :key="f.id"
            class="mb-0.5 flex w-full items-center rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-hover"
            :class="
              view === 'folder' && folderId === f.id
                ? 'bg-surface-hover font-medium text-fg-primary'
                : 'text-fg-secondary'
            "
            @click="pickView('folder', f.id)"
          >
            <span class="truncate">{{ f.name }}</span>
          </button>
          <div v-if="folders.length === 0" class="px-2 text-xs text-fg-muted">暂无文件夹</div>
        </div>
      </aside>

      <!-- 列表 -->
      <div class="flex w-72 shrink-0 flex-col border-r border-line-subtle bg-surface-1/60">
        <div
          class="flex h-10 shrink-0 items-center border-b border-line-subtle px-3 text-xs text-fg-secondary"
        >
          {{ notes.length }} 篇
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-2">
          <NEmpty v-if="notes.length === 0" size="small" description="暂无笔记" class="mt-8" />
          <button
            v-for="n in notes"
            :key="n.id"
            class="mb-1.5 w-full rounded-lg border px-3 py-2 text-left transition-colors"
            :class="
              n.id === selectedId
                ? 'border-brand-500/60 bg-brand-500/10'
                : 'border-transparent hover:bg-surface-hover'
            "
            @click="selectedId = n.id"
          >
            <div class="flex items-center gap-1.5">
              <span class="min-w-0 flex-1 truncate text-sm font-medium text-fg-primary">
                {{ n.title || '无标题笔记' }}
              </span>
              <span v-if="n.isPinned" class="text-amber-500">★</span>
            </div>
            <p class="mt-1 line-clamp-2 text-xs text-fg-muted">
              {{ n.content.slice(0, 120) || '空笔记' }}
            </p>
          </button>
        </div>
      </div>

      <!-- 编辑器 -->
      <div class="flex min-w-0 flex-1 flex-col">
        <NEmpty v-if="!selected" description="选择或新建一篇笔记" class="mt-24" />
        <template v-else>
          <div class="flex shrink-0 items-center gap-2 border-b border-line-subtle px-5 py-2">
            <NTag size="small" :bordered="false">{{ folderName }}</NTag>
            <span v-if="dirty" class="text-2xs text-amber-600">未保存</span>
            <div class="ml-auto flex items-center gap-1.5">
              <template v-if="view !== 'trash'">
                <NButton
                  size="small"
                  quaternary
                  :type="draftPinned ? 'warning' : 'default'"
                  @click="togglePin"
                >
                  {{ draftPinned ? '取消置顶' : '置顶' }}
                </NButton>
                <NButton size="small" @click="trashNote">移入回收站</NButton>
                <NButton
                  size="small"
                  type="primary"
                  :loading="saving"
                  :disabled="!dirty"
                  @click="saveNote"
                >
                  保存
                </NButton>
              </template>
              <template v-else>
                <NButton size="small" type="primary" @click="restoreNote">恢复</NButton>
                <NButton size="small" type="error" secondary @click="permanentDelete"
                  >彻底删除</NButton
                >
              </template>
            </div>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto p-5">
            <NInput
              v-model:value="draftTitle"
              :readonly="view === 'trash'"
              placeholder="标题"
              class="mb-3 text-lg font-semibold"
            />
            <div v-if="view !== 'trash'" class="mb-3 flex items-center gap-2">
              <span class="text-xs text-fg-secondary">文件夹：</span>
              <select
                v-model="draftFolderId"
                class="rounded-md border border-line-default bg-surface-1 px-2 py-1 text-xs text-fg-primary"
              >
                <option :value="null">未分类</option>
                <option v-for="f in folders" :key="f.id" :value="f.id">{{ f.name }}</option>
              </select>
              <NCheckbox v-model:checked="draftPinned" class="ml-2 text-xs">置顶</NCheckbox>
            </div>
            <NInput
              v-model:value="draftContent"
              type="textarea"
              :readonly="view === 'trash'"
              :autosize="{ minRows: 16 }"
              placeholder="开始记录…"
            />
          </div>
        </template>
      </div>
    </div>

    <NModal
      v-model:show="folderModal"
      preset="card"
      title="笔记文件夹"
      :style="{ width: 'min(440px, 92vw)' }"
    >
      <div class="space-y-2">
        <div class="flex gap-1.5">
          <NInput
            v-model:value="newFolderName"
            size="small"
            placeholder="新文件夹名称"
            @keyup.enter="addFolder"
          />
          <NButton size="small" type="primary" @click="addFolder">添加</NButton>
        </div>
        <div
          v-for="f in folders"
          :key="f.id"
          class="flex items-center justify-between rounded-md bg-surface-2 px-3 py-1.5"
        >
          <span class="text-sm text-fg-primary">{{ f.name }}</span>
          <NButton size="tiny" quaternary type="error" @click="deleteFolder(f)">删除</NButton>
        </div>
        <div v-if="folders.length === 0" class="text-xs text-fg-muted">暂无文件夹</div>
      </div>
    </NModal>
  </FrondPageLayout>
</template>
