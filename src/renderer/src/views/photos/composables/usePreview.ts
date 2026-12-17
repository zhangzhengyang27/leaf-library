/**
 * Leaf 素材库 · 预览状态（D-008 重构）
 *
 * 预览不存对象快照，只记 id：每次经 data.livePhoto(id) 现取，
 * 于是缩略图/EXIF 回填、收藏/评分/标签的就地替换能立刻反映到打开着的预览上。
 * 素材已从所有池里消失（删除/筛选挪走）时退回最后一次快照，预览不会突然空白。
 * 空格 QuickLook 的锚点（lastViewedId）也在这里。
 */
import { computed, ref } from 'vue'
import type { Photo } from '@renderer/types/photo'
import { usePhotoData } from './usePhotoData'
import { usePhotoFilters } from './usePhotoFilters'

const previewId = ref<string | null>(null)
const previewSnapshot = ref<Photo | null>(null)
const lastViewedId = ref<string | null>(null)
/** 打开预览后是否自动开始播放音频（右键「播放音频」）。翻页/关闭后复位。 */
const autoPlayAudio = ref(false)

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式 API 返回对象由实现推导
function build() {
  const filters = usePhotoFilters()
  const data = usePhotoData()

  const previewPhoto = computed<Photo | null>(() => {
    const id = previewId.value
    if (!id) return null
    return data.livePhoto(id) ?? (previewSnapshot.value?.id === id ? previewSnapshot.value : null)
  })

  function show(photo: Photo): void {
    previewId.value = photo.id
    previewSnapshot.value = photo
  }

  function openPhoto(photo: Photo, options?: { autoplayAudio?: boolean }): void {
    lastViewedId.value = photo.id
    autoPlayAudio.value = Boolean(options?.autoplayAudio)
    show(photo)
  }

  function openById(photoId: string, pool?: Photo[]): void {
    const photo = (pool ?? filters.currentPool.value).find((p) => p.id === photoId)
    if (photo) openPhoto(photo)
  }

  function close(): void {
    previewId.value = null
    previewSnapshot.value = null
    autoPlayAudio.value = false
  }

  // 翻页池选择（审查 P3-38）：地图视图的展示池是 flatDisplayPhotos（主池），
  // 但入口池是仅含坐标素材的 currentPool——旧实现会翻到无坐标素材，与地图语境脱节
  function pagePool(): Photo[] {
    if (filters.isMapView.value) return filters.currentPool.value
    return filters.flatDisplayPhotos.value
  }

  function previous(): void {
    const id = previewId.value
    if (!id) return
    const pool = pagePool()
    const idx = pool.findIndex((p) => p.id === id)
    if (idx > 0) {
      autoPlayAudio.value = false
      show(pool[idx - 1])
    }
  }

  function next(): void {
    const id = previewId.value
    if (!id) return
    const pool = pagePool()
    const idx = pool.findIndex((p) => p.id === id)
    if (idx >= 0 && idx < pool.length - 1) {
      autoPlayAudio.value = false
      show(pool[idx + 1])
    }
  }

  /** 幻灯片循环：回到当前翻页池第一张 */
  function first(): void {
    if (!previewId.value) return
    const pool = pagePool()
    if (pool.length > 0) {
      autoPlayAudio.value = false
      show(pool[0])
    }
  }

  return {
    previewPhoto,
    lastViewedId,
    autoPlayAudio,
    openPhoto,
    openById,
    close,
    previous,
    next,
    first
  }
}

type Preview = ReturnType<typeof build>

let singleton: Preview | null = null

export function usePreview(): Preview {
  if (!singleton) singleton = build()
  return singleton
}
