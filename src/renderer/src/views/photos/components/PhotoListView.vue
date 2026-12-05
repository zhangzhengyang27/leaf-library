<script setup lang="ts">
/**
 * PhotoListView · 列表布局（D-008 新增，补 Eagle 差距 #11）
 *
 * 与 PhotoGrid 同一套交互契约：选择（含 ⌘/Shift 连选）、预览、右键菜单、
 * 拖拽、键盘高亮；行 = 缩略图 + 名称 + 类型 + 尺寸/大小 + 日期 + 评分。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import EmptyState from '@components/ui/EmptyState.vue'
import LoadingSkeleton from '@components/ui/LoadingSkeleton.vue'
import ErrorState from '@components/ui/ErrorState.vue'
import { KIND_LABELS } from '@shared/assetTypes'
import type { Photo, PhotoFolder, PhotoSection } from '../../../types/photo'
import { loadDoubleClickAction } from '../constants/appPreferences'
import AssetThumb from './AssetThumb.vue'
import FolderCard from './FolderCard.vue'
import { useMarquee } from '../composables/useMarquee'
import { usePhotoClipboard } from '../composables/usePhotoClipboard'
import { usePhotoImport } from '../composables/usePhotoImport'
import { findVirtualWindow } from '../composables/virtualGrid'

const props = withDefaults(
  defineProps<{
    sections: PhotoSection[]
    /** 代码审查 P0-10：选中集 Set 化，行判定 O(1) */
    selectedSet: Set<string>
    isSelectionMode: boolean
    loading: boolean
    /** G-09：主视图加载失败原因；非空时渲染统一失败态 */
    error?: string
    mode?: 'normal' | 'trash'
    /** A-04：搜索零结果时给“换关键词”而不是“导入素材” */
    emptySearch?: boolean
    /** 键盘导航高亮项 */
    navActiveId?: string | null
    /** 分页化阶段 1：数据源还有下一页（触底后 emit load-more） */
    hasMore?: boolean
    /** D-012：父层（右键「重命名」/ F2 / ⌘R）驱动的行内就地重命名 */
    renamingId?: string | null
    /** 特性：子文件夹卡片（父文件夹视图、includeSubfolders 关闭时由 index.vue 传入） */
    folders?: PhotoFolder[]
    /** 子文件夹卡片选中态（index.vue 统一持有，支持多选/连选） */
    selectedFolderIds?: string[]
  }>(),
  {
    mode: 'normal',
    emptySearch: false,
    error: '',
    navActiveId: null,
    renamingId: null,
    folders: () => [],
    selectedFolderIds: () => []
  }
)

// F1：剪切态（Eagle：已剪切素材半透明）
const clipboard = usePhotoClipboard()
const photoImport = usePhotoImport()

/** A-04：空列表主 CTA 走统一导入漏斗（与工具栏/拖拽同一策略） */
async function importFromEmptyState(): Promise<void> {
  const paths = await window.api.photos.selectFiles()
  if (paths.length > 0) await photoImport.importPaths(paths)
}

/**
 * 子文件夹卡片选中态由上层统一持有：卡片与素材同权——点击卡片清空素材选中、
 * 并把卡片 id 交给 index.vue 驱动文件夹检查器；切布局不再丢选中。
 */

const emit = defineEmits<{
  /** G-09：失败态重试 */
  retry: []
  /** 分页化阶段 1：已渲染完所有已加载项且数据源还有下一页 */
  'load-more': []
  'select-photo': [photoId: string, selected: boolean]
  /** 子文件夹卡片单击（与素材点击同权：上层清素材选中并打开文件夹检查器） */
  'select-folder': [
    folderId: string,
    modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }
  ]
  'preview-photo': [photo: Photo]
  /** 设置页「操控·双击文件=在默认应用打开」 */
  'open-photo': [photo: Photo]
  'restore-photo': [photoId: string]
  'context-menu': [payload: { photo: Photo; x: number; y: number }]
  'drag-photos': [payload: { photo: Photo; e: DragEvent }]
  'click-select': [
    photoId: string,
    modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }
  ]
  /** D-012 框选橡皮筋：拖拽中/结束的最终选中集 */
  'marquee-select': [ids: string[]]
  /** D-012 就地重命名（与 PhotoGrid 同一契约，父层 onRenameCommit 复用） */
  'rename-commit': [photo: Photo, newName: string]
  'rename-cancel': []
  /** D-08：零结果时一键清空关键词与全部维度筛选 */
  'clear-search': []
}>()

/** B-12：卡片点击透传修饰键，选中集合由 index.vue 统一维护 */
function onFolderSelect(
  folderId: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }
): void {
  emit('select-folder', folderId, modifiers)
}

const isSelected = (photoId: string): boolean => props.selectedSet.has(photoId)

// —— D-012 框选橡皮筋（与 PhotoGrid 同一 composable）——
const listEl = ref<HTMLElement | null>(null)
const marquee = useMarquee({
  getContainer: () => listEl.value,
  itemSelector: '.list-row',
  enabled: () => props.mode !== 'trash',
  getBaseSelection: () => [...props.selectedSet],
  onSelect: (ids) => emit('marquee-select', ids)
})

// —— D-012 行内就地重命名（P1-11 收尾：此前列表布局没有该能力，
//    入口在列表/自由网格下写了 renamingId 却无人消费 → 静默无反应）——

const renamingPhotoId = ref<string | null>(null)
const renameValue = ref('')
let renameSettled = false

function startRename(p: Photo): void {
  renamingPhotoId.value = p.id
  renameValue.value = p.fileName
  renameSettled = false
  void nextTick(() => {
    const input = listEl.value?.querySelector<HTMLInputElement>('input[data-rename-input]')
    if (input) {
      input.focus()
      const dot = p.fileName.lastIndexOf('.')
      input.setSelectionRange(0, dot > 0 ? dot : p.fileName.length)
    }
  })
}

function commitRename(p: Photo): void {
  if (renameSettled) return
  renameSettled = true
  if (renameValue.value.trim() && renameValue.value !== p.fileName)
    emit('rename-commit', p, renameValue.value)
  else emit('rename-cancel')
  renamingPhotoId.value = null
}

function cancelRename(): void {
  emit('rename-cancel')
  renamingPhotoId.value = null
}

watch(
  () => props.renamingId,
  (id) => {
    if (!id) {
      renamingPhotoId.value = null
      return
    }
    if (renamingPhotoId.value === id) return
    const target = props.sections.flatMap((s) => s.photos).find((p) => p.id === id)
    if (target) startRename(target)
  },
  // immediate：布局来回切换时组件会重新挂载，而父层的 renamingId 仍在——
  // 没有它则回到列表后输入框不再出现（与 PhotoGrid 同修）
  { immediate: true }
)

function handleClick(photo: Photo, e: MouseEvent): void {
  if (props.mode === 'trash') return
  if (e.metaKey || e.ctrlKey || e.shiftKey) {
    emit('click-select', photo.id, {
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey
    })
    return
  }
  // D-012 二轮 R1（Eagle 交互模型）：单击=选中替换，双击=预览
  emit('marquee-select', [photo.id])
}

/** R1：双击打开预览（Eagle 行为）；设置页「操控·双击文件」可切换为系统默认应用打开 */
function handleDblClick(photo: Photo, e: MouseEvent): void {
  if (props.mode === 'trash') return
  if (e.metaKey || e.ctrlKey || e.shiftKey || props.isSelectionMode) return
  if (loadDoubleClickAction() === 'system') emit('open-photo', photo)
  else emit('preview-photo', photo)
}

function onDragStart(photo: Photo, e: DragEvent): void {
  emit('drag-photos', { photo, e })
}

const kindIcon: Record<string, string> = {
  image: 'ic_photo',
  video: 'ic_film',
  audio: 'ic_music',
  font: 'ic_font-sans',
  bookmark: 'ic_book',
  file: 'context-menu/ic-filter-item-ext'
}

function formatSize(bytes: number): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatDims(photo: Photo): string {
  if (photo.kind === 'video' && photo.durationMs) {
    const sec = Math.round(photo.durationMs / 1000)
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
  }
  if (photo.width && photo.height) return `${photo.width}×${photo.height}`
  return '—'
}

function formatDate(photo: Photo): string {
  const d = new Date(photo.importedAt)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`
}

/** 非日期分组标题（相似视图等）原样展示 */
const isDateSection = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s)

const sectionTitle = (s: string): string => {
  if (!isDateSection(s)) return s
  const today = new Date().toISOString().split('T')[0]
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().split('T')[0]
  if (s === today) return '今天'
  if (s === yesterday) return '昨天'
  return s
}

const flatCount = computed(() => props.sections.reduce((n, s) => n + s.photos.length, 0))

// —— ③ 窗口化渲染：大库下只挂载前 N 行，触底经 IntersectionObserver 增量加载，避免万级 DOM 常驻 ——
const RENDER_STEP = 300
const visibleCount = ref(RENDER_STEP)
const sentinel = ref<HTMLElement | null>(null)
let io: IntersectionObserver | null = null

const cappedSections = computed<PhotoSection[]>(() => {
  let budget = visibleCount.value
  const out: PhotoSection[] = []
  for (const s of props.sections) {
    if (budget <= 0) break
    const take = Math.min(s.photos.length, budget)
    out.push({ dateSection: s.dateSection, photos: s.photos.slice(0, take) })
    budget -= take
  }
  return out
})

// ── H-01：列表真虚拟滚动 ──
// 行高固定 44，分组头 26；按「分组头 + 行」展平后用总高度占位，只挂载视口附近块。
const LIST_ROW_H = 44
const LIST_HEADER_H = 26
const LIST_SECTION_GAP = 24
const LIST_OVERSCAN = 600

interface VirtualListBase {
  key: string
  height: number
  sectionIndex: number
  dateSection: string
  count: number
  sectionStart: boolean
}
interface VirtualListHeaderBlock extends VirtualListBase {
  type: 'header'
}
interface VirtualListRowBlock extends VirtualListBase {
  type: 'row'
  photo: Photo
  firstRow: boolean
  lastRow: boolean
}
type VirtualListBlock = VirtualListHeaderBlock | VirtualListRowBlock

const listVirtualSwitchOn = (): boolean => {
  try {
    return localStorage.getItem('leaf:use-virtual-list') !== '0'
  } catch {
    return true
  }
}
const listVirtualEnabled = computed(() => listVirtualSwitchOn())
const listVirtualActive = computed(() => listVirtualEnabled.value && flatCount.value > 0)

const listBlocks = computed<VirtualListBlock[]>(() => {
  const blocks: VirtualListBlock[] = []
  props.sections.forEach((section, sectionIndex) => {
    blocks.push({
      key: `h:${section.dateSection}:${sectionIndex}`,
      type: 'header',
      height: LIST_HEADER_H + (sectionIndex > 0 ? LIST_SECTION_GAP : 0),
      sectionIndex,
      dateSection: section.dateSection,
      count: section.photos.length,
      sectionStart: sectionIndex > 0
    })
    section.photos.forEach((photo, rowIndex) => {
      blocks.push({
        key: `r:${section.dateSection}:${sectionIndex}:${photo.id}`,
        type: 'row',
        height: LIST_ROW_H,
        sectionIndex,
        dateSection: section.dateSection,
        count: section.photos.length,
        photo,
        firstRow: rowIndex === 0,
        lastRow: rowIndex === section.photos.length - 1,
        sectionStart: false
      })
    })
  })
  return blocks
})

const listOffsets = computed<number[]>(() => {
  const out = new Array<number>(listBlocks.value.length + 1)
  out[0] = 0
  for (let i = 0; i < listBlocks.value.length; i++) {
    out[i + 1] = out[i] + listBlocks.value[i].height
  }
  return out
})
const listTotalSize = computed(() => listOffsets.value[listOffsets.value.length - 1] ?? 0)

const listVirtualHost = ref<HTMLElement | null>(null)
const listScrollTop = ref(0)
const listViewportH = ref(0)
const listHostTop = ref(0)
const listVirtualWindow = computed(() =>
  findVirtualWindow(
    listOffsets.value,
    listScrollTop.value - listHostTop.value,
    listViewportH.value,
    LIST_OVERSCAN
  )
)
const visibleListBlocks = computed(() => {
  const { start, end } = listVirtualWindow.value
  const offsets = listOffsets.value
  return listBlocks.value.slice(start, end).map((block, i) => ({
    ...block,
    index: start + i,
    start: offsets[start + i] ?? 0
  }))
})

function updateListViewport(): void {
  const el = listEl.value
  if (!el) return
  listScrollTop.value = el.scrollTop
  listViewportH.value = el.clientHeight
  const host = listVirtualHost.value
  if (host) {
    const hostRect = host.getBoundingClientRect()
    const listRect = el.getBoundingClientRect()
    listHostTop.value = hostRect.top - listRect.top + el.scrollTop
  } else {
    listHostTop.value = 0
  }
}

let listScrollBound: HTMLElement | null = null
let lastListLoadMoreAt = 0
function requestListLoadMore(): void {
  if (!props.hasMore) return
  const now = Date.now()
  if (now - lastListLoadMoreAt < 400) return
  lastListLoadMoreAt = now
  emit('load-more')
}

function bindListScroll(): void {
  const el = listEl.value
  if (!el || listScrollBound === el) return
  listScrollBound?.removeEventListener('scroll', updateListViewport)
  listScrollBound = el
  el.addEventListener('scroll', updateListViewport, { passive: true })
  updateListViewport()
}

watch(listVirtualHost, (el) => {
  if (!el) return
  void nextTick(() => {
    bindListScroll()
    updateListViewport()
  })
})
watch(
  () => props.sections,
  () => {
    void nextTick(updateListViewport)
  },
  { flush: 'post' }
)

function scrollToPhoto(id: string): void {
  const index = listBlocks.value.findIndex((block) => block.type === 'row' && block.photo.id === id)
  const el = listEl.value
  if (index < 0 || !el) {
    el?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
    return
  }
  if (!listVirtualActive.value) {
    el.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
    return
  }
  updateListViewport()
  el.scrollTo({
    top: Math.max(0, listHostTop.value + (listOffsets.value[index] ?? 0) - LIST_ROW_H / 2),
    behavior: 'auto'
  })
  updateListViewport()
  void nextTick(() => {
    el.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
  })
}

onMounted(() => bindListScroll())

function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return null
}

watch(flatCount, (n, o) => {
  // 仅收缩时重置渲染窗口：分页追加（阶段 2）会让 count 增长，
  // 若无脑重置会把用户已滚到的位置弹回顶部
  if (n < o) visibleCount.value = RENDER_STEP
})

watch(
  () => sentinel.value,
  (el) => {
    io?.disconnect()
    io = null
    if (!el) return
    io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        if (listVirtualActive.value) {
          requestListLoadMore()
          return
        }
        if (visibleCount.value < flatCount.value) {
          visibleCount.value += RENDER_STEP
        } else if (props.hasMore) {
          // 已渲染完已加载项但数据源还有下一页：请求父级追加
          emit('load-more')
        }
      },
      { root: scrollParentOf(el), rootMargin: '800px' }
    )
    io.observe(el)
  },
  { immediate: true }
)

onUnmounted(() => {
  io?.disconnect()
  listScrollBound?.removeEventListener('scroll', updateListViewport)
  listScrollBound = null
})

defineExpose({ scrollToPhoto })
</script>

<template>
  <div
    ref="listEl"
    class="photo-list relative p-4"
    :class="marquee.marqueeActive.value ? 'select-none' : ''"
    @pointerdown="marquee.onPointerDown"
  >
    <!-- 框选橡皮筋（D-012） -->
    <div
      v-if="marquee.marqueeActive.value"
      class="pointer-events-none fixed z-20 rounded-sm border border-brand-400 bg-brand-500/10"
      :style="{
        left: `${marquee.marqueeRect.value.x}px`,
        top: `${marquee.marqueeRect.value.y}px`,
        width: `${marquee.marqueeRect.value.w}px`,
        height: `${marquee.marqueeRect.value.h}px`
      }"
      aria-hidden="true"
    />
    <!-- 加载状态 -->
    <LoadingSkeleton v-if="loading" variant="list" :count="10" />

    <!-- G-09：失败态 -->
    <ErrorState
      v-else-if="error"
      title="素材加载失败"
      :description="error"
      @retry="emit('retry')"
    />

    <!-- 空状态（A-04 统一空态：主 CTA 导入 + 次要粘贴；有子文件夹卡片时不算空） -->
    <EmptyState
      v-else-if="flatCount === 0 && folders.length === 0"
      :emoji="emptySearch ? '🔍' : '📷'"
      :title="emptySearch ? '没有找到素材' : mode === 'trash' ? '回收站是空的' : '还没有素材'"
      :description="
        emptySearch
          ? '检查拼写、缩短关键词、确认搜索范围；或减少标签/时间/类型筛选。'
          : mode === 'trash'
            ? ''
            : '导入本地文件，或从浏览器/剪贴板收集'
      "
      :primary-label="emptySearch ? '清除搜索与筛选' : mode === 'trash' ? '' : '导入素材'"
      :secondary-label="emptySearch || mode === 'trash' ? '' : '从剪贴板粘贴'"
      @primary="emptySearch ? emit('clear-search') : importFromEmptyState()"
      @secondary="photoImport.pasteFromClipboard"
    />

    <div v-else class="space-y-6">
      <!-- 特性：子文件夹卡片行（Eagle 标志性交互，「显示子文件夹内容」关闭时显示；
           FreeformCanvas 与地图视图不渲染卡片——index.vue 对该两布局不传 folders） -->
      <div v-if="folders.length > 0" data-test="folder-cards">
        <div class="overflow-hidden rounded-md border border-line-subtle">
          <FolderCard
            v-for="f in folders"
            :key="`folder-${f.id}`"
            :folder="f"
            variant="row"
            :selected="selectedFolderIds.includes(f.id)"
            @select="onFolderSelect"
          />
        </div>
      </div>
      <!-- H-01：列表真虚拟滚动。行高固定 44，分组头 26，按块总高度占位。 -->
      <template v-if="listVirtualActive">
        <div ref="listVirtualHost" class="relative" :style="{ height: `${listTotalSize}px` }">
          <div
            v-for="block in visibleListBlocks"
            :key="block.key"
            class="absolute inset-x-0"
            :style="{ transform: `translateY(${block.start}px)` }"
          >
            <div
              v-if="block.type === 'header'"
              class="flex items-baseline gap-2 px-1"
              :style="{
                height: `${block.height}px`,
                paddingTop: block.sectionStart ? `${LIST_SECTION_GAP}px` : undefined
              }"
            >
              <h2 class="text-sm font-semibold text-fg-primary">
                {{ sectionTitle(block.dateSection) }}
              </h2>
              <span class="text-xs text-fg-muted">{{ block.count }} 项</span>
            </div>

            <div
              v-else
              class="list-row group flex h-11 items-center gap-3 border-x border-b border-line-subtle px-3 transition-colors duration-instant"
              :class="[
                block.firstRow ? 'rounded-t-md border-t' : '',
                block.lastRow ? 'rounded-b-md' : '',
                isSelected(block.photo.id) ? 'bg-brand-500/10' : 'hover:bg-surface-hover',
                navActiveId === block.photo.id ? 'ring-1 ring-inset ring-brand-500' : '',
                clipboard.cutPhotoIds.value.includes(block.photo.id) ? 'opacity-40' : ''
              ]"
              :data-photo-id="block.photo.id"
              draggable="true"
              @click="handleClick(block.photo, $event)"
              @dblclick="handleDblClick(block.photo, $event)"
              @contextmenu.prevent="
                emit('context-menu', {
                  photo: block.photo,
                  x: $event.clientX,
                  y: $event.clientY
                })
              "
              @dragstart="onDragStart(block.photo, $event)"
            >
              <span
                class="flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors"
                :class="
                  isSelected(block.photo.id)
                    ? 'border-brand-500 bg-brand-500 text-white'
                    : 'border-line-strong text-transparent group-hover:border-brand-400'
                "
                @click.stop="emit('select-photo', block.photo.id, !isSelected(block.photo.id))"
              >
                <AppIcon v-if="isSelected(block.photo.id)" icon="ic-check" :size="10" />
              </span>

              <div class="size-8 shrink-0 overflow-hidden rounded-sm bg-surface-hover">
                <AssetThumb :photo="block.photo" :cover="true" />
              </div>

              <input
                v-if="renamingPhotoId === block.photo.id"
                data-rename-input
                class="min-w-0 flex-1 truncate rounded-xs border border-brand-500 bg-surface-1 px-1 text-xs text-fg-primary outline-none"
                :value="renameValue"
                draggable="false"
                @click.stop
                @dblclick.stop
                @input="renameValue = ($event.target as HTMLInputElement).value"
                @keydown.enter.prevent="commitRename(block.photo)"
                @keydown.esc.prevent="cancelRename()"
                @blur="commitRename(block.photo)"
              />
              <span v-else class="min-w-0 flex-1 truncate text-xs text-fg-primary">
                {{ block.photo.fileName }}
              </span>

              <span
                class="hidden w-20 shrink-0 items-center gap-1 text-[11px] text-fg-muted md:flex"
                :title="KIND_LABELS[block.photo.kind]"
              >
                <AppIcon
                  :icon="kindIcon[block.photo.kind] ?? 'context-menu/ic-filter-item-ext'"
                  :size="13"
                />
                {{ KIND_LABELS[block.photo.kind] }}
              </span>

              <span class="hidden w-24 shrink-0 text-[11px] tabular-nums text-fg-muted sm:block">
                {{ formatDims(block.photo) }}
              </span>
              <span class="hidden w-20 shrink-0 text-[11px] tabular-nums text-fg-muted sm:block">
                {{ formatSize(block.photo.fileSize) }}
              </span>
              <span class="hidden w-24 shrink-0 text-[11px] tabular-nums text-fg-muted md:block">
                {{ formatDate(block.photo) }}
              </span>
              <span
                v-if="block.photo.rating > 0"
                class="w-10 shrink-0 text-right text-[11px] text-amber-500"
              >
                ★{{ block.photo.rating }}
              </span>
              <span v-else class="w-10 shrink-0" />

              <button
                v-if="mode === 'trash'"
                type="button"
                class="shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] text-fg-secondary opacity-0 transition-opacity hover:bg-surface-hover hover:text-fg-primary group-hover:opacity-100"
                @click.stop="emit('restore-photo', block.photo.id)"
              >
                恢复
              </button>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div v-for="section in cappedSections" :key="section.dateSection">
          <div class="mb-1.5 flex items-baseline gap-2 px-1">
            <h2 class="text-sm font-semibold text-fg-primary">
              {{ sectionTitle(section.dateSection) }}
            </h2>
            <span class="text-xs text-fg-muted">{{ section.photos.length }} 项</span>
          </div>

          <div class="overflow-hidden rounded-md border border-line-subtle">
            <div
              v-for="photo in section.photos"
              :key="photo.id"
              class="list-row group flex h-11 items-center gap-3 border-b border-line-subtle px-3 transition-colors duration-instant last:border-b-0"
              :class="[
                isSelected(photo.id) ? 'bg-brand-500/10' : 'hover:bg-surface-hover',
                navActiveId === photo.id ? 'ring-1 ring-inset ring-brand-500' : '',
                clipboard.cutPhotoIds.value.includes(photo.id) ? 'opacity-40' : ''
              ]"
              :data-photo-id="photo.id"
              draggable="true"
              @click="handleClick(photo, $event)"
              @dblclick="handleDblClick(photo, $event)"
              @contextmenu.prevent="
                emit('context-menu', { photo, x: $event.clientX, y: $event.clientY })
              "
              @dragstart="onDragStart(photo, $event)"
            >
              <span
                class="flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors"
                :class="
                  isSelected(photo.id)
                    ? 'border-brand-500 bg-brand-500 text-white'
                    : 'border-line-strong text-transparent group-hover:border-brand-400'
                "
                @click.stop="emit('select-photo', photo.id, !isSelected(photo.id))"
              >
                <AppIcon v-if="isSelected(photo.id)" icon="ic-check" :size="10" />
              </span>

              <div class="size-8 shrink-0 overflow-hidden rounded-sm bg-surface-hover">
                <AssetThumb :photo="photo" :cover="true" />
              </div>

              <input
                v-if="renamingPhotoId === photo.id"
                data-rename-input
                class="min-w-0 flex-1 truncate rounded-xs border border-brand-500 bg-surface-1 px-1 text-xs text-fg-primary outline-none"
                :value="renameValue"
                draggable="false"
                @click.stop
                @dblclick.stop
                @input="renameValue = ($event.target as HTMLInputElement).value"
                @keydown.enter.prevent="commitRename(photo)"
                @keydown.esc.prevent="cancelRename()"
                @blur="commitRename(photo)"
              />
              <span v-else class="min-w-0 flex-1 truncate text-xs text-fg-primary">
                {{ photo.fileName }}
              </span>

              <span
                class="hidden w-20 shrink-0 items-center gap-1 text-[11px] text-fg-muted md:flex"
                :title="KIND_LABELS[photo.kind]"
              >
                <AppIcon
                  :icon="kindIcon[photo.kind] ?? 'context-menu/ic-filter-item-ext'"
                  :size="13"
                />
                {{ KIND_LABELS[photo.kind] }}
              </span>

              <span class="hidden w-24 shrink-0 text-[11px] tabular-nums text-fg-muted sm:block">
                {{ formatDims(photo) }}
              </span>
              <span class="hidden w-20 shrink-0 text-[11px] tabular-nums text-fg-muted sm:block">
                {{ formatSize(photo.fileSize) }}
              </span>
              <span class="hidden w-24 shrink-0 text-[11px] tabular-nums text-fg-muted md:block">
                {{ formatDate(photo) }}
              </span>
              <span
                v-if="photo.rating > 0"
                class="w-10 shrink-0 text-right text-[11px] text-amber-500"
              >
                ★{{ photo.rating }}
              </span>
              <span v-else class="w-10 shrink-0" />

              <button
                v-if="mode === 'trash'"
                type="button"
                class="shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] text-fg-secondary opacity-0 transition-opacity hover:bg-surface-hover hover:text-fg-primary group-hover:opacity-100"
                @click.stop="emit('restore-photo', photo.id)"
              >
                恢复
              </button>
            </div>
          </div>
        </div>
      </template>
    </div>
    <!-- ③ 窗口化渲染：触底增量加载更多 -->
    <div
      v-if="listVirtualActive ? hasMore : visibleCount < flatCount || hasMore"
      ref="sentinel"
      class="h-px w-full"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
.photo-list {
  flex: 1;
  overflow-y: auto;
}

.list-row {
  content-visibility: auto;
  contain-intrinsic-size: auto 44px;
}
</style>
