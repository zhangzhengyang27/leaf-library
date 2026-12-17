<script setup lang="ts">
import { reactive } from 'vue'
import CropThumbnailModal from './CropThumbnailModal.vue'
import PhotoPreviewToolbar from './PhotoPreviewToolbar.vue'
import PhotoPreviewExternalPanel from './PhotoPreviewExternalPanel.vue'
import PhotoPreviewMediaViews from './PhotoPreviewMediaViews.vue'
import type { Photo } from '../../../types/photo'
import { usePhotoPreview } from './usePhotoPreview'

const props = withDefaults(
  defineProps<{
    photo: Photo | null
    photos: Photo[]
    /** R5 黑白预览（Eagle ⌘G）：对预览媒体应用灰度滤镜 */
    grayscale?: boolean
    /** 十八轮 P3：简报模式（Eagle F5）——隐藏全部 UI，纯图片全屏展示+自动幻灯片 */
    briefMode?: boolean
    /** 右键「播放音频」打开预览后自动开始播放 */
    autoplayAudio?: boolean
  }>(),
  { grayscale: false, briefMode: false, autoplayAudio: false }
)

const emit = defineEmits<{
  close: []
  previous: []
  next: []
  restart: []
  'toggle-favorite': [photoId: string]
  'set-rating': [photoId: string, rating: number]
  'set-description': [photoId: string, description: string]
  'add-tag': [photoId: string, tag: string]
  'remove-tag': [photoId: string, tag: string]
  'find-similar': [photoId: string]
  renamed: [photoId: string]
  delete: [photoId: string]
  refresh: []
}>()

const api = usePhotoPreview(props, emit)
const {
  CHROME_IDLE_MS,
  FONT_SAMPLE_PRESETS,
  FONT_WEIGHTS,
  MAX_UPSCALE,
  MAX_USER_ZOOM,
  MIN_USER_ZOOM,
  PLACEHOLDER_SVG,
  PLAYBACK_RATES,
  VIDEO_AB_AUTO_LOOP_SEC,
  actions,
  aiMetaBusy,
  aiMetaError,
  annotationMode,
  annotationOverlayRef,
  annotations,
  applyCropThumbnail,
  audioAtMsAnnotations,
  audioDurationSec,
  audioNoteBusy,
  audioNoteDraft,
  audioNoteInputRef,
  audioNoteOpen,
  audioPlayerRef,
  bookmarkOfflineOpen,
  bookmarkTitle,
  bumpChrome,
  canInlinePlay,
  canPan,
  chooseCustomThumbnail,
  chromeHideTimer,
  chromePinned,
  chromeVisible,
  cityLabel,
  clampPan,
  clearCustomThumbnail,
  clearVideoLoop,
  closePdf,
  commitAudioNote,
  commitDescription,
  commitVideoNote,
  compareCandidates,
  compareId,
  compareMode,
  compareOn,
  compareOpacity,
  comparePhoto,
  compareUrl,
  cropBusy,
  cropOpen,
  currentIndex,
  currentVideoTime,
  cycleCompare,
  cyclePlaybackRate,
  descriptionDraft,
  detectVideoScenes,
  displayScale,
  externalBusy,
  externalBusyId,
  externalEditors,
  externalMsg,
  externalOpen,
  fileExt,
  fitScale,
  fmtZipSize,
  fontAxes,
  fontAxisValues,
  fontInstalled,
  fontPreviewStyle,
  fontRealName,
  fontSampleFullStyle,
  fontSampleSize,
  fontSampleText,
  fontWeight,
  formatDate,
  formatFileSize,
  formatPlugin,
  formatVideoTime,
  frameStepLabel,
  fullResRequested,
  getImageUrl,
  glyphChars,
  glyphGridOpen,
  glyphMissingCount,
  glyphMissingSet,
  glyphScanError,
  glyphScanning,
  goZipUp,
  gotoPdfMatch,
  gotoPdfPage,
  handleAddTag,
  handleAiMeta,
  handleDelete,
  handleImageError,
  handleNext,
  handlePrevious,
  handleSetWallpaper,
  hasExif,
  hasNext,
  hasPrevious,
  hasTextSignal,
  hideChrome,
  hoverRating,
  htmlPreviewContent,
  imgFailed,
  imgStyle,
  installFont,
  isActualSize,
  isAudio,
  isBookmark,
  isFit,
  isFontAsset,
  isGenericFile,
  isHtmlDoc,
  isMarkdown,
  isOfficeAsset,
  isPdf,
  isRasterImage,
  isTextAsset,
  isTypingInChrome,
  isVideo,
  isVideoInline,
  isZip,
  loadAnnotations,
  loadSuggestions,
  loadVideoShots,
  mediaUrl,
  metaLine,
  metaOpen,
  nat,
  naturalKnown,
  newTag,
  onImgLoad,
  onKeydown,
  onMorePick,
  onPanStart,
  onPreviewMouseMove,
  onSlideshowMusicPicked,
  onStageWheel,
  onVideoMeta,
  onVideoTime,
  onZipEntry,
  open,
  openAudioNoteEditor,
  openBookmarkUrl,
  openMoreMenu,
  openPdf,
  openSlideshowMenu,
  openVideoNoteEditor,
  openWallpaperMenu,
  openWithSystemApp,
  oversizeImage,
  pan,
  panning,
  pdfCanvas,
  pdfError,
  pdfLoading,
  pdfMatchIndex,
  pdfMatches,
  pdfNeedPassword,
  pdfPage,
  pdfPageCount,
  pdfPageText,
  pdfPassword,
  pdfPasswordError,
  pdfQuery,
  pdfSearched,
  pdfShowText,
  pinChrome,
  playbackRate,
  playbackRateLabel,
  previewFailureReason,
  previewRoot,
  previewSrc,
  promptRename,
  refreshVideoDuration,
  renderedCode,
  renderedMarkdown,
  resetFontAxes,
  resetFontSample,
  resetView,
  retryFailedThumb,
  runExternal,
  searchPdf,
  seekAudioToMs,
  seekVideoToMs,
  setUserZoom,
  setVideoLoopEnd,
  setVideoLoopStart,
  shortcutHint,
  slideInterval,
  slideshow,
  slideshowMusicInput,
  slideshowMusicUrl,
  stageEl,
  stageImgRef,
  stageObserver,
  stageSize,
  startSlideshow,
  stepFrame,
  stopSlideshow,
  submitPdfPassword,
  subtitleTracks,
  tagSuggestions,
  textContent,
  textPreview,
  textTooLarge,
  thumbFallback,
  toggleActualSize,
  toggleCompare,
  toggleExternalEditors,
  toggleGlyphGrid,
  toggleSlideshow,
  toggleVideoPlay,
  usePhotoPreviewBookmarkState,
  usePhotoPreviewTextState,
  userZoom,
  videoAbEnabled,
  videoAbLoop,
  videoAbSpan,
  videoAtMsAnnotations,
  videoDurationSec,
  videoLoopEnd,
  videoLoopStart,
  videoNoteBusy,
  videoNoteDraft,
  videoNoteInputRef,
  videoNoteOpen,
  videoRef,
  videoShots,
  videoShotsBusy,
  videoShotsError,
  wallpaper,
  zipBreadcrumb,
  zipChain,
  zipEntries,
  zipMsg,
  zipPreview,
  zipSelected,
  zoomBy,
  zoomToActualSize,
  zoomToFit
} = api

const ctx = reactive({
  ...api,
  props,
  emit,
  get photo() {
    return props.photo as Photo
  },
  get photos() {
    return props.photos
  },
  get grayscale() {
    return props.grayscale ?? false
  },
  get briefMode() {
    return props.briefMode ?? false
  },
  get autoplayAudio() {
    return props.autoplayAudio ?? false
  }
})
</script>

<style scoped src="./photo-preview.css"></style>

<template>
  <div
    v-if="photo"
    ref="previewRoot"
    class="photo-preview fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-5"
    @click.self="$emit('close')"
    @mousemove="onPreviewMouseMove"
  >
    <audio
      v-if="slideshow && slideshowMusicUrl"
      :src="slideshowMusicUrl"
      loop
      autoplay
      class="hidden"
    />
    <input
      ref="slideshowMusicInput"
      type="file"
      accept="audio/*"
      class="hidden"
      @change="onSlideshowMusicPicked"
    />
    <div class="max-w-7xl w-full h-full flex flex-col">
      <PhotoPreviewToolbar :ctx="ctx" />

      <PhotoPreviewExternalPanel :ctx="ctx" />

      <!-- 图片显示区域 -->
      <div class="flex-1 flex flex-col items-center justify-center overflow-hidden gap-2">
        <PhotoPreviewMediaViews :ctx="ctx" />
      </div>

      <!-- 底部：默认只两行（注释 / 标签 + 一行元数据），完整元数据与 EXIF 收在「详情」之后。
           预览是看图的地方，不该再占三成窗口高度当第二块检查器 -->
      <div
        v-if="!briefMode"
        class="shrink-0 pt-2 text-white transition-opacity duration-300"
        :class="chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
        @mouseenter="pinChrome(true)"
        @mouseleave="pinChrome(false)"
      >
        <div
          v-if="metaOpen"
          class="mb-2 max-h-[38%] overflow-y-auto rounded-lg border border-white/10 bg-white/[0.06] p-3"
        >
          <div class="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
            <div class="flex gap-2">
              <span class="shrink-0 text-white/40">文件名</span>
              <span class="truncate" :title="photo.fileName">{{ photo.fileName }}</span>
            </div>
            <div class="flex gap-2">
              <span class="shrink-0 text-white/40">文件大小</span>
              <span>{{ formatFileSize(photo.fileSize) }}</span>
            </div>
            <div v-if="photo.width && photo.height" class="flex gap-2">
              <span class="shrink-0 text-white/40">尺寸</span>
              <span>{{ photo.width }} × {{ photo.height }}</span>
            </div>
            <div class="flex gap-2">
              <span class="shrink-0 text-white/40">
                {{ photo.takenAt ? '拍摄时间' : '文件时间' }}
              </span>
              <span>{{ formatDate(photo.takenAt ?? photo.createdAt) }}</span>
            </div>
          </div>

          <div class="mt-2.5 border-t border-white/10 pt-2">
            <p class="mb-1.5 text-[11px] text-white/40">EXIF</p>
            <div v-if="hasExif" class="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <div v-if="photo.cameraModel">
                <span class="text-white/40">相机 </span>{{ photo.cameraModel }}
              </div>
              <div v-if="photo.lensModel">
                <span class="text-white/40">镜头 </span>{{ photo.lensModel }}
              </div>
              <div v-if="photo.iso"><span class="text-white/40">ISO </span>{{ photo.iso }}</div>
              <div v-if="photo.aperture">
                <span class="text-white/40">光圈 </span>f/{{ photo.aperture }}
              </div>
              <div v-if="photo.shutter">
                <span class="text-white/40">快门 </span>{{ photo.shutter }}
              </div>
              <div v-if="photo.focalLength">
                <span class="text-white/40">焦距 </span>{{ photo.focalLength }}mm
              </div>
              <div v-if="photo.latitude != null && photo.longitude != null">
                <span class="text-white/40">GPS </span>{{ photo.latitude.toFixed(4) }},
                {{ photo.longitude.toFixed(4) }}
              </div>
              <div v-if="cityLabel">
                <span class="text-white/40">位置 </span>{{ cityLabel }}
                <span class="text-[10px] text-white/30">© OpenStreetMap</span>
              </div>
            </div>
            <p v-else class="text-[11px] text-white/35">
              {{
                photo.thumbStatus === 0
                  ? '元数据处理中，EXIF 稍后自动出现在这里。'
                  : '未检测到 EXIF 信息（截图/网络图片通常没有）。'
              }}
            </p>
          </div>
        </div>

        <!-- 注释：单行就地输入，随内容自增高 -->
        <div class="flex items-start gap-2">
          <textarea
            v-model="descriptionDraft"
            rows="1"
            class="pv-note min-w-0 flex-1 rounded-md bg-transparent px-2 py-1.5 text-sm text-white/90 placeholder-white/30 outline-none transition-colors hover:bg-white/[0.06] focus:bg-white/10"
            placeholder="添加注释（搜索时可用）"
            @blur="commitDescription"
          ></textarea>
          <!-- 只给有文字信号的素材（正文 / OCR / 纯文本文件）：
               DeepSeek 没有视觉输入，对着无文字的图只能瞎猜，就不摆按钮 -->
          <button
            v-if="hasTextSignal"
            type="button"
            class="shrink-0 rounded-md px-2 py-1.5 text-xs text-white/50 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            :disabled="aiMetaBusy"
            title="依据素材已有文字生成摘要与标签建议"
            @click="handleAiMeta"
          >
            {{ aiMetaBusy ? '生成中…' : '✨ AI 摘要与标签' }}
          </button>
        </div>
        <p v-if="aiMetaError" class="mt-1 text-xs text-red-300">{{ aiMetaError }}</p>

        <!-- 标签 + 元数据一行：标签横向滚动，右侧元数据与「详情」永不被挤掉 -->
        <div class="mt-1 flex min-w-0 items-center gap-1.5">
          <div class="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            <span
              v-for="tag in photo.tags"
              :key="tag"
              class="flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/80"
            >
              {{ tag }}
              <button
                class="text-white/40 transition-colors hover:text-white"
                :aria-label="`移除标签 ${tag}`"
                @click="$emit('remove-tag', photo.id, tag)"
              >
                ×
              </button>
            </span>
            <input
              v-model="newTag"
              type="text"
              list="photo-tag-suggestions"
              placeholder="添加标签"
              class="h-6 w-28 shrink-0 rounded-md bg-white/10 px-2 text-[11px] text-white placeholder-white/30 outline-none focus:bg-white/15"
              @keyup.enter="handleAddTag"
            />
            <datalist id="photo-tag-suggestions">
              <option v-for="t in tagSuggestions" :key="t" :value="t" />
            </datalist>
            <button
              class="pv-icon pv-icon--sm"
              :disabled="!newTag.trim()"
              title="添加标签（回车）"
              @click="handleAddTag"
            >
              <AppIcon icon="ic-inspector-add-label" :size="12" />
            </button>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <span class="text-[11px] tabular-nums text-white/35">{{ metaLine }}</span>
            <button
              class="h-6 shrink-0 rounded px-1.5 text-[11px] transition-colors"
              :class="
                metaOpen
                  ? 'bg-white/15 text-white'
                  : 'text-white/40 hover:bg-white/10 hover:text-white/80'
              "
              :title="metaOpen ? '收起完整信息与 EXIF' : '展开完整信息与 EXIF'"
              @click="metaOpen = !metaOpen"
            >
              详情
            </button>
          </div>
        </div>
      </div>

      <!-- 左右边缘悬停浮现翻页键（Eagle 看图态）：外框淡出后仍能翻页；
         带内空白处 click.self 继续走「点背景关框」，不吞点击 -->
      <div
        v-if="!briefMode && hasPrevious"
        class="group absolute top-1/2 left-0 flex h-2/5 w-14 -translate-y-1/2 items-center justify-center sm:w-20"
        @click.self="$emit('close')"
      >
        <button class="pv-edge" title="上一张（←）" @click="handlePrevious">
          <AppIcon icon="ic-toolbar-prev" :size="18" />
        </button>
      </div>
      <div
        v-if="!briefMode && hasNext"
        class="group absolute top-1/2 right-0 flex h-2/5 w-14 -translate-y-1/2 items-center justify-center sm:w-20"
        @click.self="$emit('close')"
      >
        <button class="pv-edge" title="下一张（→）" @click="handleNext">
          <AppIcon icon="ic-toolbar-next" :size="18" />
        </button>
      </div>

      <!-- 简报模式控制栏（Eagle F5：底部半透明计数器+播放控制，鼠标静止自动隐藏） -->
      <div
        v-if="briefMode"
        class="pointer-events-none absolute bottom-0 left-0 right-0 flex items-center justify-center gap-4 bg-gradient-to-t from-black/70 to-transparent px-6 py-4 text-white transition-opacity duration-300"
        :class="chromeVisible ? 'opacity-100' : 'opacity-0'"
        @mouseenter="pinChrome(true)"
        @mouseleave="pinChrome(false)"
      >
        <button
          class="pointer-events-auto flex size-9 items-center justify-center rounded-full bg-white/15 text-lg transition-colors hover:bg-white/30"
          :disabled="!hasPrevious"
          title="上一张（←）"
          @click="handlePrevious"
        >
          ‹
        </button>
        <button
          class="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-white/20 text-xl transition-colors hover:bg-white/35"
          :title="slideshow ? '暂停（空格）' : '播放（空格）'"
          @click="toggleSlideshow"
        >
          {{ slideshow ? '⏸' : '▶' }}
        </button>
        <button
          class="pointer-events-auto flex size-9 items-center justify-center rounded-full bg-white/15 text-lg transition-colors hover:bg-white/30"
          :disabled="!hasNext"
          title="下一张（→）"
          @click="handleNext"
        >
          ›
        </button>
        <button
          class="pointer-events-auto flex size-9 items-center justify-center rounded-full bg-white/15 transition-colors hover:bg-white/30"
          title="幻灯片设置（间隔 / 循环 / 配乐 / 全屏）"
          @click="openSlideshowMenu"
        >
          <AppIcon icon="ic_cog" :size="15" />
        </button>
        <span class="pointer-events-auto ml-2 text-sm text-white/80">
          {{ currentIndex + 1 }} / {{ props.photos.length }}
        </span>
        <span class="pointer-events-auto ml-4 text-xs text-white/50">ESC 退出 · F5 切换简报</span>
      </div>
    </div>
  </div>
  <CropThumbnailModal
    v-if="photo"
    :open="cropOpen"
    :src="`thumb://1024/${photo.id}`"
    :busy="cropBusy"
    @close="cropOpen = false"
    @apply="applyCropThumbnail"
  />
</template>
