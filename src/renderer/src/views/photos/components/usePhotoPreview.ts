/**
 * PhotoPreview 逻辑层（从组件拆出）：导航/评分/收藏/重命名/标签、幻灯片与外部 AI 工具、
 * 视频/音频/字体/书签/ZIP/Office/文本/插件/PDF/图片缩放平移与标注、元数据面板。
 */
import { ref, computed, watch, nextTick, onMounted, onUnmounted, type UnwrapRef } from 'vue'
import { useToast } from '@composables/useToast'
import { useContextMenu } from '@composables/useContextMenu'
import { isPlayableVideoFile } from '@shared/assetTypes'
import {
  isAudioAsset as isAudioAssetOf,
  isBitmapImageAsset,
  isFontAsset as isFontAssetOf,
  isThumbableAsset
} from '@shared/assetVisuals'
import { hasAiWorthyText } from '@shared/ocrText'
// 标注消费端（M1 框选 / M2 时间点）：形状与校验单源在 @shared/annotations
import { normalizeAnnotationInput, type PhotoAnnotation } from '@shared/annotations'
import type { Photo } from '../../../types/photo'
import { useDialogs } from '../composables/useDialogs'
import { useVideoSubtitles } from '../composables/useVideoSubtitles'
import { FALLBACK_FPS, stepTime } from '../utils/videoFrame'
import { shouldDownsamplePreview } from '../utils/previewMemory'
import { usePhotoActions } from '../composables/usePhotoActions'
import { useWallpaper } from '../composables/useWallpaper'
import { encodeMediaPath } from '@renderer/utils/mediaPath'
import { usePhotoPreviewSlideshow } from './usePhotoPreviewSlideshow'
import { usePhotoPreviewPdf } from './usePhotoPreviewPdf'
import { usePhotoPreviewZip } from './usePhotoPreviewZip'
import { usePhotoPreviewFont } from './usePhotoPreviewFont'
import { usePhotoPreviewBookmark } from './usePhotoPreviewBookmark'
import { usePhotoPreviewText } from './usePhotoPreviewText'
import { usePhotoPreviewNav } from './usePhotoPreviewNav'
import { usePhotoPreviewVideo } from './usePhotoPreviewVideo'
import { usePhotoPreviewZoom } from './usePhotoPreviewZoom'
import { usePhotoPreviewTimeline } from './usePhotoPreviewTimeline'
import { usePhotoPreviewChrome } from './usePhotoPreviewChrome'
import { usePhotoPreviewAiMeta } from './usePhotoPreviewAiMeta'
import { usePhotoPreviewFileActions } from './usePhotoPreviewFileActions'
import { usePhotoPreviewCompare } from './usePhotoPreviewCompare'
import { usePhotoPreviewImageSource } from './usePhotoPreviewImageSource'
import { usePhotoPreviewMeta } from './usePhotoPreviewMeta'

export interface PhotoPreviewProps {
  photo: Photo | null
  photos: Photo[]
  grayscale?: boolean
  briefMode?: boolean
  autoplayAudio?: boolean
}

export interface PhotoPreviewEmit {
  (e: 'close'): void
  (e: 'previous'): void
  (e: 'next'): void
  (e: 'restart'): void
  (e: 'toggle-favorite', photoId: string): void
  (e: 'set-rating', photoId: string, rating: number): void
  (e: 'set-description', photoId: string, description: string): void
  (e: 'add-tag', photoId: string, tag: string): void
  (e: 'remove-tag', photoId: string, tag: string): void
  (e: 'find-similar', photoId: string): void
  (e: 'renamed', photoId: string): void
  (e: 'delete', photoId: string): void
  (e: 'refresh'): void
}

export function usePhotoPreview(
  props: PhotoPreviewProps & { grayscale: boolean; briefMode: boolean },
  emit: PhotoPreviewEmit
) {
  const actions = usePhotoActions()
  const wallpaper = useWallpaper()
  const { open: openMenuAt } = useContextMenu()

  const {
    isPdf,
    pdfCanvas,
    pdfLoading,
    pdfError,
    pdfPage,
    pdfPageCount,
    pdfNeedPassword,
    pdfPassword,
    pdfPasswordError,
    pdfQuery,
    pdfPageText,
    pdfShowText,
    pdfSearched,
    pdfMatches,
    pdfMatchIndex,
    searchPdf,
    gotoPdfMatch,
    submitPdfPassword,
    gotoPdfPage,
    openPdf,
    closePdf
  } = usePhotoPreviewPdf(props)

  const {
    newTag,
    hoverRating,
    metaOpen,
    descriptionDraft,
    tagSuggestions,
    promptRename,
    loadSuggestions,
    hasExif,
    currentIndex,
    hasPrevious,
    hasNext,
    handlePrevious,
    handleNext,
    handleAddTag
  } = usePhotoPreviewNav(props, emit)

  const compareOn = ref(false)
  const {
    slideshow,
    previewRoot,
    slideshowMusicInput,
    slideshowMusicUrl,
    slideInterval,
    startSlideshow,
    stopSlideshow,
    toggleSlideshow,
    openSlideshowMenu,
    onSlideshowMusicPicked
  } = usePhotoPreviewSlideshow({
    props,
    emit: (e) => {
      if (e === 'restart') emit('restart')
      else emit(e)
    },
    currentIndex,
    hasNext,
    handlePrevious,
    handleNext,
    compareOn,
    openMenuAt
  })

  // ── 外框静止淡出（十八轮 P3 简报控制栏的同一套计时，现覆盖普通预览）──

  onUnmounted(closePdf)

  const { hasTextSignal, aiMetaBusy, aiMetaError, handleAiMeta, commitDescription } =
    usePhotoPreviewAiMeta({ props, descriptionDraft, emit })

  // ---- 字体预览（三期 P3）：rawfile:// + FontFace 样张 ----

  const isFontAsset = computed(() => (props.photo ? isFontAssetOf(props.photo) : false))
  /** 不可预览类型的出口：交系统默认应用（与网格「双击文件」同语义） */
  const openWithSystemApp = (): void => {
    const path = props.photo?.filePath
    if (!path) return
    void window.api.system.openPath(path).then((ok) => {
      if (!ok) useToast().error('打开失败', { description: '文件不存在或已被移动' })
    })
  }
  const isAudio = computed(() => (props.photo ? isAudioAssetOf(props.photo) : false))

  // —— 六期：视频逐帧步进 / 倍速 ——
  const {
    isVideo,
    canInlinePlay,
    videoRef,
    videoShots,
    videoShotsBusy,
    videoShotsError,
    loadVideoShots,
    detectVideoScenes,
    audioPlayerRef,
    playbackRate,
    playbackRateLabel,
    stepFrame,
    frameStepLabel,
    isVideoInline,
    subtitleTracks,
    toggleVideoPlay,
    PLAYBACK_RATES,
    cyclePlaybackRate
  } = usePhotoPreviewVideo(props)

  const isGenericFile = computed(() => props.photo?.kind === 'file')
  /** 可自定义封面/回读 XMP 的素材（图片/视频），与右键菜单共用能力口径 */
  const isThumbable = computed(() => (props.photo ? isThumbableAsset(props.photo) : false))

  // —— F18：ZIP 内容浏览 ——

  // fileExt 必须先于 isZip 声明：下方 watch immediate 会在 setup 期间求值 isZip
  const fileExt = computed(() => {
    const name = props.photo?.fileName ?? ''
    const idx = name.lastIndexOf('.')
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : ''
  })

  // 归档判定走单一真源（此前是 'zip' 字面量，归档类也没进 assetTypes 白名单）

  const {
    isZip,
    zipEntries,
    zipSelected,
    zipPreview,
    zipMsg,
    zipChain,
    zipBreadcrumb,
    fmtZipSize,
    onZipEntry,
    goZipUp
  } = usePhotoPreviewZip(props)

  const usePhotoPreviewTextState = usePhotoPreviewText({ props, fileExt })
  const {
    isTextAsset,
    isMarkdown,
    isHtmlDoc,
    isOfficeAsset,
    textContent,
    textTooLarge,
    htmlPreviewContent,
    renderedMarkdown,
    renderedCode,
    textPreview,
    formatPlugin
  } = usePhotoPreviewTextState

  const usePhotoPreviewBookmarkState = usePhotoPreviewBookmark({ props, emit })
  const {
    isBookmark,
    bookmarkOfflineOpen,
    externalOpen,
    externalEditors,
    externalBusy,
    externalBusyId,
    externalMsg,
    toggleExternalEditors,
    runExternal,
    chooseCustomThumbnail,
    clearCustomThumbnail,
    cropOpen,
    cropBusy,
    applyCropThumbnail,
    bookmarkTitle,
    openBookmarkUrl
  } = usePhotoPreviewBookmarkState

  // —— 六期：反地理编码（城市标注，Nominatim + 缓存，失败静默） ——
  const cityLabel = ref('')
  watch(
    () => props.photo?.id,
    async () => {
      cityLabel.value = ''
      // 换照片后 <video> 因 :key 重建回到 1x，倍速标签需同步重置（审查发现）
      playbackRate.value = 1
      const p = props.photo
      // 合法坐标含 0（赤道/本初子午线），必须用 != null 而非真值判断（审查 B5）
      if (p?.latitude == null || p?.longitude == null) return
      const info = await window.api.photos.reverseGeocode(p.latitude, p.longitude).catch(() => null)
      if (info && props.photo?.id === p.id) cityLabel.value = info.city
    },
    { immediate: true }
  )
  /** 视频/音频播放地址（video:// 协议，protocols.ts 已注册） */
  const mediaUrl = computed(() => {
    if (!props.photo) return ''
    return `video://${encodeMediaPath(props.photo.filePath)}`
  })
  const {
    glyphGridOpen,
    glyphScanning,
    glyphScanError,
    glyphChars,
    glyphMissingCount,
    glyphMissingSet,
    toggleGlyphGrid,
    fontSampleFullStyle,
    fontRealName,
    fontAxes,
    fontAxisValues,
    fontInstalled,
    FONT_WEIGHTS,
    FONT_SAMPLE_PRESETS,
    fontSampleText,
    fontSampleSize,
    fontWeight,
    fontPreviewStyle,
    resetFontSample,
    resetFontAxes,
    installFont
  } = usePhotoPreviewFont({ props, isFontAsset })

  /** 主按钮：按屏自动适配并设置；▾：展开策略菜单（菜单顶部说明会裁掉多少） */
  const handleSetWallpaper = (): void => {
    if (!props.photo) return
    void wallpaper.set(props.photo)
  }

  const openWallpaperMenu = (x: number, y: number): void => {
    if (!props.photo) return
    void wallpaper.openMenu(props.photo, x, y)
  }

  /** PDF/AI/PSD/PSB/EPS 也归 kind='image'（要进缩略图与文档索引链路），但按位图设计的动作对它们无意义 */
  const isRasterImage = computed(() => (props.photo ? isBitmapImageAsset(props.photo) : false))

  const shortcutHint = computed((): string => {
    // 标注模式是左键语义完全不同的状态，提示直接换一套，免得还写着「翻页」误导
    if (annotationMode.value) {
      return '标注模式：拖拽圈注 · 点框改词 · 滚轮缩放 · Esc 退出'
    }
    if (isVideoInline.value) return '←→ 翻页 · ⇧←→ ±10 帧 · 空格 播放/暂停 · Esc 关闭'
    // 自然尺寸未知（SVG 无宽高 / 图未加载完）时不吹缩放能力
    const zoom = naturalKnown.value ? ' · 滚轮缩放 · 双击 100%' : ''
    return `←→ 翻页 · 空格/Esc 关闭 · F5 简报 · ⌘G 黑白${zoom}`
  })

  const { openMoreMenu, onMorePick, handleDelete } = usePhotoPreviewFileActions({
    props,
    emit,
    actions,
    isRasterImage,
    openMenuAt,
    handleSetWallpaper,
    openWallpaperMenu,
    promptRename,
    openWithSystemApp
  })

  const getImageUrl = (filePath: string): string => {
    // 使用 image:// 协议加载本地原图（预览场景需要全分辨率）
    // 逐段编码：# ? % 等不再被 Chromium 当 fragment/query 截断（审查 P2-32）
    return `image://${encodeMediaPath(filePath)}`
  }
  const {
    compareId,
    compareMode,
    compareOpacity,
    compareCandidates,
    comparePhoto,
    compareUrl,
    cycleCompare,
    toggleCompare
  } = usePhotoPreviewCompare({ props, compareOn, isRasterImage, getImageUrl })

  const {
    PLACEHOLDER_SVG,
    imgFailed,
    thumbFallback,
    fullResRequested,
    oversizeImage,
    previewSrc,
    handleImageError,
    previewFailureReason,
    retryFailedThumb
  } = usePhotoPreviewImageSource({ props, isRasterImage, fileExt, getImageUrl })

  watch(
    () => props.photo?.id,
    () => {
      imgFailed.value = false
      thumbFallback.value = false
      fullResRequested.value = false
      nat.value = { w: 0, h: 0 }
      resetView()
    }
  )

  // —— 图片缩放与平移 ——
  // 基准是「适应窗口」：小图允许放大铺满（上限 MAX_UPSCALE，再大就糊成一片），
  // 大图按 contain 缩小；userZoom 在此基准上叠乘，1 = 适应。
  const {
    MAX_UPSCALE,
    MIN_USER_ZOOM,
    MAX_USER_ZOOM,
    stageEl,
    nat,
    stageSize,
    userZoom,
    pan,
    panning,
    naturalKnown,
    fitScale,
    displayScale,
    isFit,
    isActualSize,
    canPan,
    imgStyle,
    clampPan,
    resetView,
    setUserZoom,
    onStageWheel,
    zoomBy,
    zoomToFit,
    zoomToActualSize,
    toggleActualSize,
    onImgLoad,
    onPanStart,
    stageObserver
  } = usePhotoPreviewZoom({ isAnnotationMode: () => annotationMode.value })

  // —— P1 标注消费端：M1 框选（rect） / M2 时间点笔记（atMs） ——
  // 列表加载/刷新收在 PhotoPreview（照检查器范式 watch photoId 重载），
  // overlay 与刻度条的增删改直接调 window.api 后 emit/调用 loadAnnotations 回流。

  /** 预览底图元素：overlay 贴位与换算都以它的 getBoundingClientRect 为准 */
  const stageImgRef = ref<HTMLImageElement | null>(null)

  const annotationMode = ref(false)
  const annotations = ref<PhotoAnnotation[]>([])
  const annotationOverlayRef = ref<{ cancelEditorIfOpen: () => boolean } | null>(null)

  async function loadAnnotations(): Promise<void> {
    const id = props.photo?.id
    if (!id) {
      annotations.value = []
      return
    }
    try {
      const items = await window.api.annotations.list(id)
      // await 期间可能已切换素材：过期响应不得写进当前列表（审查 P2-16 同口径）
      if (props.photo?.id === id) annotations.value = items
    } catch {
      /* 读不到就当没有：标注加载失败不该盖掉整个预览（照检查器口径） */
    }
  }
  // 注意：这个 watch 放在本段末尾（紧邻下方）——immediate 回调引用 videoNoteOpen 等
  // 后置 const，提前声明会踩 TDZ（setup 期间同步执行直接 ReferenceError）

  const {
    videoDurationSec,
    videoLoopStart,
    videoLoopEnd,
    videoAbEnabled,
    VIDEO_AB_AUTO_LOOP_SEC,
    videoAbSpan,
    videoAbLoop,
    formatVideoTime,
    currentVideoTime,
    setVideoLoopStart,
    setVideoLoopEnd,
    clearVideoLoop,
    refreshVideoDuration,
    onVideoMeta,
    onVideoTime,
    videoNoteOpen,
    videoNoteDraft,
    videoNoteBusy,
    videoNoteInputRef,
    openVideoNoteEditor,
    commitVideoNote,
    seekVideoToMs,
    audioDurationSec,
    audioNoteOpen,
    audioNoteDraft,
    audioNoteBusy,
    audioNoteInputRef,
    openAudioNoteEditor,
    commitAudioNote,
    seekAudioToMs,
    videoAtMsAnnotations,
    audioAtMsAnnotations
  } = usePhotoPreviewTimeline({
    getPhoto: () => props.photo,
    videoRef,
    audioPlayerRef,
    annotations,
    loadAnnotations
  })

  const {
    CHROME_IDLE_MS,
    chromeVisible,
    chromePinned,
    isTypingInChrome,
    hideChrome,
    bumpChrome,
    pinChrome,
    onPreviewMouseMove,
    onKeydown,
    chromeHideTimer
  } = usePhotoPreviewChrome({
    props,
    emit,
    actions,
    annotationOverlayRef,
    videoNoteOpen,
    audioNoteOpen,
    annotationMode,
    naturalKnown,
    zoomBy,
    zoomToFit,
    zoomToActualSize,
    isVideoInline,
    isAudio,
    toggleVideoPlay,
    audioPlayerRef,
    stepFrame,
    handlePrevious,
    handleNext,
    startSlideshow,
    stopSlideshow,
    toggleSlideshow
  })

  const { formatFileSize, formatDate, metaLine } = usePhotoPreviewMeta({ props })

  return {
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
    isThumbable,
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
  }
}

type PhotoPreviewApi = ReturnType<typeof usePhotoPreview>
export type PhotoPreviewCtx = { [K in keyof PhotoPreviewApi]: UnwrapRef<PhotoPreviewApi[K]> } & {
  props: PhotoPreviewProps
  emit: PhotoPreviewEmit
  photo: Photo
  photos: Photo[]
  grayscale: boolean
  briefMode: boolean
}
