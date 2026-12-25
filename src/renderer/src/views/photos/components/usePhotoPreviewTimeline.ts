/**
 * PhotoPreview 视频/音频时间线：A/B 循环、逐帧时间显示、时间点标注笔记。
 */
import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { useToast } from '@composables/useToast'
import { normalizeAnnotationInput, type PhotoAnnotation } from '@shared/annotations'
import type { Photo } from '../../../types/photo'

export interface PhotoPreviewTimelineDeps {
  getPhoto: () => Photo | null
  videoRef: Ref<HTMLVideoElement | null>
  audioPlayerRef: Ref<{
    toggle: () => Promise<void>
    getTimeSec: () => number
    seekToSec: (sec: number) => void
  } | null>
  annotations: Ref<PhotoAnnotation[]>
  loadAnnotations: () => Promise<void>
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewTimeline(deps: PhotoPreviewTimelineDeps) {
  const { getPhoto, videoRef, audioPlayerRef, annotations, loadAnnotations } = deps
  // —— M2 · 视频时间点笔记 ——
  // 09-26 刚修过 NaN clamp：时长一律「元素 duration 有限且 >0 才认」，否则退库里
  // 探测值，再不行就 0——0 的语义是「不可用」，刻度不渲染、笔记键禁用，不硬造位置。
  const videoDurationSec = ref(0)

  // F-07：A/B 循环。A/B 都是绝对秒；≤30 秒片段在设 B 时自动开循环
  const videoLoopStart = ref<number | null>(null)
  const videoLoopEnd = ref<number | null>(null)
  const videoAbEnabled = ref(false)
  const VIDEO_AB_AUTO_LOOP_SEC = 30

  const videoAbSpan = computed(() => {
    const a = videoLoopStart.value
    const b = videoLoopEnd.value
    return a != null && b != null && b > a ? b - a : null
  })
  const videoAbLoop = computed(() => videoAbEnabled.value && videoAbSpan.value != null)

  function formatVideoTime(sec: number): string {
    const safe = Number.isFinite(sec) && sec > 0 ? sec : 0
    const hours = Math.floor(safe / 3600)
    const minutes = Math.floor((safe % 3600) / 60)
    const seconds = Math.floor(safe % 60)
    const tenths = Math.floor((safe % 1) * 10)
    const mm = String(minutes).padStart(2, '0')
    const ss = String(seconds).padStart(2, '0')
    return hours > 0 ? `${hours}:${mm}:${ss}.${tenths}` : `${minutes}:${ss}.${tenths}`
  }

  function currentVideoTime(): number | null {
    const v = videoRef.value
    if (!v || !Number.isFinite(v.currentTime)) return null
    return Math.max(0, v.currentTime)
  }

  function setVideoLoopStart(): void {
    const t = currentVideoTime()
    if (t == null) return
    videoLoopStart.value = t
    if (videoLoopEnd.value != null && videoLoopEnd.value <= t) videoLoopEnd.value = null
    videoAbEnabled.value = false
  }

  function setVideoLoopEnd(): void {
    const t = currentVideoTime()
    const a = videoLoopStart.value
    if (t == null || a == null) return
    if (t <= a) {
      useToast().error('B 点需在 A 点之后', { description: '先把播放头移到 A 之后，再设终点' })
      return
    }
    videoLoopEnd.value = t
    videoAbEnabled.value = t - a <= VIDEO_AB_AUTO_LOOP_SEC
  }

  function clearVideoLoop(): void {
    videoLoopStart.value = null
    videoLoopEnd.value = null
    videoAbEnabled.value = false
  }

  function refreshVideoDuration(): void {
    const d = videoRef.value?.duration
    // typeof 收窄 + isFinite 双保险：undefined / NaN / Infinity 都进不了赋值分支
    if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
      videoDurationSec.value = d
      return
    }
    const db = (getPhoto()?.durationMs ?? 0) / 1000
    videoDurationSec.value = Number.isFinite(db) && db > 0 ? db : 0
  }

  function onVideoMeta(): void {
    refreshVideoDuration()
  }

  function onVideoTime(): void {
    // 元数据晚到时 timeupdate 先来：补一次时长探测
    if (!(videoDurationSec.value > 0)) refreshVideoDuration()
    // F-07：A/B 循环只在播放中回跳，暂停时拖到 B 之后不会被强行拉回
    const v = videoRef.value
    const a = videoLoopStart.value
    const b = videoLoopEnd.value
    if (v && videoAbLoop.value && a != null && b != null && !v.paused && v.currentTime >= b) {
      v.currentTime = a
    }
  }

  const videoNoteOpen = ref(false)
  const videoNoteDraft = ref('')
  const videoNoteBusy = ref(false)
  const videoNoteInputRef = ref<HTMLInputElement | null>(null)

  function openVideoNoteEditor(): void {
    if (!(videoDurationSec.value > 0)) return
    videoNoteDraft.value = ''
    videoNoteOpen.value = true
  }

  async function commitVideoNote(): Promise<void> {
    const p = getPhoto()
    const v = videoRef.value
    if (!p || !v || videoNoteBusy.value) return
    const body = videoNoteDraft.value.trim()
    if (!body) {
      videoNoteOpen.value = false
      return
    }
    const t = Number.isFinite(v.currentTime) ? Math.max(0, v.currentTime) : 0
    const check = normalizeAnnotationInput({ body, atMs: Math.round(t * 1000) })
    if (!check.ok) {
      useToast().error('笔记没存上', { description: check.error })
      return
    }
    videoNoteBusy.value = true
    try {
      const r = await window.api.annotations.create(p.id, check.value)
      if (!r.ok) {
        useToast().error('笔记没存上', { description: r.error ?? '保存失败' })
        return
      }
      videoNoteDraft.value = ''
      videoNoteOpen.value = false
      await loadAnnotations()
    } catch (error) {
      useToast().error('笔记没存上', { description: (error as Error).message })
    } finally {
      videoNoteBusy.value = false
    }
  }

  function seekVideoToMs(atMs: number): void {
    const v = videoRef.value
    if (!v) return
    // clamp 与 stepFrame 同口径：duration 没探到（NaN）时上界放开，下界钳 0
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity
    v.currentTime = Math.min(Math.max(0, atMs / 1000), duration)
  }

  // —— M2 · 音频时间点笔记（AudioPlayer 最小增补了 getTimeSec / seekToSec）——
  const audioDurationSec = computed(() => {
    const db = (getPhoto()?.durationMs ?? 0) / 1000
    return Number.isFinite(db) && db > 0 ? db : 0
  })

  const audioNoteOpen = ref(false)
  const audioNoteDraft = ref('')
  const audioNoteBusy = ref(false)
  const audioNoteInputRef = ref<HTMLInputElement | null>(null)

  function openAudioNoteEditor(): void {
    if (!(audioDurationSec.value > 0)) return
    audioNoteDraft.value = ''
    audioNoteOpen.value = true
  }

  async function commitAudioNote(): Promise<void> {
    const p = getPhoto()
    if (!p || audioNoteBusy.value) return
    const body = audioNoteDraft.value.trim()
    if (!body) {
      audioNoteOpen.value = false
      return
    }
    const atMs = Math.round(Math.max(0, audioPlayerRef.value?.getTimeSec() ?? 0) * 1000)
    const check = normalizeAnnotationInput({ body, atMs })
    if (!check.ok) {
      useToast().error('笔记没存上', { description: check.error })
      return
    }
    audioNoteBusy.value = true
    try {
      const r = await window.api.annotations.create(p.id, check.value)
      if (!r.ok) {
        useToast().error('笔记没存上', { description: r.error ?? '保存失败' })
        return
      }
      audioNoteDraft.value = ''
      audioNoteOpen.value = false
      await loadAnnotations()
    } catch (error) {
      useToast().error('笔记没存上', { description: (error as Error).message })
    } finally {
      audioNoteBusy.value = false
    }
  }

  function seekAudioToMs(atMs: number): void {
    audioPlayerRef.value?.seekToSec(atMs / 1000)
  }

  /** 谓词收窄：atMs 一定有值，模板里不必 `!`（TS 不跟丢） */
  const videoAtMsAnnotations = computed(() =>
    annotations.value.filter((a): a is PhotoAnnotation & { atMs: number } => a.atMs !== undefined)
  )
  const audioAtMsAnnotations = computed(() =>
    annotations.value.filter((a): a is PhotoAnnotation & { atMs: number } => a.atMs !== undefined)
  )

  // 换素材：列表重载；时间点输入框与视频时长都是旧素材的残留，一并清掉
  watch(
    () => getPhoto()?.id,
    () => {
      annotations.value = []
      videoNoteOpen.value = false
      audioNoteOpen.value = false
      videoDurationSec.value = 0
      clearVideoLoop()
      void loadAnnotations()
    },
    { immediate: true }
  )

  // 时间点输入框弹出即聚焦，省一次点击
  watch([videoNoteOpen, audioNoteOpen], async ([v, a]) => {
    if (!v && !a) return
    await nextTick()
    ;(v ? videoNoteInputRef.value : audioNoteInputRef.value)?.focus()
  })

  return {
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
  }
}
