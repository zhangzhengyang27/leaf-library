/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { ref, watch, onMounted, onUnmounted, type ComputedRef, type Ref } from 'vue'
import { useToast } from '@composables/useToast'
import type { MenuItem } from '@composables/useContextMenu'
import type { Photo } from '../../../types/photo'

export interface PreviewSlideshowCtx {
  props: { photo: Photo | null; photos: Photo[] }
  emit: ((e: 'previous' | 'next') => void) & ((e: 'restart') => void)
  currentIndex: Ref<number>
  hasNext: ComputedRef<boolean>
  handlePrevious: () => void
  handleNext: () => void
  compareOn: Ref<boolean>
  openMenuAt: (x: number, y: number, items: MenuItem[], cb: (key: string) => void) => void
}

export function usePhotoPreviewSlideshow(ctx: PreviewSlideshowCtx) {
  const { props, emit, currentIndex, hasNext, handlePrevious, handleNext, compareOn, openMenuAt } =
    ctx
  // —— §2.D 幻灯片播放 · F-14 间隔/循环/配乐/全屏 ——
  const slideshow = ref(false)
  let slideTimer: ReturnType<typeof setInterval> | null = null
  const previewRoot = ref<HTMLElement | null>(null)
  const slideshowMusicInput = ref<HTMLInputElement | null>(null)
  const slideshowMusicUrl = ref<string | null>(null)
  const slideshowMusicName = ref('')

  const SLIDE_INTERVAL_OPTIONS = [1000, 3000, 5000, 10000] as const
  const SLIDE_INTERVAL_KEY = 'leaf.slideshow.interval'
  const SLIDE_LOOP_KEY = 'leaf.slideshow.loop'

  function readSlideInterval(): number {
    try {
      const stored = Number(localStorage.getItem(SLIDE_INTERVAL_KEY))
      if ((SLIDE_INTERVAL_OPTIONS as readonly number[]).includes(stored)) return stored
    } catch (err) {
      console.warn('[preview] 读取幻灯片间隔失败', err)
    }
    return 3000
  }

  function readSlideLoop(): boolean {
    try {
      return localStorage.getItem(SLIDE_LOOP_KEY) === '1'
    } catch (err) {
      console.warn('[preview] 读取幻灯片循环设置失败', err)
      return false
    }
  }

  const slideInterval = ref(readSlideInterval())
  const slideLoop = ref(readSlideLoop())

  watch(slideInterval, (ms) => {
    try {
      localStorage.setItem(SLIDE_INTERVAL_KEY, String(ms))
    } catch (err) {
      console.warn('[preview] 保存幻灯片间隔失败', err)
    }
    if (slideshow.value) startSlideshow()
  })

  watch(slideLoop, (on) => {
    try {
      localStorage.setItem(SLIDE_LOOP_KEY, on ? '1' : '0')
    } catch (err) {
      console.warn('[preview] 保存幻灯片循环设置失败', err)
    }
  })

  function startSlideshow(): void {
    if (props.photos.length <= 1) return
    compareOn.value = false
    slideshow.value = true
    if (slideTimer) clearInterval(slideTimer)
    slideTimer = setInterval(() => {
      if (!hasNext.value) {
        if (slideLoop.value) {
          emit('restart')
          return
        }
        stopSlideshow()
        return
      }
      emit('next')
    }, slideInterval.value)
  }

  function stopSlideshow(): void {
    slideshow.value = false
    if (slideTimer) {
      clearInterval(slideTimer)
      slideTimer = null
    }
  }

  function toggleSlideshow(): void {
    if (slideshow.value) stopSlideshow()
    else startSlideshow()
  }

  // —— F-14 双屏独立演示者视图 ——
  const presenterOpen = ref(false)
  let offPresenterCommand: (() => void) | null = null
  let offPresenterClosed: (() => void) | null = null

  function presenterPayload(): {
    photoId: string
    title: string
    index: number
    total: number
    imageUrl: string
    nextTitle: string
    playing: boolean
    intervalMs: number
  } | null {
    const p = props.photo
    if (!p) return null
    const next = props.photos[currentIndex.value + 1]
    return {
      photoId: p.id,
      title: p.fileName,
      index: currentIndex.value,
      total: props.photos.length,
      imageUrl: `thumb://1024/${p.id}`,
      nextTitle: next?.fileName ?? '',
      playing: slideshow.value,
      intervalMs: slideInterval.value
    }
  }

  async function openPresenterWindow(): Promise<void> {
    const payload = presenterPayload()
    if (!payload) return
    try {
      const r = await window.api.presenter.open(payload)
      presenterOpen.value = r.ok
      if (r.ok) {
        useToast().success(
          r.displayCount > 1
            ? `演示者视图已铺满第二块屏（共 ${r.displayCount} 屏）`
            : '单屏环境：演示者视图已窗口化打开'
        )
      }
    } catch (err) {
      useToast().error('打开演示者视图失败', {
        description: err instanceof Error ? err.message : String(err)
      })
    }
  }

  watch([() => props.photo?.id, currentIndex, slideshow], () => {
    if (!presenterOpen.value) return
    const payload = presenterPayload()
    if (payload) void window.api.presenter.update(payload)
  })

  onMounted(() => {
    // 单测里 window.api 只有用到的子集；presenter 不是每个预览用例都 mock
    offPresenterCommand =
      window.api.presenter?.onCommand?.((cmd) => {
        if (cmd === 'prev') handlePrevious()
        else if (cmd === 'next') handleNext()
        else if (cmd === 'toggle') toggleSlideshow()
        else if (cmd === 'close') presenterOpen.value = false
      }) ?? null
    offPresenterClosed =
      window.api.presenter?.onClosed?.(() => {
        presenterOpen.value = false
      }) ?? null
  })

  onUnmounted(() => {
    offPresenterCommand?.()
    offPresenterCommand = null
    offPresenterClosed?.()
    offPresenterClosed = null
    if (presenterOpen.value) void window.api.presenter?.close?.()
  })

  function revokeSlideshowMusic(): void {
    if (slideshowMusicUrl.value) {
      URL.revokeObjectURL(slideshowMusicUrl.value)
      slideshowMusicUrl.value = null
      slideshowMusicName.value = ''
    }
  }

  function onSlideshowMusicPicked(event: Event): void {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (!file.type.startsWith('audio/')) {
      useToast().error('配乐格式不支持', { description: '请选择音频文件（mp3 / wav / m4a / ogg）' })
      return
    }
    revokeSlideshowMusic()
    slideshowMusicUrl.value = URL.createObjectURL(file)
    slideshowMusicName.value = file.name
  }

  async function toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
        return
      }
      const el = previewRoot.value
      if (!el || typeof el.requestFullscreen !== 'function') {
        useToast().error('全屏不可用', { description: '当前窗口不支持元素全屏' })
        return
      }
      await el.requestFullscreen()
    } catch (err) {
      useToast().error('切换全屏失败', {
        description: err instanceof Error ? err.message : String(err)
      })
    }
  }

  /** 预览工具栏与简报控制栏共用：间隔 / 循环 / 配乐 / 全屏 */
  function openSlideshowMenu(event: MouseEvent): void {
    const items: MenuItem[] = SLIDE_INTERVAL_OPTIONS.map((ms) => ({
      key: `interval:${ms}`,
      label: `每 ${ms / 1000} 秒切换`,
      checked: slideInterval.value === ms
    }))
    items.push({ key: 'd0', divider: true })
    items.push({ key: 'loop', label: '循环播放', checked: slideLoop.value })
    items.push({
      key: 'music',
      label: slideshowMusicUrl.value ? `更换配乐（${slideshowMusicName.value}）` : '选择配乐…'
    })
    if (slideshowMusicUrl.value) {
      items.push({ key: 'music-clear', label: '移除配乐' })
    }
    items.push({ key: 'd1', divider: true })
    items.push({
      key: 'fullscreen',
      label: document.fullscreenElement ? '退出全屏' : '全屏演示'
    })
    items.push({
      key: 'presenter',
      label: presenterOpen.value ? '更新演示者视图' : '演示者视图（第二屏）…'
    })
    openMenuAt(event.clientX, event.clientY, items, (key) => {
      if (key.startsWith('interval:')) {
        slideInterval.value = Number(key.slice('interval:'.length))
      } else if (key === 'loop') {
        slideLoop.value = !slideLoop.value
      } else if (key === 'music') {
        slideshowMusicInput.value?.click()
      } else if (key === 'music-clear') {
        revokeSlideshowMusic()
      } else if (key === 'fullscreen') {
        void toggleFullscreen()
      } else if (key === 'presenter') {
        void openPresenterWindow()
      }
    })
  }

  onUnmounted(stopSlideshow)
  onUnmounted(revokeSlideshowMusic)

  return {
    slideshow,
    previewRoot,
    slideshowMusicInput,
    slideshowMusicUrl,
    slideshowMusicName,
    slideInterval,
    slideLoop,
    presenterOpen,
    startSlideshow,
    stopSlideshow,
    toggleSlideshow,
    toggleFullscreen,
    revokeSlideshowMusic,
    openSlideshowMenu,
    onSlideshowMusicPicked
  }
}
