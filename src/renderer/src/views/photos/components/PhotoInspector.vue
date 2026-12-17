<script setup lang="ts">
import PhotoInspectorAnnotations from './PhotoInspectorAnnotations.vue'
import AssetThumb from './AssetThumb.vue'
import PhotoInspectorBatchEditor from './PhotoInspectorBatchEditor.vue'
import PhotoInspectorPlugins from './PhotoInspectorPlugins.vue'
import PhotoInspectorFooter from './PhotoInspectorFooter.vue'
import type { Photo } from '../../../types/photo'
import { isAudioAsset, isImageAsset, isVideoAsset } from '@shared/assetVisuals'
import { usePhotoInspector } from './usePhotoInspector'

/** 只有视频/音频展示时长（与检查器原有裁剪一致，集中到能力判定避免散落 kind 字面量） */
function isDurationAsset(photo: Photo): boolean {
  return isVideoAsset(photo) || isAudioAsset(photo)
}

const props = withDefaults(
  defineProps<{
    photos: Photo[]
    /** R5 高级模式（F8）：信息全展开（完整路径/哈希/秒级时间/EXIF 不截断） */
    expanded?: boolean
  }>(),
  { expanded: false }
)

const emit = defineEmits<{
  close: []
  'open-folder': [folderId: string]
  'add-to-folder': []
  /** F11 收尾：重新定位完成后父级刷新全库 */
  relinked: []
  /** E-10：重试/忽略分析阶段后父级刷新状态 */
  'analysis-changed': []
}>()

const {
  ANALYSIS_STATE_LABELS,
  COLLAPSE_KEY,
  EDIT_MENU,
  INSPECTOR_SECTIONS,
  KIND_LABELS,
  SECTION_ORDER_KEY,
  actions,
  addAnnotation,
  addSingleTag,
  advancedRows,
  analysisBusy,
  analysisRows,
  analysisStateClass,
  annotationDraft,
  annotationError,
  annotationListEl,
  annotationStamp,
  annotations,
  applyBatchDescription,
  applyBatchRating,
  applyBatchTag,
  applyImageEdit,
  batchDesc,
  batchRating,
  buildAdvancedRows,
  buildExifRows,
  canEditImage,
  canSetWallpaper,
  cityLabel,
  clearAnnotationFocus,
  commitName,
  committedName,
  copyDeepLink,
  copyDocText,
  copyFiles,
  copyOcrText,
  data,
  deepLink,
  descDraft,
  draggedSection,
  editMenu,
  editing,
  exifRows,
  exportAnnotations,
  exportSingle,
  extLabel,
  extWithDotOf,
  fmtDate,
  fmtDuration,
  fmtSize,
  focusedAnnotationId,
  folderChain,
  hasExif,
  hasGps,
  hasGpsOf,
  ignoreAnalysis,
  inspectorCollapsed,
  inspectorPlugins,
  isBatch,
  kindBadge,
  mediaUrl,
  loadInspectorCollapsed,
  loadSectionOrder,
  miniMapEl,
  nameDraft,
  newBatchTag,
  newSingleTag,
  ocrThreshold,
  onSectionDragStart,
  onSectionDrop,
  openHelp,
  openInMapView,
  palette,
  paletteColors,
  photos,
  pickImageEdit,
  pickWallpaper,
  pluginPayload,
  pureNameOf,
  relinkFromInspector,
  removeAnnotation,
  removeFromFolder,
  removeSingleTag,
  renameBatch,
  resetInspectorOrder,
  retryAnalysis,
  revealInFolder,
  revealSourcePath,
  saveDescription,
  saveSourceUrl,
  sectionOrder,
  sectionOrderChanged,
  sectionOrderStyle,
  setAnnotationFocus,
  setAnnotationListEl,
  setRating,
  single,
  tabs,
  tagInputEl,
  tagInputOpen,
  theme,
  toast,
  toggleInspectorSection,
  togglePinned,
  toggleRating,
  urlDraft,
  wallpaper
} = usePhotoInspector(props, emit)
</script>

<style scoped src="./photo-inspector.css"></style>

<template>
  <aside
    class="relative flex h-full w-[var(--shell-inspector-w)] shrink-0 flex-col border-l border-line-default bg-surface-1 animate-in slide-in-right duration-150"
  >
    <!-- Eagle：header 高 48px、内容右对齐、仅图钉（F8 高级模式=信息全展开，不改宽度） -->
    <header
      class="flex h-12 shrink-0 items-center justify-end gap-1 border-b border-line-default pr-2"
    >
      <button
        v-if="sectionOrderChanged"
        type="button"
        class="flex size-6 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg-primary"
        title="重置检查器区块顺序"
        @click="resetInspectorOrder"
      >
        ↺
      </button>
      <button
        v-if="single"
        type="button"
        class="flex size-6 items-center justify-center rounded-sm transition-colors hover:bg-surface-hover"
        :class="single.pinnedAt ? 'text-brand-500' : 'text-fg-muted hover:text-fg-primary'"
        :title="single.pinnedAt ? '取消置顶' : '置顶'"
        @click="togglePinned"
      >
        <AppIcon icon="ic-toolbar-pin" />
      </button>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto p-3">
      <!-- 单图：六轮对齐 Eagle 结构（预览/名称/注释/链接/标签/文件夹chip/基本信息/EXIF/导出；无快捷图标行） -->
      <template v-if="single">
        <!-- 预览区（Eagle：描边圆角容器 + 左上扩展名徽标，无底色衬垫） -->
        <div
          class="relative mb-3 flex h-40 w-full items-center justify-center overflow-hidden rounded-lg border border-line-default"
        >
          <span
            v-if="kindBadge"
            class="absolute left-0 top-0 z-10 rounded-br-md rounded-tl-lg bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white"
          >
            {{ kindBadge }}
          </span>
          <img
            v-if="isImageAsset(single)"
            :src="`thumb://1024/${single.id}`"
            class="max-h-full max-w-full object-contain"
            alt=""
          />
          <video
            v-else-if="isVideoAsset(single)"
            :src="mediaUrl('video', single.filePath)"
            class="max-h-full max-w-full object-contain"
            muted
            controls
          />
          <div v-else class="size-full">
            <AssetThumb :photo="single" />
          </div>
        </div>

        <!-- 十五轮 B4：主色板色点行（Eagle：描边胶囊容器内多色点） -->
        <div v-if="paletteColors.length > 0" class="mb-3 flex justify-center" title="主色板">
          <div class="flex items-center gap-2 rounded-full border border-line-default px-3 py-1.5">
            <span
              v-for="(c, i) in paletteColors"
              :key="`${c}-${i}`"
              class="size-4 rounded-full border border-black/10 shadow-sm"
              :style="{ backgroundColor: c }"
            />
          </div>
        </div>

        <!-- 名称就地编辑（Eagle：内嵌深底圆角输入框，实测高 32px） -->
        <input
          v-model="nameDraft"
          type="text"
          aria-label="名称"
          class="h-8 w-full rounded-[10px] border border-transparent bg-surface-hover px-3 text-sm font-medium text-fg-primary focus:outline-none focus:border-brand-500 dark:bg-surface-0"
          @keyup.enter="commitName"
          @blur="commitName"
        />

        <!-- 注释（Eagle：单行 32px 输入框） -->
        <textarea
          v-model="descDraft"
          rows="1"
          placeholder="添加注释"
          class="mt-2 h-8 w-full resize-none rounded-[10px] border border-transparent bg-surface-hover px-3 py-[6px] text-xs leading-[18px] text-fg-primary placeholder:text-fg-muted focus:outline-none focus:border-brand-500 dark:bg-surface-0"
          @blur="saveDescription"
        />

        <!-- 六轮：来源链接（Eagle 检查器 http:// 输入框，高 32px） -->
        <input
          v-model="urlDraft"
          type="text"
          placeholder="http://"
          spellcheck="false"
          class="mt-2 h-8 w-full rounded-[10px] border border-transparent bg-surface-hover px-3 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none focus:border-brand-500 dark:bg-surface-0"
          @keyup.enter="saveSourceUrl"
          @blur="saveSourceUrl"
        />

        <PhotoInspectorAnnotations
          :annotations="annotations"
          :annotation-error="annotationError"
          :annotation-stamp="annotationStamp"
          :add-annotation="addAnnotation"
          :remove-annotation="removeAnnotation"
          :export-annotations="exportAnnotations"
          :set-list-el="setAnnotationListEl"
          v-model:annotation-draft="annotationDraft"
        />

        <!-- leaf:// 深链：贴进笔记/终端，点了就回到这条素材 -->
        <div class="mt-2 flex items-center gap-2">
          <span
            class="min-w-0 flex-1 truncate rounded-[10px] bg-surface-hover px-3 py-1.5 font-mono text-[11px] text-fg-secondary"
            :title="deepLink"
            >{{ deepLink }}</span
          >
          <button
            type="button"
            class="shrink-0 text-[11px] text-fg-brand hover:underline"
            @click="copyDeepLink"
          >
            复制
          </button>
        </div>

        <!-- 标签（Eagle：分隔线 + 「＋ 添加标签」按钮） -->
        <div class="mt-3 border-t border-line-default pt-3">
          <p class="mb-2 text-xs text-fg-tertiary">标签</p>
          <div class="mb-2 flex flex-wrap gap-1">
            <span
              v-for="t in single.tags"
              :key="t"
              class="group flex items-center gap-1 rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] text-brand-600 dark:text-brand-400"
            >
              {{ t }}
              <button class="hover:text-danger" @click="removeSingleTag(t)">
                <AppIcon icon="ic-modal-close" :size="11" />
              </button>
            </span>
          </div>
          <input
            v-if="tagInputOpen"
            ref="tagInputEl"
            v-model="newSingleTag"
            type="text"
            placeholder="输入标签，回车添加"
            class="h-8 w-full rounded-[10px] border border-line-default bg-surface-hover px-3 text-xs text-fg-primary focus:outline-none focus:border-brand-500"
            @keyup.enter="addSingleTag"
            @blur="tagInputOpen = false"
          />
          <button
            v-else
            type="button"
            class="flex h-8 w-full items-center justify-center gap-1.5 rounded-[10px] bg-surface-2 text-xs text-fg-primary transition-colors duration-fast hover:bg-surface-3"
            @click="tagInputOpen = true"
          >
            <AppIcon icon="ic-inspector-add-label" />
            添加标签
          </button>
        </div>

        <!-- 六轮：文件夹 chip（Eagle：描边圆角 chip + ＋） -->
        <div class="mt-3 border-t border-line-default pt-3">
          <p class="mb-2 text-xs text-fg-tertiary">文件夹</p>
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              v-if="folderChain.length > 0"
              class="flex items-center gap-1.5 rounded-lg border border-line-strong px-2.5 py-1 text-xs text-fg-primary"
              :title="`位于 ${folderChain.map((f) => f.name).join(' / ')}`"
            >
              {{ folderChain[folderChain.length - 1].name }}
              <button
                type="button"
                class="text-fg-muted transition-colors hover:text-danger"
                title="移出文件夹"
                @click="removeFromFolder"
              >
                <AppIcon icon="ic-modal-close" :size="11" />
              </button>
            </span>
            <button
              v-if="single.folderId"
              type="button"
              class="flex items-center gap-0.5 rounded-sm px-1 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg-primary"
              title="前往所属文件夹"
              @click="$emit('open-folder', single.folderId)"
            >
              <AppIcon icon="ic-arrow-right" :size="12" />
            </button>
            <!-- 十五轮 B8：未归类时也显示 ＋（Eagle 文件夹区块常驻添加钮） -->
            <button
              v-if="!single.folderId"
              type="button"
              class="flex items-center justify-center rounded-sm px-1.5 py-0.5 text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg-primary"
              title="添加至文件夹"
              @click="emit('add-to-folder')"
            >
              <AppIcon icon="ic-inspector-add-label" />
            </button>
          </div>
        </div>

        <!-- G-12：以下可折叠区块支持拖拽排序；order 由 localStorage 记忆 -->
        <div class="inspector-sortable">
          <!-- 基本信息（Eagle：label + 值列左对齐两栏；评分为首行小星星） -->
          <div
            class="mt-3 border-t border-line-default pt-3"
            :style="sectionOrderStyle('info')"
            @dragover.prevent
            @drop.prevent="onSectionDrop('info')"
          >
            <div class="mb-2 flex items-center gap-1">
              <span
                class="inspector-drag"
                draggable="true"
                title="拖动调整区块顺序"
                aria-label="拖动调整基本信息区块顺序"
                @dragstart="onSectionDragStart('info', $event)"
                @dragend="draggedSection = null"
                >⠿</span
              >
              <button
                type="button"
                class="flex flex-1 items-center justify-between text-xs text-fg-tertiary hover:text-fg-secondary"
                @click="toggleInspectorSection('info')"
              >
                <span>基本信息</span>
                <span class="text-[10px]">{{ inspectorCollapsed.info ? '▸' : '▾' }}</span>
              </button>
            </div>
            <!-- F11 收尾：原文件丢失警示 + 就地重新定位 -->
            <div
              v-if="single.missingAt"
              class="mb-2.5 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5"
            >
              <span class="flex-1 text-[11px] text-amber-600 dark:text-amber-400">
                原文件丢失（路径不可访问）
              </span>
              <button
                type="button"
                class="shrink-0 text-[11px] text-fg-brand hover:underline"
                @click="relinkFromInspector"
              >
                重新定位…
              </button>
            </div>
            <dl
              v-show="!inspectorCollapsed.info"
              class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-[7px] text-xs"
            >
              <div class="contents">
                <dt class="text-fg-tertiary">评分</dt>
                <dd class="flex items-center gap-0.5">
                  <button
                    v-for="r in 5"
                    :key="r"
                    type="button"
                    class="text-[13px] leading-none transition-colors"
                    :class="
                      r <= single.rating ? 'text-amber-400' : 'text-fg-muted hover:text-amber-300'
                    "
                    :aria-label="`评 ${r} 星`"
                    @click="toggleRating(r)"
                  >
                    ★
                  </button>
                </dd>
              </div>
              <div v-if="single.width || single.height" class="contents">
                <dt class="text-fg-tertiary">尺寸</dt>
                <dd class="text-fg-secondary">
                  {{ single.width || '—' }} × {{ single.height || '—' }}
                </dd>
              </div>
              <div class="contents">
                <dt class="text-fg-tertiary">文件大小</dt>
                <dd class="text-fg-secondary">{{ fmtSize(single.fileSize) }}</dd>
              </div>
              <div class="contents">
                <dt class="text-fg-tertiary">格式</dt>
                <dd class="text-fg-secondary">{{ extLabel(single) }}</dd>
              </div>
              <div v-if="isDurationAsset(single)" class="contents">
                <dt class="text-fg-tertiary">时长</dt>
                <dd class="text-fg-secondary">{{ fmtDuration(single.durationMs) }}</dd>
              </div>
              <!-- 节拍是估的（迁移 024：能量包络自相关，只看前 120 秒），所以带"≈"并在
                 title 里交代算法边界 —— 慢歌常被读成两倍速，无节拍感的音频干脆没有这行 -->
              <div v-if="isAudioAsset(single) && single.bpm" class="contents">
                <dt class="text-fg-tertiary">节拍</dt>
                <dd
                  class="text-fg-secondary"
                  title="按前 120 秒的能量包络起拍算出的估计值；慢速素材可能给出两倍速"
                >
                  ≈ {{ Math.round(single.bpm) }} BPM
                </dd>
              </div>
              <div class="contents">
                <dt class="text-fg-tertiary">添加日期</dt>
                <dd class="text-fg-secondary">{{ fmtDate(single.importedAt, expanded) }}</dd>
              </div>
              <div class="contents">
                <dt class="text-fg-tertiary">创建日期</dt>
                <dd class="text-fg-secondary">
                  {{ fmtDate(single.fsCreatedAt ?? single.createdAt, expanded) }}
                </dd>
              </div>
              <div class="contents">
                <dt class="text-fg-tertiary">修改日期</dt>
                <dd class="text-fg-secondary">
                  {{ fmtDate(single.fsModifiedAt ?? single.modifiedAt, expanded) }}
                </dd>
              </div>
              <div v-for="row in advancedRows" :key="row.label" class="contents">
                <dt class="shrink-0 text-fg-tertiary">{{ row.label }}</dt>
                <dd
                  class="flex min-w-0 items-start gap-2 break-all select-text text-fg-secondary"
                  :title="row.value"
                  data-inspector-advanced-row
                >
                  <span class="min-w-0 flex-1">{{ row.value }}</span>
                  <button
                    v-if="row.reveal"
                    type="button"
                    class="shrink-0 text-[11px] text-fg-brand hover:underline"
                    @click="revealSourcePath(row.value)"
                  >
                    显示
                  </button>
                </dd>
              </div>
            </dl>
          </div>

          <!-- EXIF 有数据时并入基本信息展示（Eagle 检查器无独立 EXIF 区） -->
          <div
            v-if="hasExif"
            class="mt-3 border-t border-line-default pt-3"
            :style="sectionOrderStyle('exif')"
            @dragover.prevent
            @drop.prevent="onSectionDrop('exif')"
          >
            <div class="mb-2 flex items-center gap-1">
              <span
                class="inspector-drag"
                draggable="true"
                title="拖动调整区块顺序"
                aria-label="拖动调整 EXIF 区块顺序"
                @dragstart="onSectionDragStart('exif', $event)"
                @dragend="draggedSection = null"
                >⠿</span
              >
              <button
                type="button"
                class="flex flex-1 items-center justify-between text-xs text-fg-tertiary hover:text-fg-secondary"
                @click="toggleInspectorSection('exif')"
              >
                <span>EXIF</span>
                <span class="text-[10px]">{{ inspectorCollapsed.exif ? '▸' : '▾' }}</span>
              </button>
            </div>
            <dl
              v-show="!inspectorCollapsed.exif"
              class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-[7px] text-xs"
            >
              <div v-for="row in exifRows" :key="row.label" class="contents">
                <dt class="shrink-0 text-fg-tertiary">{{ row.label }}</dt>
                <dd
                  class="text-fg-secondary"
                  :class="expanded ? 'break-all' : 'truncate'"
                  :title="row.value"
                >
                  {{ row.value }}
                </dd>
              </div>
            </dl>

            <!-- 阶段 4.2：迷你地图（带 GPS 时），点击跳地图视图 -->
            <div v-if="hasGps && !inspectorCollapsed.exif" class="mt-2">
              <div class="relative h-28 overflow-hidden rounded-md border border-line-default">
                <div ref="miniMapEl" class="absolute inset-0" />
                <button
                  type="button"
                  class="absolute inset-0 flex items-end bg-gradient-to-t from-black/50 to-transparent p-1.5 text-left text-[10px] text-white"
                  title="在地图视图中查看"
                  @click="openInMapView"
                >
                  <span class="truncate">{{ cityLabel || '在地图中查看' }}</span>
                </button>
              </div>
              <p class="mt-1 text-[10px] text-fg-tertiary">© OpenStreetMap © CARTO</p>
            </div>
          </div>

          <!-- F12：OCR 图片文字（识别完成后展示；可复制） -->
          <div
            v-if="single.ocrText"
            class="mt-3 border-t border-line-default pt-3"
            :style="sectionOrderStyle('ocr')"
            @dragover.prevent
            @drop.prevent="onSectionDrop('ocr')"
          >
            <div class="mb-1 flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-1">
                <span
                  class="inspector-drag"
                  draggable="true"
                  title="拖动调整区块顺序"
                  aria-label="拖动调整图片文字区块顺序"
                  @dragstart="onSectionDragStart('ocr', $event)"
                  @dragend="draggedSection = null"
                  >⠿</span
                >
                <button
                  type="button"
                  class="flex items-center gap-1.5 text-xs font-medium text-fg-secondary hover:text-fg-primary"
                  @click="toggleInspectorSection('ocr')"
                >
                  <span class="text-[10px]">{{ inspectorCollapsed.ocr ? '▸' : '▾' }}</span>
                  <span>图片文字</span>
                </button>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span
                  v-if="single.ocrConfidence !== undefined"
                  class="text-[10px]"
                  :class="single.ocrConfidence < ocrThreshold ? 'text-warning' : 'text-fg-muted'"
                  :title="`OCR 置信度 ${single.ocrConfidence}%（设置页阈值 ${ocrThreshold}%）`"
                >
                  {{ single.ocrConfidence }}%{{
                    single.ocrConfidence < ocrThreshold ? ' · 建议核对' : ''
                  }}
                </span>
                <button
                  type="button"
                  class="shrink-0 text-[11px] text-fg-brand hover:underline"
                  @click="copyOcrText"
                >
                  复制
                </button>
              </div>
            </div>
            <p
              v-show="!inspectorCollapsed.ocr"
              class="overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-fg-secondary"
              :class="expanded ? 'max-h-72' : 'max-h-32'"
            >
              {{ single.ocrText }}
            </p>
          </div>

          <!-- 文档正文（officeparser 抽取完成后展示；与「图片文字」分列，语义不同） -->
          <div
            v-if="single.docText"
            class="mt-3 border-t border-line-default pt-3"
            :style="sectionOrderStyle('docText')"
            @dragover.prevent
            @drop.prevent="onSectionDrop('docText')"
          >
            <div class="mb-1 flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-1">
                <span
                  class="inspector-drag"
                  draggable="true"
                  title="拖动调整区块顺序"
                  aria-label="拖动调整文档正文区块顺序"
                  @dragstart="onSectionDragStart('docText', $event)"
                  @dragend="draggedSection = null"
                  >⠿</span
                >
                <button
                  type="button"
                  class="flex items-center gap-1.5 text-xs font-medium text-fg-secondary hover:text-fg-primary"
                  @click="toggleInspectorSection('docText')"
                >
                  <span class="text-[10px]">{{ inspectorCollapsed.docText ? '▸' : '▾' }}</span>
                  <span>文档正文</span>
                </button>
              </div>
              <button
                type="button"
                class="shrink-0 text-[11px] text-fg-brand hover:underline"
                @click="copyDocText"
              >
                复制
              </button>
            </div>
            <p
              v-show="!inspectorCollapsed.docText"
              class="overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-fg-secondary"
              :class="expanded ? 'max-h-72' : 'max-h-32'"
            >
              {{ single.docText }}
            </p>
          </div>

          <!-- E-10：分析流水线状态（失败可重试/忽略，不必整库重跑） -->
          <div
            v-if="analysisRows.length"
            class="mt-3 border-t border-line-default pt-3"
            :style="sectionOrderStyle('analysis')"
            @dragover.prevent
            @drop.prevent="onSectionDrop('analysis')"
          >
            <div class="mb-1 flex items-center gap-1">
              <span
                class="inspector-drag"
                draggable="true"
                title="拖动调整区块顺序"
                aria-label="拖动调整分析状态区块顺序"
                @dragstart="onSectionDragStart('analysis', $event)"
                @dragend="draggedSection = null"
                >⠿</span
              >
              <button
                type="button"
                class="flex items-center gap-1.5 text-xs font-medium text-fg-secondary hover:text-fg-primary"
                @click="toggleInspectorSection('analysis')"
              >
                <span class="text-[10px]">{{ inspectorCollapsed.analysis ? '▸' : '▾' }}</span>
                <span>分析状态</span>
              </button>
            </div>
            <div v-show="!inspectorCollapsed.analysis" class="flex flex-col gap-1.5">
              <div
                v-for="row in analysisRows"
                :key="row.stage"
                class="rounded-sm border border-line-default px-2 py-1.5"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] text-fg-secondary">{{ row.label }}</span>
                  <span class="text-[11px]" :class="analysisStateClass(row.state)">
                    {{ ANALYSIS_STATE_LABELS[row.state] }}
                  </span>
                </div>
                <p
                  v-if="row.error"
                  class="mt-0.5 break-words text-[10px] leading-4 text-danger"
                  :title="row.error"
                >
                  {{ row.error }}
                </p>
                <div
                  v-if="row.state === 'failed' || row.state === 'ignored'"
                  class="mt-1 flex items-center gap-2"
                >
                  <button
                    type="button"
                    class="text-[11px] text-fg-brand hover:underline disabled:opacity-50"
                    :disabled="analysisBusy[row.stage]"
                    @click="retryAnalysis(row.stage)"
                  >
                    重试
                  </button>
                  <button
                    v-if="row.state === 'failed'"
                    type="button"
                    class="text-[11px] text-fg-tertiary hover:text-fg-secondary disabled:opacity-50"
                    :disabled="analysisBusy[row.stage]"
                    @click="ignoreAnalysis(row.stage)"
                  >
                    忽略
                  </button>
                </div>
              </div>
            </div>
          </div>

          <PhotoInspectorPlugins
            v-if="inspectorPlugins.length > 0"
            :inspector-plugins="inspectorPlugins"
            :plugin-payload="pluginPayload"
            :order-style="sectionOrderStyle('plugin')"
            :on-drag-start="(e: DragEvent) => onSectionDragStart('plugin', e)"
            :on-drag-end="() => (draggedSection = null)"
            :on-drop="() => onSectionDrop('plugin')"
          />
        </div>
      </template>

      <PhotoInspectorBatchEditor
        v-else-if="isBatch"
        :photos-count="photos.length"
        :apply-batch-rating="applyBatchRating"
        :apply-batch-tag="applyBatchTag"
        :apply-batch-description="applyBatchDescription"
        v-model:batch-rating="batchRating"
        v-model:new-batch-tag="newBatchTag"
        v-model:batch-desc="batchDesc"
      />

      <p v-else class="text-[11px] text-fg-muted">未选中素材。</p>
    </div>

    <PhotoInspectorFooter
      :single="!!single"
      :photos-count="photos.length"
      :can-set-wallpaper="canSetWallpaper"
      :can-edit-image="canEditImage"
      :editing="editing"
      :pick-wallpaper="pickWallpaper"
      :pick-image-edit="pickImageEdit"
      :export-single="exportSingle"
      :reveal-in-folder="revealInFolder"
      :copy-files="copyFiles"
      :rename-batch="renameBatch"
      :open-help="openHelp"
    />
  </aside>
</template>
