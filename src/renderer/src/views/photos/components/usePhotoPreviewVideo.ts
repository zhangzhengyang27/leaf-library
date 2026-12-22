/**
 * PhotoPreview 视频/音频播放器状态：逐帧步进、倍速、镜头/关键帧、字幕轨。
 */
import { computed, ref, watch } from 'vue'
import { isPlayableVideoFile } from '@shared/assetTypes'
import { isAudioAsset, isVideoAsset } from '@shared/assetVisuals'
import type { Photo } from '../../../types/photo'
import { useVideoSubtitles } from '../composables/useVideoSubtitles'
import { FALLBACK_FPS, stepTime } from '../utils/videoFrame'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewVideo(props: { photo: Photo | null; autoplayAudio?: boolean }) {
  const isVideo = computed(() => (props.photo ? isVideoAsset(props.photo) : false))
  /** Chromium 实测能内联播放的视频容器；false 时退化为封面 + 系统播放器 */
  const canInlinePlay = computed(() =>
    props.photo ? isPlayableVideoFile(props.photo.fileName) : false
  )
  const videoRef = ref<HTMLVideoElement | null>(null)
  // D-15：镜头/关键帧
  interface VideoShotRow {
    idx: number
    startMs: number
    endMs: number
    thumbDataUrl?: string
  }
  const videoShots = ref<VideoShotRow[]>([])
  const videoShotsBusy = ref(false)
  const videoShotsError = ref('')

  async function loadVideoShots(): Promise<void> {
    const id = props.photo?.id
    videoShots.value = []
    videoShotsError.value = ''
    if (!id || !props.photo || !isVideoAsset(props.photo)) return
    try {
      videoShots.value = await window.api.video.getShots(id)
    } catch {
      /* 缓存读不到就当没识别过 */
    }
  }

  async function detectVideoScenes(): Promise<void> {
    const id = props.photo?.id
    if (!id || videoShotsBusy.value) return
    videoShotsBusy.value = true
    videoShotsError.value = ''
    try {
      const r = await window.api.video.detectShots(id)
      if (r.ok) videoShots.value = r.shots
      else videoShotsError.value = r.error
    } catch (error) {
      videoShotsError.value = (error as Error).message
    } finally {
      videoShotsBusy.value = false
    }
  }

  watch(
    () => [props.photo?.id, props.photo?.kind] as const,
    () => {
      void loadVideoShots()
    },
    { immediate: true }
  )
  /** 音频播放器：空格键走 toggle；M2 时间点笔记读 getTimeSec、刻度点击走 seekToSec */
  const audioPlayerRef = ref<{
    toggle: () => Promise<void>
    getTimeSec: () => number
    seekToSec: (sec: number) => void
  } | null>(null)
  const playbackRate = ref(1)
  const playbackRateLabel = computed(() =>
    playbackRate.value === 1 ? '1x' : `${playbackRate.value}x`
  )

  // 右键「播放音频」：播放器挂载后自动触发一次播放，同一次预览只自动播放一次
  let autoPlayedAudioId: string | null = null
  watch(
    [audioPlayerRef, () => props.photo?.id, () => props.autoplayAudio],
    ([player, id, autoplay]) => {
      if (!player || !id || !autoplay || !props.photo || !isAudioAsset(props.photo)) return
      if (autoPlayedAudioId === id) return
      autoPlayedAudioId = id
      void player.toggle().catch(() => {
        /* 自动播放被浏览器策略拦截时保持手动播放，不打断预览 */
      })
    },
    { flush: 'post' }
  )

  /**
   * 逐帧步进：先暂停再挪 currentTime。
   * 步长按库里实测帧率（022 起由 ffmpeg 探测入库），没探到才回落 30 ——
   * 原来硬编码 1/30，24fps 素材一次跳 1.25 帧、60fps 跳半帧，按钮却写着「一帧」。
   * ±10 档给键盘 Shift+←/→（对标 Eagle mpv 的 ±10 逐帧）；按钮仍只有 ±1。
   */
  function stepFrame(direction: 1 | -1 | 10 | -10): void {
    const video = videoRef.value
    if (!video) return
    video.pause()
    video.currentTime = stepTime(video.currentTime, video.duration, direction, props.photo?.fps)
  }

  /** 按钮上的步长说明：探到过报实测值，没探到说明用的是兜底 */
  const frameStepLabel = computed(() => {
    const fps = props.photo?.fps
    return fps ? `1/${fps}s` : `1/${FALLBACK_FPS}s`
  })

  /** 空格语义：可内联播放的视频 = 播放/暂停，而不是关掉整个预览 */
  const isVideoInline = computed(() => isVideo.value && canInlinePlay.value)

  // P1：同目录字幕轨（主进程按 photoId 去找兄弟 .srt/.vtt，渲染层只拿文本包 blob）
  const { subtitleTracks } = useVideoSubtitles(() =>
    isVideoInline.value ? props.photo?.id : undefined
  )

  function toggleVideoPlay(): void {
    const video = videoRef.value
    if (!video) return
    if (video.paused) void video.play()
    else video.pause()
  }

  const PLAYBACK_RATES = [0.5, 1, 2, 4]
  function cyclePlaybackRate(): void {
    const video = videoRef.value
    const idx = PLAYBACK_RATES.indexOf(playbackRate.value)
    playbackRate.value = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length]
    if (video) video.playbackRate = playbackRate.value
  }

  return {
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
  }
}
