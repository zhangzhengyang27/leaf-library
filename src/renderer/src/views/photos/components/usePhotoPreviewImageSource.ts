/**
 * PhotoPreview 原图/缩略图回退源、失败原因与重试。
 */
import { computed, ref } from 'vue'
import { useToast } from '@composables/useToast'
import type { Photo } from '../../../types/photo'
import { shouldDownsamplePreview } from '../utils/previewMemory'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewImageSource(deps: {
  props: { photo: Photo | null }
  isRasterImage: { readonly value: boolean }
  fileExt: { readonly value: string }
  getImageUrl: (filePath: string) => string
}) {
  const { props, isRasterImage, fileExt, getImageUrl } = deps
  const PLACEHOLDER_SVG =
    'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="800" height="600"%3E%3Crect fill="%23333" width="800" height="600"/%3E%3Ctext fill="%23999" font-family="sans-serif" font-size="24" x="50%25" y="50%25" text-anchor="middle" dy=".3em"%3E图片加载失败%3C/text%3E%3C/svg%3E'

  /** 原图加载失败回退：PSD/TIFF 等格式 Chromium <img> 解不了原图，
   *  而缩略图管线（sharp / PSD 内嵌图提取）能正常出图——先退 1024 缩略图，
   *  仍失败才显示占位。image:// 因素材已删/HEIC 转换失败等 404 时同样受益。 */
  const imgFailed = ref(false)
  const thumbFallback = ref(false)
  // F-15：超大图默认走 2048 缩略图，避免 Chromium 全分辨率解码把内存打满；
  // 用户明确点“加载原图”才换 image://。
  const fullResRequested = ref(false)
  const oversizeImage = computed(() => {
    const p = props.photo
    if (!p || !isRasterImage.value) return false
    return shouldDownsamplePreview(p.width, p.height)
  })

  const previewSrc = computed(() => {
    if (imgFailed.value || !props.photo) return PLACEHOLDER_SVG
    if (thumbFallback.value) return `thumb://1024/${props.photo.id}`
    if (oversizeImage.value && !fullResRequested.value) return `thumb://2048/${props.photo.id}`
    return getImageUrl(props.photo.filePath)
  })

  const handleImageError = (): void => {
    if (!thumbFallback.value && props.photo?.thumbStatus === 1) {
      thumbFallback.value = true
      return
    }
    imgFailed.value = true
  }

  /** F-16：失败原因按已知状态分类，不再只显示“打不开” */
  const previewFailureReason = computed(() => {
    const p = props.photo
    if (!p) return ''
    if (p.missingAt) return '原文件已被移动或删除（断链）。可用“复制路径”确认，或在库内重新定位。'
    if (p.thumbError) return `解码/缩略图失败：${p.thumbError}`
    const ext = fileExt.value.toLowerCase()
    if (
      ['psd', 'tif', 'tiff', 'exr', 'tga', 'dpx', 'heic', 'heif', 'jxl', 'hdr', 'dds'].includes(ext)
    ) {
      return `Chromium 不能直接解码 .${ext} 原图；可尝试“重新生成缩略图”，或用系统应用打开。`
    }
    return '文件可能损坏、没有读取权限，或格式不被内置预览支持。'
  })

  async function retryFailedThumb(): Promise<void> {
    if (!props.photo) return
    try {
      await window.api.photos.reanalyzeAssets([props.photo.id], { thumbs: true })
      imgFailed.value = false
      thumbFallback.value = false
      useToast().success('已重新生成缩略图')
    } catch (e) {
      useToast().error('重新生成失败', { description: (e as Error).message })
    }
  }

  return {
    PLACEHOLDER_SVG,
    imgFailed,
    thumbFallback,
    fullResRequested,
    oversizeImage,
    previewSrc,
    handleImageError,
    previewFailureReason,
    retryFailedThumb
  }
}
