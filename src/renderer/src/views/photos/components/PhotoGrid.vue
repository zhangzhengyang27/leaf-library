<template>
  <div
    ref="gridEl"
    class="photo-grid relative p-2.5"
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
    <!-- 加载状态：G-09 统一骨架，避免空白/文本跳变 -->
    <LoadingSkeleton v-if="loading" variant="grid" :count="12" />

    <!-- G-09：失败态 -->
    <ErrorState
      v-else-if="error"
      title="素材加载失败"
      :description="error"
      @retry="emit('retry')"
    />

    <!-- 空状态（二十四轮对齐 Eagle：插画 + 拖放引导 + 双按钮；回收站保留原样；
         文件夹视图有子文件夹卡片时不算空——卡片本身就是内容） -->
    <div
      v-else-if="sections.every((s) => s.photos.length === 0) && folders.length === 0"
      class="flex flex-col items-center justify-center py-20 text-fg-muted"
    >
      <template v-if="emptySearch">
        <div class="mb-4 text-6xl">🔍</div>
        <div class="mb-2 text-xl text-fg-primary">没有找到素材</div>
        <div class="max-w-md text-center text-sm leading-6">
          检查拼写或缩短关键词；确认搜索范围勾选了对应字段；减少标签/时间/类型筛选；
          需要按画面找时，试试 AI 语义搜索。
        </div>
        <div class="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
          <button
            type="button"
            class="rounded-md border border-line-default px-3 py-1.5 text-fg-secondary hover:bg-surface-hover"
            @click="emit('clear-search')"
          >
            清除搜索与筛选
          </button>
        </div>
      </template>
      <template v-else-if="mode === 'trash'">
        <div class="mb-4 text-6xl">📷</div>
        <div class="text-xl">回收站是空的</div>
      </template>
      <template v-else>
        <!-- Eagle 空文件夹插画（文件夹 + 浮动文件卡片 + 加号） -->
        <svg
          class="mb-6 size-44 text-fg-tertiary"
          viewBox="0 0 200 150"
          fill="none"
          aria-hidden="true"
        >
          <!-- 浮动卡片 -->
          <g opacity="0.55">
            <rect
              x="18"
              y="26"
              width="26"
              height="26"
              rx="6"
              class="stroke-current"
              stroke-width="3"
            />
            <rect
              x="152"
              y="20"
              width="30"
              height="30"
              rx="7"
              class="stroke-current"
              stroke-width="3"
            />
            <circle cx="158" cy="106" r="14" class="stroke-current" stroke-width="3" />
            <rect
              x="24"
              y="92"
              width="26"
              height="32"
              rx="5"
              class="stroke-current"
              stroke-width="3"
            />
            <path
              d="M30 100h14M30 106h14M30 112h9"
              class="stroke-current"
              stroke-width="2.5"
              stroke-linecap="round"
            />
          </g>
          <!-- 文件夹本体 -->
          <path
            d="M55 66c0-4.4 3.6-8 8-8h24l9 9h41c4.4 0 8 3.6 8 8v47c0 4.4-3.6 8-8 8H63c-4.4 0-8-3.6-8-8V66Z"
            class="fill-current opacity-25"
          />
          <path
            d="M55 74h90v39c0 4.4-3.6 8-8 8H63c-4.4 0-8-3.6-8-8V74Z"
            class="fill-current opacity-45"
          />
          <!-- 加号 -->
          <g class="stroke-current" stroke-width="6" stroke-linecap="round">
            <path d="M100 84v22M89 95h22" />
          </g>
        </svg>
        <div class="mb-2 text-lg font-medium text-fg-primary">拖放文件到这里</div>
        <div class="mb-6 text-xs text-fg-muted">你可以一次拖拽多个文件到这里添加</div>
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="rounded-md border border-line-default bg-surface-2 px-4 py-1.5 text-xs text-fg-primary transition-colors hover:bg-surface-hover"
            @click="$emit('import-folder')"
          >
            导入本地文件夹
          </button>
          <button
            type="button"
            class="rounded-md border border-line-default bg-surface-2 px-4 py-1.5 text-xs text-fg-primary transition-colors hover:bg-surface-hover"
            @click="$emit('install-extension')"
          >
            安装浏览器扩展
          </button>
        </div>
      </template>
    </div>

    <!-- 内容网格（无日期分组头；section 仅作窗口化容器） -->
    <div v-else class="space-y-8">
      <!-- 特性：子文件夹卡片段（Eagle 标志性交互，「显示子文件夹内容」关闭时显示）。
           卡片等宽走网格语义（复用方格布局列宽档），不参与瀑布流分列/自适应成行；
           FreeformCanvas 与地图视图不渲染卡片（index.vue 对该两布局不传 folders）。 -->
      <div v-if="folders.length > 0" data-test="folder-cards">
        <div :class="gridColsClass">
          <FolderCard
            v-for="f in folders"
            :key="`folder-${f.id}`"
            :folder="f"
            :selected="selectedFolderIds.includes(f.id)"
            @select="onFolderSelect"
          />
        </div>
      </div>
      <!-- H-01（瀑布流）：按列累计高度，列内只挂载可视段 -->
      <div
        v-if="virtualWaterfallActive"
        ref="waterfallHost"
        class="relative"
        :style="{ height: `${virtualWaterfallTotalSize}px` }"
      >
        <div
          v-for="section in virtualWaterfallSections"
          :key="section.key"
          class="absolute inset-x-0"
          :style="{ top: `${section.top}px`, height: `${section.height}px` }"
        >
          <div class="flex items-start gap-1.5">
            <div
              v-for="column in section.columns"
              :key="column.key"
              class="relative flex-1"
              :style="{ height: `${column.total}px` }"
            >
              <div
                v-for="item in column.items"
                :key="item.photo.id"
                class="absolute inset-x-0"
                :style="{ top: `${item.top}px` }"
              >
                <PhotoGridTile
                  :photo="item.photo"
                  :selected="isSelected(item.photo.id)"
                  :nav-active="navActiveId === item.photo.id"
                  :cut="cutIdsSet.has(item.photo.id)"
                  :mode="mode"
                  :display="display"
                  :thumb-bg-class="thumbBgClass"
                  :thumb-height="item.thumbHeight"
                  :name="visibleName(item.photo)"
                  :summary="summaryText(item.photo)"
                  :tooltip="cardTooltip(item.photo)"
                  :renaming="renamingPhotoId === item.photo.id"
                  :rename-value="renameValue"
                  @click="handleClick($event.photo, $event.e)"
                  @dblclick="handleDblClick($event.photo, $event.e)"
                  @contextmenu="emit('context-menu', $event)"
                  @dragstart="onDragStart($event.photo, $event.e)"
                  @restore="emit('restore-photo', $event)"
                  @preview="emit('preview-photo', $event)"
                  @update:rename-value="renameValue = $event"
                  @rename-commit="commitRename(item.photo)"
                  @rename-cancel="emit('rename-cancel')"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- H-01（自适应）：justified 行按行虚拟化；行高由布局算法给出，实测只修正名称换行 -->
      <div
        v-else-if="virtualAutoActive"
        ref="virtualAutoHost"
        class="relative"
        :style="{ height: `${virtualAutoTotalSize}px` }"
      >
        <div
          v-for="row in virtualAutoRows"
          :key="row.key"
          :ref="(el) => setAutoRowEl(row.key, el as HTMLElement | null)"
          class="absolute inset-x-0"
          :style="{ transform: `translateY(${row.start}px)` }"
        >
          <div
            class="flex items-start justify-start gap-1.5"
            :style="{
              paddingTop: row.sectionStart ? '32px' : undefined,
              paddingBottom: '6px'
            }"
          >
            <div
              v-for="photo in row.photos"
              :key="photo.id"
              :style="{ width: `${Math.round(row.height * aspectOf(photo))}px`, flex: '0 0 auto' }"
            >
              <PhotoGridTile
                :photo="photo"
                :selected="isSelected(photo.id)"
                :nav-active="navActiveId === photo.id"
                :cut="cutIdsSet.has(photo.id)"
                :mode="mode"
                :display="display"
                :thumb-bg-class="thumbBgClass"
                :thumb-height="row.height"
                :name="visibleName(photo)"
                :summary="summaryText(photo)"
                :tooltip="cardTooltip(photo)"
                :renaming="renamingPhotoId === photo.id"
                :rename-value="renameValue"
                @click="handleClick($event.photo, $event.e)"
                @dblclick="handleDblClick($event.photo, $event.e)"
                @contextmenu="emit('context-menu', $event)"
                @dragstart="onDragStart($event.photo, $event.e)"
                @restore="emit('restore-photo', $event)"
                @preview="emit('preview-photo', $event)"
                @update:rename-value="renameValue = $event"
                @rename-commit="commitRename(photo)"
                @rename-cancel="emit('rename-cancel')"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- H-01：网格真虚拟滚动。只挂载视口附近的行；总高度由行高实测值累计，
           其余行用「列宽 + 卡片元信息」估算占位，滚动时再回填实测值。 -->
      <div
        v-else-if="virtualGridActive"
        ref="virtualHost"
        class="relative"
        :style="{ height: `${virtualTotalSize}px` }"
      >
        <div
          v-for="row in virtualRows"
          :key="row.key"
          :ref="(el) => setRowEl(row.key, el as HTMLElement | null)"
          class="absolute inset-x-0"
          :style="{ transform: `translateY(${row.start}px)` }"
        >
          <div
            :class="gridColsClass"
            :style="{
              paddingTop: row.sectionStart ? '32px' : undefined,
              paddingBottom: '6px'
            }"
          >
            <PhotoGridTile
              v-for="photo in row.photos"
              :key="photo.id"
              :photo="photo"
              :selected="isSelected(photo.id)"
              :nav-active="navActiveId === photo.id"
              :cut="cutIdsSet.has(photo.id)"
              :mode="mode"
              :display="display"
              :thumb-bg-class="thumbBgClass"
              :name="visibleName(photo)"
              :summary="summaryText(photo)"
              :tooltip="cardTooltip(photo)"
              :renaming="renamingPhotoId === photo.id"
              :rename-value="renameValue"
              @click="handleClick($event.photo, $event.e)"
              @dblclick="handleDblClick($event.photo, $event.e)"
              @contextmenu="emit('context-menu', $event)"
              @dragstart="onDragStart($event.photo, $event.e)"
              @restore="emit('restore-photo', $event)"
              @preview="emit('preview-photo', $event)"
              @update:rename-value="renameValue = $event"
              @rename-commit="commitRename(photo)"
              @rename-cancel="emit('rename-cancel')"
            />
          </div>
        </div>
      </div>

      <template v-else>
        <div v-for="section in cappedSections" :key="section.dateSection" class="photo-section">
          <!-- ── 网格：正方形裁切（Eagle 网格）── -->
          <div v-if="layout === 'grid'" :class="gridColsClass">
            <PhotoGridTile
              v-for="photo in section.photos"
              :key="photo.id"
              :photo="photo"
              :selected="isSelected(photo.id)"
              :nav-active="navActiveId === photo.id"
              :cut="cutIdsSet.has(photo.id)"
              :mode="mode"
              :display="display"
              :thumb-bg-class="thumbBgClass"
              :name="visibleName(photo)"
              :summary="summaryText(photo)"
              :tooltip="cardTooltip(photo)"
              :renaming="renamingPhotoId === photo.id"
              :rename-value="renameValue"
              @click="handleClick($event.photo, $event.e)"
              @dblclick="handleDblClick($event.photo, $event.e)"
              @contextmenu="emit('context-menu', $event)"
              @dragstart="onDragStart($event.photo, $event.e)"
              @restore="emit('restore-photo', $event)"
              @preview="emit('preview-photo', $event)"
              @update:rename-value="renameValue = $event"
              @rename-commit="commitRename(photo)"
              @rename-cancel="emit('rename-cancel')"
            />
          </div>

          <!-- ── 瀑布流（Eagle：等宽列 masonry，图片原始比例不裁切）── -->
          <div v-else-if="layout === 'waterfall'" class="flex items-start gap-1.5">
            <div
              v-for="(col, ci) in cachedMasonryColumns(section.photos)"
              :key="`col-${ci}`"
              class="flex min-w-0 flex-1 flex-col gap-1.5"
            >
              <div
                v-for="photo in col"
                :key="photo.id"
                :data-photo-id="photo.id"
                class="photo-item group relative flex cursor-pointer flex-col"
                :class="cutIdsSet.has(photo.id) ? 'opacity-40' : ''"
                draggable="true"
                @click="handleClick(photo, $event)"
                @dblclick="handleDblClick(photo, $event)"
                @contextmenu.prevent="
                  emit('context-menu', { photo, x: $event.clientX, y: $event.clientY })
                "
                @dragstart="onDragStart(photo, $event)"
              >
                <div
                  :class="[
                    'thumb-wrap relative w-full overflow-hidden rounded-[3px] border-2 transition-all duration-fast',
                    thumbBgClass,
                    isSelected(photo.id) || navActiveId === photo.id
                      ? 'border-brand-500'
                      : 'border-transparent'
                  ]"
                  :style="{ aspectRatio: `${aspectOf(photo)}` }"
                  :title="cardTooltip(photo)"
                >
                  <HoverPreview :photo="photo" />
                  <PhotoGridOverlay
                    :photo="photo"
                    :selected="isSelected(photo.id)"
                    :mode="mode"
                    :show-bar="display.showHoverBar"
                    @restore="$emit('restore-photo', photo.id)"
                    @preview="$emit('preview-photo', photo)"
                  />
                </div>
                <CardMeta
                  :selected="isSelected(photo.id)"
                  :show-name="display.showName"
                  :show-summary="display.showSummary !== 'none'"
                  :renaming="renamingPhotoId === photo.id"
                  :rename-value="renameValue"
                  :name="visibleName(photo)"
                  :summary="summaryText(photo)"
                  @update:rename-value="renameValue = $event"
                  @rename-commit="commitRename(photo)"
                  @rename-cancel="emit('rename-cancel')"
                />
              </div>
            </div>
          </div>

          <!-- ── 自适应（Eagle justified：行高≈基准微调，行内宽度按比例，整行填满）── -->
          <div v-else class="flex flex-col gap-1.5">
            <div
              v-for="(row, ri) in cachedJustifiedRows(section.photos)"
              :key="`row-${ri}`"
              class="flex items-start justify-start gap-1.5"
            >
              <div
                v-for="photo in row.photos"
                :key="photo.id"
                :data-photo-id="photo.id"
                class="photo-item group relative flex cursor-pointer flex-col"
                :class="cutIdsSet.has(photo.id) ? 'opacity-40' : ''"
                :style="{ width: Math.round(row.height * aspectOf(photo)) + 'px' }"
                draggable="true"
                @click="handleClick(photo, $event)"
                @dblclick="handleDblClick(photo, $event)"
                @contextmenu.prevent="
                  emit('context-menu', { photo, x: $event.clientX, y: $event.clientY })
                "
                @dragstart="onDragStart(photo, $event)"
              >
                <div
                  :class="[
                    'thumb-wrap relative w-full overflow-hidden rounded-[3px] border-2 transition-all duration-fast',
                    thumbBgClass,
                    isSelected(photo.id) || navActiveId === photo.id
                      ? 'border-brand-500'
                      : 'border-transparent'
                  ]"
                  :style="{ height: row.height + 'px' }"
                  :title="cardTooltip(photo)"
                >
                  <HoverPreview :photo="photo" />
                  <PhotoGridOverlay
                    :photo="photo"
                    :selected="isSelected(photo.id)"
                    :mode="mode"
                    :show-bar="display.showHoverBar"
                    @restore="$emit('restore-photo', photo.id)"
                    @preview="$emit('preview-photo', photo)"
                  />
                </div>
                <CardMeta
                  :selected="isSelected(photo.id)"
                  :show-name="display.showName"
                  :show-summary="display.showSummary !== 'none'"
                  :renaming="renamingPhotoId === photo.id"
                  :rename-value="renameValue"
                  :name="visibleName(photo)"
                  :summary="summaryText(photo)"
                  @update:rename-value="renameValue = $event"
                  @rename-commit="commitRename(photo)"
                  @rename-cancel="emit('rename-cancel')"
                />
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
    <!-- ③ 窗口化渲染：触底增量加载更多 -->
    <div
      v-if="virtualActive ? hasMore : visibleCount < totalCount || hasMore"
      ref="sentinel"
      class="h-px w-full"
      aria-hidden="true"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, nextTick, onUnmounted, ref, watch } from 'vue'
import type { Photo, PhotoFolder, PhotoSection } from '../../../types/photo'
import { loadDoubleClickAction } from '../constants/appPreferences'
import {
  makeDisplayOptions,
  type DisplayOptions,
  type ThumbSize
} from '@renderer/stores/libraryTabs'
import HoverPreview from './HoverPreview.vue'
import PhotoGridOverlay from './PhotoGridOverlay.vue'
import PhotoGridTile from './PhotoGridTile.vue'
import CardMeta from './CardMeta.vue'
import FolderCard from './FolderCard.vue'
import LoadingSkeleton from '@components/ui/LoadingSkeleton.vue'
import ErrorState from '@components/ui/ErrorState.vue'
import { useMarquee } from '../composables/useMarquee'
import { usePhotoClipboard } from '../composables/usePhotoClipboard'
import {
  buildGridRows,
  estimateGridRowHeight,
  findVirtualWindow,
  gridColumnCount,
  gridColumnWidth
} from '../composables/virtualGrid'

const props = withDefaults(
  defineProps<{
    sections: PhotoSection[]
    /** 代码审查 P0-10：选中集 Set 化，卡片判定 O(1) */
    selectedSet: Set<string>
    isSelectionMode: boolean
    loading: boolean
    /** G-09：主视图加载失败原因；非空时渲染统一失败态 */
    error?: string
    /** normal = 图库；trash = 回收站（点击/选择禁用，悬停出现恢复按钮） */
    mode?: 'normal' | 'trash'
    /** A-04：搜索零结果时给“换关键词”而不是“拖文件进来” */
    emptySearch?: boolean
    /** grid = 方格裁切；waterfall = 等宽列 masonry；auto = justified 行式（Eagle 自适应） */
    layout?: 'grid' | 'waterfall' | 'auto'
    /** 键盘导航高亮项 */
    navActiveId?: string | null
    /** §3 L5 缩略图尺寸档位 */
    thumbSize?: ThumbSize
    /** D-012 显示开关（随视图持久化于 LibraryTab.display） */
    display?: DisplayOptions
    /** D-012 就地重命名：正在重命名的素材 id */
    renamingId?: string | null
    /** 分页化阶段 1：数据源还有下一页（触底后 emit load-more） */
    hasMore?: boolean
    /** 特性：子文件夹卡片（父文件夹视图、includeSubfolders 关闭时由 index.vue 传入） */
    folders?: PhotoFolder[]
    /** 子文件夹卡片选中态（由 index.vue 统一持有，支持多选/连选） */
    selectedFolderIds?: string[]
  }>(),
  {
    mode: 'normal',
    emptySearch: false,
    error: '',
    layout: 'waterfall',
    navActiveId: null,
    thumbSize: 'md',
    display: makeDisplayOptions,
    renamingId: null,
    folders: () => [],
    selectedFolderIds: () => []
  }
)

// F1：剪切态（Eagle：已剪切素材半透明）
const clipboard = usePhotoClipboard()

/**
 * 子文件夹卡片选中态由上层统一持有：卡片与素材同权——点击卡片清空素材选中、
 * 并把卡片 id 交给 index.vue 驱动文件夹检查器；切布局不再丢选中。
 */

// —— 容器宽度（masonry 列数 / justified 成行依赖；contentRect 已剔除 p-5 内边距）——
const gridEl = ref<HTMLElement | null>(null)
const containerW = ref(0)
let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (!gridEl.value) return
  resizeObserver = new ResizeObserver((entries) => {
    const w = entries[0]?.contentRect.width ?? 0
    if (w > 0) containerW.value = w
  })
  resizeObserver.observe(gridEl.value)
  bindVirtualScroll()
  void nextTick(() => {
    updateVirtualViewport()
    measureVirtualRows()
    measureAutoVirtualRows()
  })
})
onBeforeUnmount(() => resizeObserver?.disconnect())

/** 素材宽高比（缺尺寸按 1:1） */
function aspectOf(photo: Photo): number {
  return photo.width && photo.height && photo.height > 0 ? photo.width / photo.height : 1
}

// —— 网格列（Tailwind JIT 需源码字面量；computed 响应 TitleBar 滑块切档）——
const GRID_COLS: Record<ThumbSize, string> = {
  sm: 'grid-cols-[repeat(auto-fill,minmax(110px,1fr))]',
  md: 'grid-cols-[repeat(auto-fill,minmax(150px,1fr))]',
  lg: 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]',
  xl: 'grid-cols-[repeat(auto-fill,minmax(260px,1fr))]'
}
const gridColsClass = computed(() => `grid ${GRID_COLS[props.thumbSize]} gap-1.5`)

// —— 瀑布流 masonry：目标列宽定列数，逐张放入最矮列（Eagle 同形态）——
const MASONRY_COL_W: Record<ThumbSize, number> = { sm: 110, md: 150, lg: 200, xl: 260 }
/** 列内卡片纵向估高（缩略图外的名称/简介区），用于「最矮列」判定；名称/简介隐藏时仅剩列间距 */
function masonryMetaH(): number {
  return props.display.showName || props.display.showSummary !== 'none' ? 42 : 6
}

function masonryColumns(photos: Photo[]): Photo[][] {
  const w = containerW.value
  if (w <= 0) return [photos]
  const n = Math.max(1, Math.floor(w / MASONRY_COL_W[props.thumbSize]))
  const colW = (w - (n - 1) * 6) / n
  const cols: Photo[][] = Array.from({ length: n }, () => [])
  const heights = new Array(n).fill(0)
  for (const p of photos) {
    let idx = 0
    for (let i = 1; i < n; i++) if (heights[i] < heights[idx]) idx = i
    cols[idx].push(p)
    heights[idx] += colW / aspectOf(p) + masonryMetaH()
  }
  return cols
}

// —— 布局缓存（审查 P2-28）：布局函数在模板内直调，任意选中变化（selectedSet
// 每次都是新 Set）都会全量重跑 O(N) 布局 + 整树 diff。按「数组身份 + 内容签名 +
// 布局参数」记忆化，签名含宽高之和以覆盖 replacePhotoLocal 就地替换宽高的场景。
const masonryCache = new WeakMap<Photo[], { sig: string; value: Photo[][] }>()
const justifiedCache = new WeakMap<Photo[], { sig: string; value: JustifiedRow[] }>()
function layoutSig(photos: Photo[]): string {
  let sum = 0
  for (const p of photos) sum += (p.width ?? 0) * 31 + (p.height ?? 0)
  return [
    containerW.value,
    props.thumbSize,
    props.layout,
    props.display.showName ? 1 : 0,
    props.display.showSummary,
    photos.length,
    photos[0]?.id ?? '',
    photos[photos.length - 1]?.id ?? '',
    sum
  ].join('|')
}

function cachedMasonryColumns(photos: Photo[]): Photo[][] {
  const sig = layoutSig(photos)
  const hit = masonryCache.get(photos)
  if (hit && hit.sig === sig) return hit.value
  const value = masonryColumns(photos)
  masonryCache.set(photos, { sig, value })
  return value
}

function cachedJustifiedRows(photos: Photo[]): JustifiedRow[] {
  const sig = layoutSig(photos)
  const hit = justifiedCache.get(photos)
  if (hit && hit.sig === sig) return hit.value
  const value = justifiedRows(photos)
  justifiedCache.set(photos, { sig, value })
  return value
}

/** 剪切态 Set 化（审查 P2-28）：模板逐卡片 includes 是 O(cut) 线性查找 */
const cutIdsSet = computed(() => new Set(clipboard.cutPhotoIds.value))

// —— 自适应 justified：贪心成行，行高按填充比缩放（限制放大倍率防稀疏行过高）——
const JUSTIFY_H: Record<ThumbSize, number> = { sm: 100, md: 140, lg: 180, xl: 240 }
interface JustifiedRow {
  photos: Photo[]
  height: number
}

function justifiedRows(photos: Photo[]): JustifiedRow[] {
  const w = containerW.value
  if (w <= 0) return []
  const baseH = JUSTIFY_H[props.thumbSize]
  const rows: JustifiedRow[] = []
  let cur: Photo[] = []
  let curW = 0
  for (const p of photos) {
    cur.push(p)
    curW += baseH * aspectOf(p)
    if (curW >= w) {
      rows.push({ photos: cur, height: Math.round(Math.min(baseH * (w / curW), baseH * 1.3)) })
      cur = []
      curW = 0
    }
  }
  // 末行不强制填满：保持基准行高，左对齐（Eagle 同行为）
  if (cur.length) rows.push({ photos: cur, height: baseH })
  return rows
}

/** 二十三轮 P3：缩略图背景类（Eagle 缩略图背景子菜单）——类名须为源码字面量供 Tailwind JIT 扫描 */
const THUMB_BG: Record<NonNullable<DisplayOptions['thumbBackground']>, string> = {
  auto: 'bg-surface-hover',
  white: 'bg-white',
  dark: 'bg-[linear-gradient(45deg,#333_25%,transparent_25%),linear-gradient(-45deg,#333_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#333_75%),linear-gradient(-45deg,transparent_75%,#333_75%)] bg-[length:12px_12px] bg-[position:0_0,0_6px,6px_-6px,-6px_0] bg-gray-700',
  transparent: 'bg-transparent'
}
const thumbBgClass = computed(() => THUMB_BG[props.display?.thumbBackground ?? 'auto'])

/** 卡片简介单行（四轮对齐 Eagle：内容随显示开关「简介」切换——尺寸/大小/日期） */
function fmtCardSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes.toFixed(1)} bytes`
}

function fmtCardDate(ms: number | null | undefined): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`
}

function summaryText(p: Photo): string {
  switch (props.display.showSummary) {
    case 'size':
      return fmtCardSize(p.fileSize)
    case 'added':
      return fmtCardDate(p.importedAt)
    case 'modified':
      return fmtCardDate(p.fsModifiedAt ?? p.modifiedAt)
    case 'created':
      return fmtCardDate(p.fsCreatedAt ?? p.createdAt)
    case 'dimensions':
    default:
      if (p.kind === 'video' || p.kind === 'audio') {
        if (!p.durationMs) return '—'
        const total = Math.round(p.durationMs / 1000)
        return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
      }
      if (p.kind === 'bookmark') {
        try {
          return new URL(p.sourceUrl ?? '').hostname
        } catch {
          return '书签'
        }
      }
      if (p.kind === 'font') return '字体'
      if (p.width && p.height) return `${p.width} × ${p.height}`
      return fmtCardSize(p.fileSize)
  }
}

/** 二十一轮：可见名（显示扩展名开=完整名；关=纯名）；Eagle 卡片名单色渲染，选中整名进蓝条 */
function visibleName(p: Photo): string {
  const i = p.fileName.lastIndexOf('.')
  if (i > 0 && !props.display.showExtension) return p.fileName.slice(0, i)
  return p.fileName
}

/** 六轮：原生悬停 tooltip（Eagle：格式/尺寸/文件大小/修改日期/创建日期，无尺寸段则省略） */
function cardTooltip(p: Photo): string {
  const rows = [`格式: ${extBadge(p).toLowerCase()}`]
  if (p.width && p.height) rows.push(`尺寸: ${p.width} × ${p.height}`)
  rows.push(`文件大小: ${fmtCardSize(p.fileSize)}`)
  rows.push(`修改日期: ${fmtCardDate(p.fsModifiedAt ?? p.modifiedAt)}`)
  rows.push(`创建日期: ${fmtCardDate(p.fsCreatedAt ?? p.createdAt)}`)
  return rows.join('\n')
}

/** 扩展名标签（Eagle「显示扩展名标签」） */
function extBadge(p: Photo): string {
  const i = p.fileName.lastIndexOf('.')
  if (i >= 0 && i < p.fileName.length - 1) return p.fileName.slice(i + 1).toUpperCase()
  if (p.kind === 'bookmark') return 'WEB'
  if (p.kind === 'font') return 'FONT'
  return 'FILE'
}

// —— D-012 就地重命名 ——

const renameValue = ref('')
const renamingPhotoId = ref<string | null>(null)

function startRename(p: Photo): void {
  renamingPhotoId.value = p.id
  // 预选主文件名（不含扩展名），与 Finder 习惯一致
  renameValue.value = p.fileName
  renameSettled = false
  void nextTick(() => {
    const input = gridEl.value?.querySelector<HTMLInputElement>('input[data-rename-input]')
    if (input) {
      input.focus()
      const dot = p.fileName.lastIndexOf('.')
      input.setSelectionRange(0, dot > 0 ? dot : p.fileName.length)
    }
  })
}
let renameSettled = false

function flatPhotos(): Photo[] {
  return props.sections.flatMap((s) => s.photos)
}
function commitRename(p: Photo): void {
  if (renameSettled) return
  renameSettled = true
  if (renameValue.value.trim() && renameValue.value !== p.fileName) {
    emit('rename-commit', p, renameValue.value)
  } else {
    emit('rename-cancel')
  }
}

// —— ③ 窗口化渲染：大库下只挂载前 N 张，触底经 IntersectionObserver 增量加载，避免万级 DOM 常驻 ——
const RENDER_STEP = 300
const visibleCount = ref(RENDER_STEP)
const sentinel = ref<HTMLElement | null>(null)
let io: IntersectionObserver | null = null

const totalCount = computed(() => props.sections.reduce((n, s) => n + s.photos.length, 0))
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

// ── H-01：网格布局真虚拟滚动 ──
// 只渲染视口附近的行；行高先按列宽/元信息估算，渲染后用实测值回填。
// 瀑布流/自适应仍走上面的 300 张增量窗口（变高布局不适合按固定行虚拟化）。
const VIRTUAL_GRID_MIN_COL: Record<ThumbSize, number> = {
  sm: 110,
  md: 150,
  lg: 200,
  xl: 260
}
const VIRTUAL_GRID_GAP = 6
const VIRTUAL_GRID_OVERSCAN = 800
const virtualGridSwitchOn = (): boolean => {
  try {
    return localStorage.getItem('leaf:use-virtual-grid') !== '0'
  } catch {
    return true
  }
}
const virtualGridEnabled = computed(() => props.layout === 'grid' && virtualGridSwitchOn())
const gridColumns = computed(() =>
  gridColumnCount(containerW.value, VIRTUAL_GRID_MIN_COL[props.thumbSize], VIRTUAL_GRID_GAP)
)
const gridColWidth = computed(() =>
  gridColumnWidth(containerW.value, gridColumns.value, VIRTUAL_GRID_GAP)
)
/** 卡片元信息估算高度：名称按常见单行 16 + 根间距 7 + 简介 20；两行名称由实测值修正 */
const gridMetaHeight = computed(() => {
  if (!props.display.showName && props.display.showSummary === 'none') return 0
  return (props.display.showName ? 23 : 0) + (props.display.showSummary !== 'none' ? 20 : 0)
})
const gridRowEstimate = computed(() =>
  estimateGridRowHeight(gridColWidth.value, gridMetaHeight.value, VIRTUAL_GRID_GAP)
)
const gridRows = computed(() => buildGridRows(props.sections, gridColumns.value))

/** 行高缓存：key = 行 key，避免分页追加后行索引变化导致高度错位 */
const rowHeights = new Map<string, number>()
const rowHeightRev = ref(0)
const rowEls = new Map<string, HTMLElement>()
watch(gridRowEstimate, () => {
  rowHeights.clear()
  rowHeightRev.value++
})

const gridOffsets = computed<number[]>(() => {
  void rowHeightRev.value
  const rows = gridRows.value
  const out = new Array<number>(rows.length + 1)
  out[0] = 0
  for (let i = 0; i < rows.length; i++) {
    out[i + 1] = out[i] + (rowHeights.get(rows[i].key) ?? gridRowEstimate.value)
  }
  return out
})
const virtualTotalSize = computed(() => gridOffsets.value[gridOffsets.value.length - 1] ?? 0)

const virtualHost = ref<HTMLElement | null>(null)
const gridScrollTop = ref(0)
const gridViewportH = ref(0)
const virtualHostTop = ref(0)
const virtualGridActive = computed(
  () => virtualGridEnabled.value && gridRows.value.length > 0 && gridColumns.value > 0
)
const virtualWindow = computed(() =>
  findVirtualWindow(
    gridOffsets.value,
    gridScrollTop.value - virtualHostTop.value,
    gridViewportH.value,
    VIRTUAL_GRID_OVERSCAN
  )
)
const virtualRows = computed(() => {
  const { start, end } = virtualWindow.value
  const offsets = gridOffsets.value
  return gridRows.value.slice(start, end).map((row, i) => ({
    ...row,
    index: start + i,
    start: offsets[start + i] ?? 0
  }))
})

// ── H-01（自适应）：justified 行也是固定行高，同样按行虚拟化 ──
// 默认布局是 auto/waterfall；auto 的每行高度由 justifiedRows 直接给出，
// 因此可以精确算总高度，只有名称换行等细节靠实测修正。
interface AutoVirtualRow {
  key: string
  photos: Photo[]
  height: number
  sectionStart: boolean
}

const autoVirtualModel = computed<AutoVirtualRow[]>(() => {
  if (props.layout !== 'auto' || containerW.value <= 0) return []
  const rows: AutoVirtualRow[] = []
  props.sections.forEach((section, sectionIndex) => {
    const justified = cachedJustifiedRows(section.photos)
    justified.forEach((row, rowIndex) => {
      rows.push({
        key: `${section.dateSection}:${sectionIndex}:${rowIndex}`,
        photos: row.photos,
        height: row.height,
        sectionStart: rowIndex === 0 && sectionIndex > 0
      })
    })
  })
  return rows
})
const autoRowHeights = new Map<string, number>()
const autoHeightRev = ref(0)
const autoRowEls = new Map<string, HTMLElement>()
const autoRowEstimate = (row: AutoVirtualRow): number =>
  row.height + gridMetaHeight.value + VIRTUAL_GRID_GAP + (row.sectionStart ? 32 : 0)
const autoOffsets = computed<number[]>(() => {
  void autoHeightRev.value
  const rows = autoVirtualModel.value
  const out = new Array<number>(rows.length + 1)
  out[0] = 0
  for (let i = 0; i < rows.length; i++) {
    out[i + 1] = out[i] + (autoRowHeights.get(rows[i].key) ?? autoRowEstimate(rows[i]))
  }
  return out
})
const virtualAutoTotalSize = computed(() => autoOffsets.value[autoOffsets.value.length - 1] ?? 0)
const virtualAutoHost = ref<HTMLElement | null>(null)
const virtualAutoActive = computed(
  () =>
    props.layout === 'auto' &&
    virtualGridSwitchOn() &&
    containerW.value > 0 &&
    autoVirtualModel.value.length > 0
)
const virtualAutoWindow = computed(() =>
  findVirtualWindow(
    autoOffsets.value,
    gridScrollTop.value - virtualHostTop.value,
    gridViewportH.value,
    VIRTUAL_GRID_OVERSCAN
  )
)
const virtualAutoRows = computed(() => {
  const { start, end } = virtualAutoWindow.value
  const offsets = autoOffsets.value
  return autoVirtualModel.value.slice(start, end).map((row, i) => ({
    ...row,
    index: start + i,
    start: offsets[start + i] ?? 0
  }))
})

function measureAutoRow(key: string, el: HTMLElement): void {
  if (!el.isConnected) return
  const h = el.getBoundingClientRect().height
  if (h <= 0) return
  const old = autoRowHeights.get(key)
  if (old === undefined || Math.abs(old - h) > 0.5) {
    autoRowHeights.set(key, h)
    autoHeightRev.value++
  }
}

function setAutoRowEl(key: string, el: HTMLElement | null): void {
  if (el) {
    autoRowEls.set(key, el)
    measureAutoRow(key, el)
  } else {
    autoRowEls.delete(key)
  }
}

function measureAutoVirtualRows(): void {
  for (const [key, el] of autoRowEls) {
    if (!el.isConnected) {
      autoRowEls.delete(key)
      continue
    }
    measureAutoRow(key, el)
  }
}

// ── H-01（瀑布流）：列内绝对定位 + 可视段窗口 ──
// 瀑布流列高不齐，不能按整行虚拟化；这里先按列累计每张卡的高度，
// 再把每个可见列切成「视口附近的一段」，上下未挂载部分由段偏移自然留白。
interface WaterfallItem {
  photo: Photo
  top: number
  height: number
  thumbHeight: number
}
interface WaterfallColumn {
  key: string
  total: number
  offsets: number[]
  items: WaterfallItem[]
}
interface WaterfallSection {
  key: string
  top: number
  height: number
  columns: WaterfallColumn[]
}

const virtualWaterfallActive = computed(
  () =>
    props.layout === 'waterfall' &&
    virtualGridSwitchOn() &&
    containerW.value > 0 &&
    props.sections.some((s) => s.photos.length > 0)
)

const waterfallModel = computed<WaterfallSection[]>(() => {
  if (!virtualWaterfallActive.value) return []
  const w = containerW.value
  const n = Math.max(1, Math.floor(w / MASONRY_COL_W[props.thumbSize]))
  const colW = (w - (n - 1) * 6) / n
  const sections: WaterfallSection[] = []
  let top = 0
  props.sections.forEach((section, sectionIndex) => {
    const cols = cachedMasonryColumns(section.photos)
    const columns: WaterfallColumn[] = cols.map((photos, colIndex) => {
      let offset = 0
      const items: WaterfallItem[] = []
      const offsets = [0]
      for (const photo of photos) {
        const thumbHeight = colW / aspectOf(photo)
        const height = thumbHeight + masonryMetaH() + 6
        items.push({ photo, top: offset, height, thumbHeight })
        offset += height
        offsets.push(offset)
      }
      return { key: `${sectionIndex}:${colIndex}`, total: offset, offsets, items }
    })
    const height = Math.max(0, ...columns.map((c) => c.total))
    if (sectionIndex > 0) top += 32
    sections.push({ key: `${section.dateSection}:${sectionIndex}`, top, height, columns })
    top += height
  })
  return sections
})

const virtualWaterfallTotalSize = computed(() => {
  const sections = waterfallModel.value
  if (sections.length === 0) return 0
  const last = sections[sections.length - 1]
  return last.top + last.height
})

const waterfallHost = ref<HTMLElement | null>(null)

const virtualWaterfallSections = computed(() => {
  const sections = waterfallModel.value
  if (sections.length === 0 || !virtualWaterfallActive.value) return []
  const top = gridScrollTop.value - virtualHostTop.value
  const bottom = top + Math.max(1, gridViewportH.value)
  // section 起点不重叠，直接线性找可见段（section 数量通常远小于照片数）
  const visible = sections.filter(
    (s) =>
      s.top + s.height >= top - VIRTUAL_GRID_OVERSCAN && s.top <= bottom + VIRTUAL_GRID_OVERSCAN
  )
  return visible.map((section) => {
    const sectionViewportTop = top - section.top
    return {
      ...section,
      columns: section.columns.map((column) => {
        const win = findVirtualWindow(
          column.offsets,
          sectionViewportTop,
          gridViewportH.value,
          VIRTUAL_GRID_OVERSCAN
        )
        return {
          ...column,
          items: column.items.slice(win.start, win.end).map((item, i) => ({
            ...item,
            index: win.start + i
          }))
        }
      })
    }
  })
})

const virtualActive = computed(
  () => virtualGridActive.value || virtualAutoActive.value || virtualWaterfallActive.value
)

function updateVirtualViewport(): void {
  const el = gridEl.value
  if (!el) return
  gridScrollTop.value = el.scrollTop
  gridViewportH.value = el.clientHeight
  // 用 rect 差值而非 offsetTop：space-y-8 的 margin 不计入 offsetTop，会把行整体上移
  const host = virtualHost.value ?? virtualAutoHost.value ?? waterfallHost.value
  if (host) {
    const hostRect = host.getBoundingClientRect()
    const gridRect = el.getBoundingClientRect()
    virtualHostTop.value = hostRect.top - gridRect.top + el.scrollTop
  } else {
    virtualHostTop.value = 0
  }
}

function measureRow(key: string, el: HTMLElement): void {
  if (!el.isConnected) return
  const h = el.getBoundingClientRect().height
  if (h <= 0) return
  const old = rowHeights.get(key)
  if (old === undefined || Math.abs(old - h) > 0.5) {
    rowHeights.set(key, h)
    rowHeightRev.value++
  }
}

function setRowEl(key: string, el: HTMLElement | null): void {
  if (el) {
    rowEls.set(key, el)
    measureRow(key, el)
  } else {
    rowEls.delete(key)
  }
}

function measureVirtualRows(): void {
  for (const [key, el] of rowEls) {
    if (!el.isConnected) {
      rowEls.delete(key)
      continue
    }
    measureRow(key, el)
  }
}

let gridScrollBound: HTMLElement | null = null
let lastLoadMoreAt = 0
function requestLoadMore(): void {
  if (!props.hasMore) return
  const now = Date.now()
  if (now - lastLoadMoreAt < 400) return
  lastLoadMoreAt = now
  emit('load-more')
}

function bindVirtualScroll(): void {
  const el = gridEl.value
  if (!el || gridScrollBound === el) return
  gridScrollBound?.removeEventListener('scroll', updateVirtualViewport)
  gridScrollBound = el
  el.addEventListener('scroll', updateVirtualViewport, { passive: true })
  updateVirtualViewport()
  void nextTick(measureVirtualRows)
}

watch(virtualHost, (el) => {
  if (!el) return
  void nextTick(() => {
    bindVirtualScroll()
    updateVirtualViewport()
    measureVirtualRows()
  })
})
watch(virtualAutoHost, (el) => {
  if (!el) return
  void nextTick(() => {
    bindVirtualScroll()
    updateVirtualViewport()
    measureAutoVirtualRows()
  })
})
watch(waterfallHost, (el) => {
  if (!el) return
  void nextTick(() => {
    bindVirtualScroll()
    updateVirtualViewport()
  })
})
watch(virtualRows, () => void nextTick(measureVirtualRows))
watch(virtualAutoRows, () => void nextTick(measureAutoVirtualRows))
watch([gridMetaHeight, containerW, () => props.thumbSize], () => {
  autoRowHeights.clear()
  autoHeightRev.value++
})
watch(
  () => props.sections,
  () => {
    void nextTick(() => {
      updateVirtualViewport()
      measureVirtualRows()
      measureAutoVirtualRows()
    })
  },
  { flush: 'post' }
)
watch(
  () => props.folders.length,
  () => {
    void nextTick(() => {
      updateVirtualViewport()
      measureVirtualRows()
      measureAutoVirtualRows()
    })
  },
  { flush: 'post' }
)

/** 键盘导航/父层定位：把目标行滚进视口，目标未挂载也可定位 */
function scrollToPhoto(id: string): void {
  const el = gridEl.value
  if (!el) {
    gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
    return
  }
  if (virtualWaterfallActive.value) {
    for (const section of waterfallModel.value) {
      for (const column of section.columns) {
        const item = column.items.find((it) => it.photo.id === id)
        if (item) {
          updateVirtualViewport()
          el.scrollTo({
            top: Math.max(0, virtualHostTop.value + section.top + item.top - 24),
            behavior: 'auto'
          })
          updateVirtualViewport()
          void nextTick(() => {
            el.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
              block: 'nearest'
            })
          })
          return
        }
      }
    }
  }
  const auto = virtualAutoActive.value
  const rows = auto ? autoVirtualModel.value : gridRows.value
  const offsets = auto ? autoOffsets.value : gridOffsets.value
  const rowIndex = rows.findIndex((row) => row.photos.some((p) => p.id === id))
  if (rowIndex < 0) {
    gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
    return
  }
  if (!virtualActive.value) {
    gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
    return
  }
  updateVirtualViewport()
  const top = virtualHostTop.value + (offsets[rowIndex] ?? 0)
  el.scrollTo({ top: Math.max(0, top - 24), behavior: 'auto' })
  updateVirtualViewport()
  void nextTick(() => {
    gridEl.value?.querySelector(`[data-photo-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'nearest'
    })
  })
}

function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return null
}

watch(totalCount, (n, o) => {
  // 仅收缩时重置渲染窗口：分页追加（阶段 2）会让 count 增长，
  // 若无脑重置会把用户已滚到的位置弹回顶部
  if (n < o) visibleCount.value = RENDER_STEP
})

// D-012：父层（右键「重命名」/ F2 / ⌘R）通过 renamingId prop 驱动就地重命名；
// 旧实现从未读取该 prop，入口全部静默失效（审查 P1-11）
watch(
  () => props.renamingId,
  (id) => {
    if (!id) {
      if (renamingPhotoId.value) renamingPhotoId.value = null
      return
    }
    if (renamingPhotoId.value === id) return
    const target = flatPhotos().find((p) => p.id === id)
    if (target) startRename(target)
  },
  // immediate：布局来回切换时组件重新挂载而 renamingId 仍在，缺它则输入框不再出现
  { immediate: true }
)

watch(
  () => sentinel.value,
  (el) => {
    io?.disconnect()
    io = null
    if (!el) return
    const scroller = scrollParentOf(el)
    io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        if (virtualActive.value) {
          // 虚拟网格/自适应的总高度已经是整池高度：触底直接请求下一页，不再扩 visibleCount
          requestLoadMore()
          return
        }
        if (visibleCount.value < totalCount.value) {
          visibleCount.value += RENDER_STEP
        } else if (props.hasMore) {
          // 已渲染完已加载项但数据源还有下一页：请求父级追加
          emit('load-more')
        }
      },
      { root: scroller, rootMargin: '800px' }
    )
    io.observe(el)
    // 代码审查 S7：双向窗口——滚到底再回顶时收缩窗口，
    // 避免「只增不减」导致 5 万 DOM 常驻内存
    if (scroller && scroller !== scrollEl) {
      scrollEl = scroller
      const onScroll = (): void => {
        if (visibleCount.value <= RENDER_STEP) return
        if (scroller.scrollTop < scroller.clientHeight * 2) {
          visibleCount.value = RENDER_STEP
        }
      }
      scroller.addEventListener('scroll', onScroll, { passive: true })
      scrollCleanup = () => {
        scroller.removeEventListener('scroll', onScroll)
        scrollCleanup = null
      }
    }
  },
  { immediate: true }
)

let scrollEl: HTMLElement | null = null
let scrollCleanup: (() => void) | null = null
onUnmounted(() => {
  io?.disconnect()
  scrollCleanup?.()
  gridScrollBound?.removeEventListener('scroll', updateVirtualViewport)
  gridScrollBound = null
  rowEls.clear()
  rowHeights.clear()
  autoRowEls.clear()
  autoRowHeights.clear()
})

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
  'toggle-favorite': [photoId: string]
  'add-tag': [photo: Photo]
  'restore-photo': [photoId: string]
  'context-menu': [payload: { photo: Photo; x: number; y: number }]
  'drag-photos': [payload: { photo: Photo; e: DragEvent }]
  /** ⌘/Shift 连选（扁平范围语义在上层统一处理） */
  'click-select': [
    photoId: string,
    modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }
  ]
  /** 框选橡皮筋（D-012）：拖拽中/结束的最终选中集 */
  'marquee-select': [ids: string[]]
  /** 就地重命名（D-012）：Enter/失焦提交，Esc 取消 */
  'rename-commit': [photo: Photo, newName: string]
  'rename-cancel': []
  /** 二十四轮（Eagle 空文件夹页）：导入本地文件夹 / 安装浏览器扩展 */
  'import-folder': []
  'install-extension': []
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

// —— 框选橡皮筋（D-012）——
// 几何缓存 + 贴边自动滚动在 useMarquee 内；masonry/justified 几何以 .photo-item 矩形为准
const marquee = useMarquee({
  getContainer: () => gridEl.value,
  itemSelector: '.photo-item',
  enabled: () => props.mode !== 'trash',
  getBaseSelection: () => Array.from(props.selectedSet),
  onSelect: (ids) => emit('marquee-select', ids)
})

const isSelected = (photoId: string): boolean => {
  return props.selectedSet.has(photoId)
}

const handleClick = (photo: Photo, e: MouseEvent): void => {
  if (props.mode === 'trash') return
  // ⌘/Shift 连选（D-008）：交给上层统一处理扁平范围语义
  if (e.metaKey || e.ctrlKey || e.shiftKey) {
    emit('click-select', photo.id, {
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey
    })
    return
  }
  // D-012 二轮 R1（Eagle 交互模型）：单击=选中替换（检查器刷新），双击=预览
  emit('marquee-select', [photo.id])
}

/** R1：双击打开预览（Eagle 行为）；设置页「操控·双击文件」可切换为系统默认应用打开 */
const handleDblClick = (photo: Photo, e: MouseEvent): void => {
  if (props.mode === 'trash') return
  if (e.metaKey || e.ctrlKey || e.shiftKey || props.isSelectionMode) return
  if (loadDoubleClickAction() === 'system') emit('open-photo', photo)
  else emit('preview-photo', photo)
}

/** 拖拽载荷：拖选中项之一 = 携带全部选中；否则单张 */
const onDragStart = (photo: Photo, e: DragEvent): void => {
  emit('drag-photos', { photo, e })
}

defineExpose({ startRename, flatPhotos, scrollToPhoto })
</script>

<style scoped>
.photo-grid {
  flex: 1;
  overflow-y: auto;
}

/* 六期：跳渲染虚拟化——视口外 cell 跳过布局/绘制（万级库滚动开销 O(可见区)）。
   auto 关键字让 Chromium 记住上次渲染尺寸，滚动回跳不抖动 */
.photo-item {
  content-visibility: auto;
  contain-intrinsic-size: auto 220px;
}
</style>
