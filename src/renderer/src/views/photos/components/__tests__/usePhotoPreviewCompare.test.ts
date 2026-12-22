import { describe, it, expect } from 'vitest'
import { computed, ref } from 'vue'
import { isBitmapImageAsset } from '@shared/assetVisuals'
import { usePhotoPreviewCompare } from '../usePhotoPreviewCompare'
import type { Photo } from '../../../../types/photo'

function makePhoto(id: string, fileName: string): Photo {
  return {
    id,
    filePath: `/tmp/${fileName}`,
    fileName,
    fileSize: 1024,
    createdAt: 0,
    importedAt: 0,
    modifiedAt: 0,
    tags: [],
    isFavorite: false,
    dateSection: '2026-12-17',
    rating: 0,
    source: 'manual',
    thumbStatus: 1,
    kind: 'image'
  }
}

describe('usePhotoPreviewCompare · 位图口径与 assetVisuals 对齐', () => {
  it('A/B 对比候选排除 PDF/AI/PSD/PSB/EPS，只保留真正位图', () => {
    const current = makePhoto('cur', 'current.png')
    const png = makePhoto('png', 'other.png')
    const jpg = makePhoto('jpg', 'photo.jpg')
    const pdf = makePhoto('pdf', 'report.pdf')
    const ai = makePhoto('ai', 'poster.ai')
    const psd = makePhoto('psd', 'design.psd')
    const psb = makePhoto('psb', 'big.psb')
    const eps = makePhoto('eps', 'vector.eps')
    const props = { photo: current, photos: [current, png, jpg, pdf, ai, psd, psb, eps] }
    const state = usePhotoPreviewCompare({
      props,
      compareOn: ref(false),
      isRasterImage: computed(() => isBitmapImageAsset(current)),
      getImageUrl: (p) => `image://${p}`
    })
    expect(state.compareCandidates.value.map((p) => p.id)).toEqual(['png', 'jpg'])
  })

  it('PSD 当前素材不开启对比（即使历史实现曾把它当位图）', () => {
    const psd = makePhoto('psd', 'design.psd')
    const png = makePhoto('png', 'other.png')
    const props = { photo: psd, photos: [psd, png] }
    const compareOn = ref(false)
    const state = usePhotoPreviewCompare({
      props,
      compareOn,
      isRasterImage: computed(() => isBitmapImageAsset(psd)),
      getImageUrl: (p) => `image://${p}`
    })
    state.toggleCompare()
    expect(compareOn.value).toBe(false)
    expect(state.compareId.value).toBeNull()
  })
})
