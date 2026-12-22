/**
 * PhotoPreview F-13 A/B 对比：候选、切换与叠加模式状态。
 */
import { computed, ref, watch, type Ref } from 'vue'
import { isBitmapImageAsset } from '@shared/assetVisuals'
import type { Photo } from '../../../types/photo'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewCompare(deps: {
  props: { photo: Photo | null; photos: Photo[] }
  compareOn: Ref<boolean>
  isRasterImage: { readonly value: boolean }
  getImageUrl: (filePath: string) => string
}) {
  const { props, compareOn, isRasterImage, getImageUrl } = deps
  // —— F-13 A/B 对比：并排 / 叠加，叠加可调透明度 ——
  const compareId = ref<string | null>(null)
  const compareMode = ref<'split' | 'overlay'>('split')
  const compareOpacity = ref(0.5)
  const compareCandidates = computed(() =>
    props.photos.filter((p) => p.id !== props.photo?.id && isBitmapImageAsset(p))
  )
  const comparePhoto = computed(
    () => compareCandidates.value.find((p) => p.id === compareId.value) ?? null
  )

  function compareUrl(p: Photo): string {
    return getImageUrl(p.filePath)
  }

  function cycleCompare(step: number): void {
    const list = compareCandidates.value
    if (list.length === 0) return
    const current = list.findIndex((p) => p.id === compareId.value)
    const next = (current + step + list.length) % list.length
    compareId.value = list[next]!.id
  }

  function toggleCompare(): void {
    if (compareOn.value) {
      compareOn.value = false
      return
    }
    if (!isRasterImage.value) return
    if (!comparePhoto.value) compareId.value = compareCandidates.value[0]?.id ?? null
    compareOn.value = comparePhoto.value !== null
  }

  watch(
    () => props.photo?.id,
    (id) => {
      if (!compareOn.value) return
      // 主图切到 B 时自动换一张候选，避免对比层瞬间失效
      if (compareId.value === id) compareId.value = compareCandidates.value[0]?.id ?? null
      if (!comparePhoto.value) compareOn.value = false
    }
  )

  return {
    compareId,
    compareMode,
    compareOpacity,
    compareCandidates,
    comparePhoto,
    compareUrl,
    cycleCompare,
    toggleCompare
  }
}
