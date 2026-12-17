/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ref, computed, watch } from 'vue'
import { useToast } from '@composables/useToast'
import { bookmarkTitleOf, isBookmarkAsset } from '@shared/assetVisuals'
import type { CropRect } from '@shared/cropRect'

export function usePhotoPreviewBookmark(ctx: Record<string, any>) {
  const { props, emit } = ctx
  // —— 六期：书签 ——
  const isBookmark = computed(() => (props.photo ? isBookmarkAsset(props.photo) : false))
  const bookmarkOfflineOpen = ref(false)
  watch(
    () => props.photo?.id,
    () => {
      bookmarkOfflineOpen.value = false
    }
  )

  /** F-12：自定义封面；文件选择与缩放都在主进程完成，原图不动 */
  // E-22：外部 AI 编辑器列表与执行状态
  type ExternalEditor = {
    id: 'rembg' | 'upscale' | 'erase'
    name: string
    available: boolean
    hint: string
  }
  const externalOpen = ref(false)
  const externalEditors = ref<ExternalEditor[]>([])
  const externalBusy = ref(false)
  const externalBusyId = ref<string | null>(null)
  const externalMsg = ref('')

  async function toggleExternalEditors(): Promise<void> {
    externalOpen.value = !externalOpen.value
    externalMsg.value = ''
    if (externalOpen.value) {
      try {
        externalEditors.value = await window.api.photos.listExternalEditors()
      } catch (err) {
        externalMsg.value = err instanceof Error ? err.message : String(err)
      }
    }
  }

  async function runExternal(id: ExternalEditor['id']): Promise<void> {
    if (!props.photo || externalBusy.value) return
    externalBusy.value = true
    externalBusyId.value = id
    externalMsg.value = ''
    try {
      const r = await window.api.photos.runExternalEdit(props.photo.id, id)
      if (r.ok) {
        externalMsg.value = '已生成新素材（标签：AI编辑）'
        emit('refresh')
      } else {
        externalMsg.value = r.error ?? '执行失败'
      }
    } catch (err) {
      externalMsg.value = err instanceof Error ? err.message : String(err)
    } finally {
      externalBusy.value = false
      externalBusyId.value = null
    }
  }

  async function chooseCustomThumbnail(): Promise<void> {
    if (!props.photo) return
    const r = await window.api.photos.chooseCustomThumbnail(props.photo.id)
    if (r.ok) {
      useToast().success('已设为自定义缩略图')
      emit('refresh')
    } else if (!r.canceled) {
      useToast().error('设置缩略图失败', { description: r.error })
    }
  }

  async function clearCustomThumbnail(): Promise<void> {
    if (!props.photo) return
    await window.api.photos.clearCustomThumbnail(props.photo.id)
    useToast().success('已恢复原图缩略图')
    emit('refresh')
  }

  // F-12：裁切封面（归一化框 → main 生成 custom.jpg + sidecar）
  const cropOpen = ref(false)
  const cropBusy = ref(false)
  async function applyCropThumbnail(rect: CropRect): Promise<void> {
    if (!props.photo) return
    cropBusy.value = true
    try {
      const r = await window.api.photos.setCropThumbnail(props.photo.id, rect)
      if (!r.ok) {
        useToast().error('裁切封面失败', { description: r.error })
        return
      }
      cropOpen.value = false
      useToast().success('已按选区生成封面')
      emit('refresh')
    } catch (err) {
      useToast().error('裁切封面失败', { description: (err as Error).message })
    } finally {
      cropBusy.value = false
    }
  }
  const bookmarkTitle = computed(() => bookmarkTitleOf(props.photo?.fileName ?? ''))
  function openBookmarkUrl(): void {
    const url = props.photo?.sourceUrl
    if (url) {
      void window.api.system
        .openExternal(url)
        .catch((err: unknown) =>
          useToast().error('打开链接失败', { description: (err as Error).message })
        )
    }
  }
  return {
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
  }
}
