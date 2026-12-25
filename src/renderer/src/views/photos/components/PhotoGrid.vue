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
          <NButton
            class="rounded-md border border-line-default px-3 py-1.5 text-fg-secondary hover:bg-surface-hover"
            @click="emit('clear-search')"
          >
            清除搜索与筛选
          </NButton>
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
          <NButton
            class="rounded-md border border-line-default bg-surface-2 px-4 py-1.5 text-xs text-fg-primary transition-colors hover:bg-surface-hover"
            @click="$emit('import-folder')"
          >
            导入本地文件夹
          </NButton>
          <NButton
            class="rounded-md border border-line-default bg-surface-2 px-4 py-1.5 text-xs text-fg-primary transition-colors hover:bg-surface-hover"
            @click="$emit('install-extension')"
          >
            安装浏览器扩展
          </NButton>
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
    <!-- 悬停放大浮层（局部放大镜停留 / 按住 Z 悬停卡片） -->
    <HoverEnlargeLayer />
  </div>
</template>

<script setup lang="ts">
import { NButton } from 'naive-ui'
import { onBeforeUnmount, onMounted, nextTick, onUnmounted, ref, watch } from 'vue'
import type { Photo, PhotoFolder, PhotoSection } from '../../../types/photo'
import { loadDoubleClickAction } from '../constants/appPreferences'
import {
  makeDisplayOptions,
  type DisplayOptions,
  type ThumbSize
} from '@renderer/stores/libraryTabs'
import HoverPreview from './HoverPreview.vue'
import HoverEnlargeLayer from './HoverEnlargeLayer.vue'
import PhotoGridOverlay from './PhotoGridOverlay.vue'
import PhotoGridTile from './PhotoGridTile.vue'
import CardMeta from './CardMeta.vue'
import FolderCard from './FolderCard.vue'
import LoadingSkeleton from '@components/states/LoadingSkeleton.vue'
import ErrorState from '@components/states/ErrorState.vue'
import { useMarquee } from '../composables/useMarquee'
import { usePhotoClipboard } from '../composables/usePhotoClipboard'
import { createPhotoGridModel } from './photoGridModel'
import { createPhotoGridVirtual } from './photoGridVirtual'
import { createPhotoGridSentinel } from './photoGridSentinel'
import { createPhotoGridRename } from './photoGridRename'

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

// —— 布局与卡片文案（实现见 photoGridModel.ts） ——
const {
  aspectOf,
  gridColsClass,
  masonryMetaH,
  MASONRY_COL_W,
  cachedMasonryColumns,
  cachedJustifiedRows,
  cutIdsSet,
  thumbBgClass,
  summaryText,
  visibleName,
  cardTooltip
} = createPhotoGridModel(props, containerW, clipboard.cutPhotoIds)

// —— D-012 就地重命名（实现见 photoGridRename.ts） ——
const { renameValue, renamingPhotoId, startRename, flatPhotos, commitRename } =
  createPhotoGridRename({
    gridEl,
    sections: () => props.sections,
    onCommit: (p, name) => emit('rename-commit', p, name),
    onCancel: () => emit('rename-cancel')
  })

// —— 虚拟滚动（实现见 photoGridVirtual.ts） ——
const {
  RENDER_STEP,
  dispose: disposeVirtual,
  visibleCount,
  sentinel,
  totalCount,
  cappedSections,
  virtualHost,
  virtualGridActive,
  virtualRows,
  virtualTotalSize,
  virtualAutoHost,
  virtualAutoActive,
  virtualAutoRows,
  virtualAutoTotalSize,
  setAutoRowEl,
  measureAutoVirtualRows,
  waterfallHost,
  virtualWaterfallActive,
  virtualWaterfallSections,
  virtualWaterfallTotalSize,
  virtualActive,
  updateVirtualViewport,
  setRowEl,
  measureVirtualRows,
  requestLoadMore,
  bindVirtualScroll,
  scrollToPhoto
} = createPhotoGridVirtual({
  props,
  emit: (e) => emit(e),
  gridEl,
  containerW,
  aspectOf,
  masonryMetaH,
  MASONRY_COL_W,
  cachedMasonryColumns,
  cachedJustifiedRows
})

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

// —— 触底加载 / 双向渲染窗口（实现见 photoGridSentinel.ts） ——
const { dispose: disposeSentinel } = createPhotoGridSentinel({
  sentinel,
  visibleCount,
  totalCount,
  virtualActive,
  requestLoadMore,
  emitLoadMore: () => emit('load-more'),
  hasMore: () => !!props.hasMore,
  renderStep: RENDER_STEP
})
onUnmounted(() => {
  disposeSentinel()
  disposeVirtual()
})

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
