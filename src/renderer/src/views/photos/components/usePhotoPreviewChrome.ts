/**
 * PhotoPreview 简报控制栏淡出、鼠标活动与全局键盘层（ESC/翻页/缩放/空格/逐帧）。
 */
import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue'

export interface PhotoPreviewChromeDeps {
  props: { briefMode: boolean }
  emit: (e: 'close') => void
  actions: { locked: { readonly value: boolean } }
  annotationOverlayRef: { value: { cancelEditorIfOpen: () => boolean } | null }
  videoNoteOpen: Ref<boolean>
  audioNoteOpen: Ref<boolean>
  annotationMode: Ref<boolean>
  naturalKnown: { readonly value: boolean }
  zoomBy: (dir: 1 | -1) => void
  zoomToFit: () => void
  zoomToActualSize: () => void
  isVideoInline: { readonly value: boolean }
  isAudio: { readonly value: boolean }
  toggleVideoPlay: () => void
  audioPlayerRef: { value: { toggle: () => Promise<void> } | null }
  stepFrame: (direction: 1 | -1 | 10 | -10) => void
  handlePrevious: () => void
  handleNext: () => void
  startSlideshow: () => void
  stopSlideshow: () => void
  toggleSlideshow: () => void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewChrome(deps: PhotoPreviewChromeDeps) {
  const {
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
  } = deps
  /** 顶栏 / 缩放 HUD / 底部两行共用一个可见态：鼠标静止即淡出，动一下即回来 */
  const chromeVisible = ref(true)
  /** 指针停在外框上时钉住不收，否则淡出后点不回来 */
  const chromePinned = ref(false)
  const CHROME_IDLE_MS = 2200
  let chromeHideTimer: ReturnType<typeof setTimeout> | null = null

  /** 正在外框里的输入控件中打字时不收（注释 / 标签 / 命令面板） */
  function isTypingInChrome(): boolean {
    const el = document.activeElement as HTMLElement | null
    if (!el || !el.closest?.('.photo-preview')) return false
    return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
  }

  function hideChrome(): void {
    chromeHideTimer = null
    if (chromePinned.value || isTypingInChrome()) {
      chromeHideTimer = setTimeout(hideChrome, 600)
      return
    }
    chromeVisible.value = false
  }

  function bumpChrome(): void {
    chromeVisible.value = true
    if (chromeHideTimer) clearTimeout(chromeHideTimer)
    chromeHideTimer = setTimeout(hideChrome, CHROME_IDLE_MS)
  }

  function pinChrome(pinned: boolean): void {
    chromePinned.value = pinned
    if (pinned && chromeHideTimer) {
      clearTimeout(chromeHideTimer)
      chromeHideTimer = null
    } else if (!pinned) bumpChrome()
  }

  function onPreviewMouseMove(): void {
    bumpChrome()
  }

  onUnmounted(() => {
    if (chromeHideTimer) clearTimeout(chromeHideTimer)
  })

  /** 简报模式的自动播放仍由 slideshow 驱动；淡出机制与普通预览共用 */
  watch(
    () => props.briefMode,
    (on) => {
      if (on) startSlideshow()
      else stopSlideshow()
      bumpChrome()
    },
    { immediate: true }
  )

  /** 自带 ESC 关闭 + 简报导航 + 缩放 / 视频播放空格（全局键盘层在 usePhotoKeyboard 侧配套让路） */
  function onKeydown(e: KeyboardEvent): void {
    const field = (e.target as HTMLElement | null)?.closest?.('input, textarea, select')
    if (e.key === 'Escape' && !actions.locked.value) {
      // 标注消费端的 Esc 优先级：输入框开着 → 先关输入框；标注模式开着 → 退标注模式；
      // 都没有 → 既有关预览。（overlay 的输入框自带 esc 处理并 stop，这里是兜底路径）
      if (annotationOverlayRef.value?.cancelEditorIfOpen()) return
      if (videoNoteOpen.value) {
        videoNoteOpen.value = false
        return
      }
      if (audioNoteOpen.value) {
        audioNoteOpen.value = false
        return
      }
      // 输入控件内按 ESC 语义是退出输入，不穿透关闭整个预览（审查 P3-52）；
      // blur 让描述的 @blur 提交落库
      if (field) (field as HTMLElement).blur()
      else if (annotationMode.value) annotationMode.value = false
      else emit('close')
      return
    }
    // 空格/±/0/1 在输入控件里都属于打字
    if (field) return
    if (props.briefMode) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        handlePrevious()
        bumpChrome()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        handleNext()
        bumpChrome()
      } else if (e.key === ' ') {
        e.preventDefault()
        toggleSlideshow()
        bumpChrome()
      }
      return
    }
    // 缩放用无修饰键：⌘+ / ⌘0 被应用菜单的页面缩放（role: zoomIn/resetZoom）吃掉，不会到渲染层
    if (naturalKnown.value) {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        zoomBy(1)
        return
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault()
        zoomBy(-1)
        return
      }
      if (e.key === '0') {
        e.preventDefault()
        zoomToFit()
        return
      }
      if (e.key === '1') {
        e.preventDefault()
        zoomToActualSize()
        return
      }
    }
    if (e.code === 'Space' && (isVideoInline.value || isAudio.value)) {
      e.preventDefault()
      // 音频的空格归播放器，否则"按空格 = 关预览"会盖掉播放（usePhotoKeyboard 那边同步开了例外）
      if (isVideoInline.value) toggleVideoPlay()
      else void audioPlayerRef.value?.toggle()
    }
    // 视频态 Shift+←/→ = ±10 帧步进（对标 Eagle mpv；普通 ←/→ 仍归全局键盘层翻页）。
    // 输入框让路已由上方 field 提前 return 统一生效；usePhotoKeyboard 对该组合同步让路，
    // 否则它会先按翻页消费掉（window 上两个监听器都跑，preventDefault 拦不住对方）
    if (isVideoInline.value && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      stepFrame(e.key === 'ArrowLeft' ? -10 : 10)
      bumpChrome()
    }
  }
  onMounted(() => {
    window.addEventListener('keydown', onKeydown)
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', onKeydown)
  })

  return {
    CHROME_IDLE_MS,
    chromeVisible,
    chromePinned,
    isTypingInChrome,
    hideChrome,
    bumpChrome,
    pinChrome,
    onPreviewMouseMove,
    onKeydown,
    get chromeHideTimer() {
      return chromeHideTimer
    }
  }
}
