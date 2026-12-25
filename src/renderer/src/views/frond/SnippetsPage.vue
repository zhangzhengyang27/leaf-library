<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { NButton, NCheckbox, NEmpty, NInput, NModal, NPopconfirm, NSelect, NTag } from 'naive-ui'
import AppIcon from '@components/AppIcon.vue'
import FrondPageLayout from '@components/frond/FrondPageLayout.vue'
import { useToast } from '@composables/useToast'
import type { Folder, Snippet, SnippetContent, SnippetFilter, Tag } from '@shared/frond/wire/data'
import SnippetCodeEditor from './components/SnippetCodeEditor.vue'
import { shouldUseCodeEditor } from './snippetEditorLanguage'

const toast = useToast()

const snippets = ref<Snippet[]>([])
const folders = ref<Folder[]>([])
const tags = ref<Tag[]>([])
const loading = ref(true)
const selectedId = ref<string | null>(null)

const mode = ref<'all' | 'inbox' | 'favorites' | 'trash' | 'folder'>('all')
const folderId = ref<string | null>(null)
const search = ref('')
const tagId = ref<string | null>(null)

const selected = computed(() => snippets.value.find((s) => s.id === selectedId.value) ?? null)

const flatFolders = computed(() => {
  const out: Array<{ folder: Folder; depth: number }> = []
  const walk = (parentId: string | null, depth: number): void => {
    for (const f of folders.value.filter((x) => x.parentId === parentId)) {
      out.push({ folder: f, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
})

const tagName = (id: string): string => tags.value.find((t) => t.id === id)?.name ?? '未命名标签'

const filter = computed<SnippetFilter>(() => {
  const f: SnippetFilter = {}
  if (mode.value === 'trash') f.isDeleted = true
  else {
    f.isDeleted = false
    if (mode.value === 'inbox') f.isInbox = true
    if (mode.value === 'favorites') f.isFavorites = true
    if (mode.value === 'folder') f.folderId = folderId.value
  }
  if (search.value.trim()) f.search = search.value.trim()
  if (tagId.value) f.tagId = tagId.value
  return f
})

async function loadSnippets(): Promise<void> {
  try {
    snippets.value = await window.api.frond.snippets.list(filter.value)
    if (selectedId.value && !snippets.value.some((s) => s.id === selectedId.value)) {
      selectedId.value = snippets.value[0]?.id ?? null
    }
    if (!selectedId.value) selectedId.value = snippets.value[0]?.id ?? null
  } catch (error) {
    toast.error('片段加载失败', { description: (error as Error).message })
  }
}

async function loadMeta(): Promise<void> {
  try {
    const [fs, ts] = await Promise.all([
      window.api.frond.folders.list(),
      window.api.frond.tags.list()
    ])
    folders.value = fs
    tags.value = ts
  } catch {
    /* 元数据失败不阻断片段列表 */
  }
}

async function refreshAll(): Promise<void> {
  loading.value = true
  try {
    await Promise.all([loadSnippets(), loadMeta()])
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void loadSnippets(), 180)
})

const transferring = ref(false)

async function exportSnippets(): Promise<void> {
  transferring.value = true
  try {
    const res = await window.api.frond.snippets.exportAll()
    if (res.canceled) return
    if (res.ok) {
      toast.success(`已导出 ${res.count ?? 0} 个片段`, { description: res.filePath })
    } else {
      toast.error('导出失败', { description: res.error })
    }
  } catch (error) {
    toast.error('导出失败', { description: (error as Error).message })
  } finally {
    transferring.value = false
  }
}

async function importSnippets(): Promise<void> {
  transferring.value = true
  try {
    const res = await window.api.frond.snippets.importFile()
    if (res.canceled) return
    if (res.ok) {
      toast.success(`已导入 ${res.imported} 个片段`, {
        description: `跳过 ${res.skipped} 个（重复或无效），文件共 ${res.total} 个`
      })
      await refreshAll()
    } else {
      toast.error('导入失败', { description: res.error })
    }
  } catch (error) {
    toast.error('导入失败', { description: (error as Error).message })
  } finally {
    transferring.value = false
  }
}

async function importEspanso(): Promise<void> {
  transferring.value = true
  try {
    const res = await window.api.frond.snippets.importEspanso()
    if (res.canceled) return
    if (res.ok) {
      toast.success(`已从 Espanso 导入 ${res.imported} 个片段`, {
        description:
          res.warnings.length > 0
            ? `跳过 ${res.skipped} 个；${res.warnings.slice(0, 2).join('；')}${res.warnings.length > 2 ? '…' : ''}`
            : `跳过 ${res.skipped} 个（触发词重复或无效）`
      })
      await refreshAll()
    } else {
      toast.error('Espanso 导入失败', { description: res.error })
    }
  } catch (error) {
    toast.error('Espanso 导入失败', { description: (error as Error).message })
  } finally {
    transferring.value = false
  }
}
watch([mode, folderId, tagId], () => void loadSnippets())

const unsubs: Array<() => void> = []
onMounted(() => {
  void refreshAll()
  unsubs.push(window.api.frond.snippets.onChanged(() => void loadSnippets()))
  unsubs.push(window.api.frond.folders.onChanged(() => void loadMeta()))
  unsubs.push(window.api.frond.tags.onChanged(() => void loadMeta()))
})
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  for (const off of unsubs) off()
})

function pickMode(next: typeof mode.value, fid: string | null = null): void {
  mode.value = next
  folderId.value = fid
  selectedId.value = null
}

// ── 编辑器 ──
const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const form = reactive({
  name: '',
  trigger: '',
  description: '',
  folderId: null as string | null,
  tagIds: [] as string[],
  isFavorites: false,
  contents: [] as SnippetContent[]
})

const folderOptions = computed(() => [
  { label: '未分类', value: '' },
  ...flatFolders.value.map(({ folder, depth }) => ({
    label: `${'　'.repeat(depth)}${folder.name}`,
    value: folder.id
  }))
])
const tagOptions = computed(() => tags.value.map((t) => ({ label: t.name, value: t.id })))
const languageOptions = [
  'plaintext',
  'javascript',
  'typescript',
  'vue',
  'python',
  'go',
  'rust',
  'sql',
  'shell',
  'json',
  'html',
  'css',
  'markdown'
].map((l) => ({ label: l, value: l }))

function blankContent(): SnippetContent {
  return { id: '', label: '默认', value: '', language: 'plaintext', contentType: 'text' }
}

function openCreate(): void {
  editingId.value = null
  Object.assign(form, {
    name: '',
    trigger: '',
    description: '',
    folderId: mode.value === 'folder' ? folderId.value : null,
    tagIds: [],
    isFavorites: false,
    contents: [blankContent()]
  })
  modalOpen.value = true
}

function openEdit(snippet: Snippet): void {
  editingId.value = snippet.id
  Object.assign(form, {
    name: snippet.name,
    trigger: snippet.trigger ?? '',
    description: snippet.description ?? '',
    folderId: snippet.folderId ?? null,
    tagIds: [...snippet.tagIds],
    isFavorites: snippet.isFavorites,
    contents: snippet.contents.map((c) => ({ ...c }))
  })
  modalOpen.value = true
}

function addBlock(): void {
  form.contents.push({ ...blankContent(), label: `片段 ${form.contents.length + 1}` })
}
function removeBlock(index: number): void {
  if (form.contents.length <= 1) return
  form.contents.splice(index, 1)
}

async function saveSnippet(): Promise<void> {
  if (!form.name.trim()) {
    toast.warning('请填写片段名称')
    return
  }
  if (form.contents.every((c) => !c.value.trim())) {
    toast.warning('至少填写一段内容')
    return
  }
  saving.value = true
  try {
    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      trigger: form.trigger.trim(),
      folderId: form.folderId || null,
      tagIds: [...form.tagIds],
      isFavorites: form.isFavorites,
      isDeleted: false,
      contents: form.contents.map((c) => ({
        ...c,
        id: c.id || '',
        value: c.value,
        label: c.label.trim() || '文本'
      }))
    }
    if (editingId.value) {
      await window.api.frond.snippets.update(editingId.value, payload)
      toast.success('片段已更新')
    } else {
      const created = await window.api.frond.snippets.add(payload)
      selectedId.value = created.id
      toast.success('片段已创建')
    }
    modalOpen.value = false
    await loadSnippets()
  } catch (error) {
    toast.error('保存失败', { description: (error as Error).message })
  } finally {
    saving.value = false
  }
}

async function copyContent(content: SnippetContent): Promise<void> {
  try {
    if (content.contentType === 'rich' && typeof ClipboardItem !== 'undefined') {
      const html = content.value
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([html.replace(/<[^>]+>/g, '')], { type: 'text/plain' })
        })
      ])
    } else {
      await navigator.clipboard.writeText(content.value)
    }
    toast.success(`已复制「${content.label || '内容'}」`)
  } catch (error) {
    toast.error('复制失败', { description: (error as Error).message })
  }
}

async function action(fn: () => Promise<unknown>, okMsg?: string): Promise<void> {
  try {
    await fn()
    if (okMsg) toast.success(okMsg)
    await loadSnippets()
  } catch (error) {
    toast.error('操作失败', { description: (error as Error).message })
  }
}

async function emptyTrash(): Promise<void> {
  await action(async () => {
    const n = await window.api.frond.snippets.emptyTrash()
    toast.success(`已清空 ${Number(n)} 条回收站片段`)
  })
}

async function duplicateSelected(): Promise<void> {
  const s = selected.value
  if (!s) return
  await action(() => window.api.frond.snippets.duplicate(s.id), '已复制片段')
}

async function deleteSelected(): Promise<void> {
  const s = selected.value
  if (!s) return
  await action(() => window.api.frond.snippets.delete(s.id), '已移入回收站')
}

async function restoreSelected(): Promise<void> {
  const s = selected.value
  if (!s) return
  await action(() => window.api.frond.snippets.restore(s.id), '已恢复')
}

async function permanentDeleteSelected(): Promise<void> {
  const s = selected.value
  if (!s) return
  await action(() => window.api.frond.snippets.permanentDelete(s.id), '已彻底删除')
}

const tagModalOpen = ref(false)
const newTagName = ref('')

function createTag(): void {
  newTagName.value = ''
  tagModalOpen.value = true
}

async function confirmCreateTag(): Promise<void> {
  const name = newTagName.value.trim()
  if (!name) return
  try {
    await window.api.frond.tags.add(name)
    tagModalOpen.value = false
    await loadMeta()
  } catch (error) {
    toast.error('创建标签失败', { description: (error as Error).message })
  }
}
</script>

<template>
  <FrondPageLayout
    title="代码片段"
    subtitle="文本/富文本片段库 · 触发词 · 文件夹 · 收藏与回收站"
    icon="ic-toolbar-action"
  >
    <template #actions>
      <div class="flex items-center gap-2">
        <NButton size="small" :disabled="transferring" @click="importSnippets">导入 JSON</NButton>
        <NButton size="small" :disabled="transferring" @click="importEspanso">导入 Espanso</NButton>
        <NButton size="small" :disabled="transferring" @click="exportSnippets">导出 JSON</NButton>
        <NButton type="primary" size="small" @click="openCreate">
          <template #icon><AppIcon icon="ic_add" :size="14" /></template>
          新建片段
        </NButton>
      </div>
    </template>

    <div class="flex h-full min-h-0">
      <!-- 左侧筛选栏 -->
      <aside class="flex w-56 shrink-0 flex-col border-r border-line-subtle bg-surface-1">
        <div class="p-3">
          <NInput
            v-model:value="search"
            size="small"
            clearable
            placeholder="搜索名称/内容/触发词…"
          />
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <button
            v-for="item in [
              { key: 'all', label: '全部片段', count: null },
              { key: 'inbox', label: '未分类', count: null },
              { key: 'favorites', label: '收藏', count: null },
              { key: 'trash', label: '回收站', count: null }
            ]"
            :key="item.key"
            class="flex w-full items-center rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-hover"
            :class="
              mode === item.key
                ? 'bg-surface-hover font-medium text-fg-primary'
                : 'text-fg-secondary'
            "
            @click="pickMode(item.key as typeof mode)"
          >
            {{ item.label }}
          </button>

          <div class="mt-3 mb-1 px-2 text-2xs font-medium uppercase tracking-wide text-fg-muted">
            文件夹
          </div>
          <button
            v-for="{ folder, depth } in flatFolders"
            :key="folder.id"
            class="flex w-full items-center rounded-md py-1.5 pr-2 text-left text-[13px] transition-colors hover:bg-surface-hover"
            :class="
              mode === 'folder' && folderId === folder.id
                ? 'bg-surface-hover font-medium text-fg-primary'
                : 'text-fg-secondary'
            "
            :style="{ paddingLeft: `${8 + depth * 14}px` }"
            @click="pickMode('folder', folder.id)"
          >
            <AppIcon icon="ic_folder-close" :size="13" class="mr-1.5 shrink-0" />
            <span class="truncate">{{ folder.name }}</span>
          </button>
          <div v-if="flatFolders.length === 0" class="px-2 py-1 text-xs text-fg-muted">
            暂无文件夹
          </div>

          <div class="mt-3 mb-1 flex items-center justify-between px-2">
            <span class="text-2xs font-medium uppercase tracking-wide text-fg-muted">标签</span>
            <button class="text-2xs text-brand-600 hover:underline" @click="createTag">新建</button>
          </div>
          <div class="flex flex-wrap gap-1 px-2">
            <NTag
              v-for="tag in tags"
              :key="tag.id"
              size="small"
              checkable
              :checked="tagId === tag.id"
              @update:checked="(v: boolean) => (tagId = v ? tag.id : null)"
            >
              <span
                v-if="tag.color"
                class="mr-1 inline-block size-2 rounded-full"
                :style="{ background: tag.color }"
              />
              {{ tag.name }}
            </NTag>
            <span v-if="tags.length === 0" class="text-xs text-fg-muted">暂无标签</span>
          </div>
        </div>
      </aside>

      <!-- 列表 -->
      <div class="flex w-80 shrink-0 flex-col border-r border-line-subtle bg-surface-1/60">
        <div
          class="flex h-10 shrink-0 items-center justify-between border-b border-line-subtle px-3"
        >
          <span class="text-xs text-fg-secondary">{{ snippets.length }} 条</span>
          <NPopconfirm v-if="mode === 'trash'" @positive-click="emptyTrash">
            <template #trigger>
              <NButton size="tiny" quaternary type="error">清空回收站</NButton>
            </template>
            清空回收站后不可恢复，确定继续？
          </NPopconfirm>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-2">
          <div v-if="loading" class="p-4 text-center text-xs text-fg-muted">加载中…</div>
          <NEmpty
            v-else-if="snippets.length === 0"
            size="small"
            description="没有匹配的片段"
            class="mt-8"
          />
          <button
            v-for="s in snippets"
            :key="s.id"
            class="mb-1.5 w-full rounded-lg border px-3 py-2.5 text-left transition-colors"
            :class="
              s.id === selectedId
                ? 'border-brand-500/60 bg-brand-500/10'
                : 'border-transparent hover:bg-surface-hover'
            "
            @click="selectedId = s.id"
          >
            <div class="flex items-center gap-1.5">
              <span class="min-w-0 flex-1 truncate text-sm font-medium text-fg-primary">{{
                s.name
              }}</span>
              <span v-if="s.isFavorites" class="text-amber-500" title="已收藏">★</span>
            </div>
            <div v-if="s.trigger" class="mt-0.5 font-mono text-2xs text-brand-600">
              {{ s.trigger }}
            </div>
            <div class="mt-1 flex items-center gap-1.5 text-2xs text-fg-muted">
              <span>{{ s.contents.length }} 段</span>
              <span v-if="s.contents[0]">{{ s.contents[0].language }}</span>
              <span v-if="s.tagIds.length">· {{ s.tagIds.length }} 标签</span>
            </div>
          </button>
        </div>
      </div>

      <!-- 详情 -->
      <div class="min-w-0 flex-1 overflow-y-auto p-6">
        <NEmpty v-if="!selected" description="选择或新建一个片段" class="mt-24" />
        <template v-else>
          <div class="mb-4 flex flex-wrap items-start gap-3">
            <div class="min-w-0 flex-1">
              <h2 class="truncate text-lg font-semibold text-fg-primary">{{ selected.name }}</h2>
              <p v-if="selected.description" class="mt-1 text-sm text-fg-secondary">
                {{ selected.description }}
              </p>
              <div class="mt-2 flex flex-wrap items-center gap-1.5">
                <NTag v-if="selected.trigger" size="small" type="primary" :bordered="false">
                  触发词 {{ selected.trigger }}
                </NTag>
                <NTag v-for="tid in selected.tagIds" :key="tid" size="small">{{
                  tagName(tid)
                }}</NTag>
                <NTag v-if="selected.isFavorites" size="small" type="warning">收藏</NTag>
              </div>
            </div>
            <div class="flex shrink-0 flex-wrap gap-1.5">
              <template v-if="mode !== 'trash'">
                <NButton size="small" @click="openEdit(selected)">编辑</NButton>
                <NButton size="small" @click="duplicateSelected">创建副本</NButton>
                <NButton size="small" type="warning" secondary @click="deleteSelected">
                  移入回收站
                </NButton>
              </template>
              <template v-else>
                <NButton size="small" type="primary" @click="restoreSelected">恢复</NButton>
                <NButton size="small" type="error" secondary @click="permanentDeleteSelected">
                  彻底删除
                </NButton>
              </template>
            </div>
          </div>

          <div class="space-y-3">
            <div
              v-for="(c, i) in selected.contents"
              :key="c.id || i"
              class="rounded-lg border border-line-subtle bg-surface-1"
            >
              <div class="flex items-center gap-2 border-b border-line-subtle px-3 py-1.5">
                <span class="text-xs font-medium text-fg-primary">{{ c.label || '片段' }}</span>
                <span class="font-mono text-2xs text-fg-muted">{{ c.language }}</span>
                <NTag v-if="c.contentType === 'rich'" size="tiny" type="info">富文本</NTag>
                <div class="ml-auto">
                  <NButton size="tiny" @click="copyContent(c)">复制</NButton>
                </div>
              </div>
              <pre
                class="max-h-72 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[13px] leading-relaxed text-fg-primary"
                >{{ c.value }}</pre>
            </div>
          </div>
        </template>
      </div>
    </div>

    <!-- 新建/编辑弹窗 -->
    <NModal
      v-model:show="modalOpen"
      preset="card"
      :title="editingId ? '编辑片段' : '新建片段'"
      class="max-w-[720px]"
      :style="{ width: 'min(720px, 92vw)' }"
    >
      <div class="app-scroll max-h-[65vh] space-y-3 overflow-y-auto pr-1">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">名称</label>
            <NInput v-model:value="form.name" placeholder="例如 console.log" />
          </div>
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">触发词（可选）</label>
            <NInput v-model:value="form.trigger" placeholder="例如 ;log" />
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-secondary">描述（可选）</label>
          <NInput v-model:value="form.description" placeholder="这个片段做什么用" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">文件夹</label>
            <NSelect v-model:value="form.folderId" :options="folderOptions" />
          </div>
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">标签</label>
            <NSelect
              v-model:value="form.tagIds"
              multiple
              :options="tagOptions"
              placeholder="选择标签"
            />
          </div>
        </div>
        <NCheckbox v-model:checked="form.isFavorites">收藏此片段</NCheckbox>

        <div class="flex items-center justify-between pt-1">
          <span class="text-xs font-semibold text-fg-primary">内容片段</span>
          <NButton size="tiny" @click="addBlock">添加内容块</NButton>
        </div>
        <div
          v-for="(block, index) in form.contents"
          :key="index"
          class="rounded-lg border border-line-subtle bg-surface-1 p-3"
        >
          <div class="mb-2 flex items-center gap-2">
            <NInput
              v-model:value="block.label"
              size="small"
              placeholder="标签，如 默认 / TS"
              class="w-40"
            />
            <NSelect
              v-model:value="block.language"
              size="small"
              :options="languageOptions"
              class="w-36"
            />
            <NSelect
              v-model:value="block.contentType"
              size="small"
              class="w-28"
              :options="[
                { label: '纯文本', value: 'text' },
                { label: '富文本', value: 'rich' }
              ]"
            />
            <NButton
              v-if="form.contents.length > 1"
              size="tiny"
              quaternary
              type="error"
              class="ml-auto"
              @click="removeBlock(index)"
            >
              删除
            </NButton>
          </div>
          <SnippetCodeEditor
            v-if="shouldUseCodeEditor(block.contentType)"
            v-model="block.value"
            :language="block.language"
            placeholder="片段内容"
          />
          <NInput
            v-else
            v-model:value="block.value"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 12 }"
            placeholder="富文本 HTML 源"
          />
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <NButton @click="modalOpen = false">取消</NButton>
          <NButton type="primary" :loading="saving" @click="saveSnippet">保存</NButton>
        </div>
      </template>
    </NModal>

    <NModal
      v-model:show="tagModalOpen"
      preset="card"
      title="新建标签"
      :bordered="false"
      :style="{ width: '360px' }"
    >
      <NInput
        v-model:value="newTagName"
        placeholder="标签名称"
        autofocus
        @keyup.enter="confirmCreateTag"
      />
      <template #footer>
        <div class="flex justify-end gap-2">
          <NButton @click="tagModalOpen = false">取消</NButton>
          <NButton type="primary" :disabled="!newTagName.trim()" @click="confirmCreateTag"
            >创建</NButton
          >
        </div>
      </template>
    </NModal>
  </FrondPageLayout>
</template>
