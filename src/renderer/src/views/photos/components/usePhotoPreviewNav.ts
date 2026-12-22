/**
 * PhotoPreview 导航、重命名、标签与描述草稿状态。
 */
import { computed, ref, watch } from 'vue'
import { useToast } from '@composables/useToast'
import type { Photo } from '../../../types/photo'
import { useDialogs } from '../composables/useDialogs'

export interface PhotoPreviewNavEmit {
  (e: 'renamed', photoId: string): void
  (e: 'previous'): void
  (e: 'next'): void
  (e: 'add-tag', photoId: string, tag: string): void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewNav(
  props: { photo: Photo | null; photos: Photo[] },
  emit: PhotoPreviewNavEmit
) {
  const newTag = ref('')
  const hoverRating = ref<number | null>(null)
  /** 底部完整元数据/EXIF 面板默认折叠，只留一行摘要 */
  const metaOpen = ref(false)
  const descriptionDraft = ref('')
  const tagSuggestions = ref<string[]>([])
  // —— AI 动作扩展：AI 命名建议（top 标签 + 原名，确认后 renamePhotos） ——
  /** 提交新文件名：AI 命名与「更多▸重命名」共用同一条 renamePhotos 通道 */
  function promptRename(p: Photo, initial: string, title: string): void {
    const { requestPrompt } = useDialogs()
    requestPrompt({
      title,
      label: '新的文件名（含扩展名）',
      initialValue: initial,
      onSubmit: async (value) => {
        const trimmed = value.trim()
        if (!trimmed || trimmed === p.fileName) return
        const result = await window.api.photos.renamePhotos([
          { id: p.id, pattern: trimmed, start: 1 }
        ])
        if (result.renamed.length > 0) {
          useToast().success('已重命名', { description: result.renamed[0].fileName })
          emit('renamed', p.id)
        } else if (result.conflicts.length > 0) {
          useToast().error('重命名失败', { description: '同目录下已存在同名文件' })
        }
      }
    })
  }

  // 切换图片时同步描述草稿
  watch(
    () => props.photo?.id,
    () => {
      descriptionDraft.value = props.photo?.description ?? ''
      hoverRating.value = null
      void loadSuggestions()
    },
    { immediate: true }
  )

  async function loadSuggestions(): Promise<void> {
    try {
      tagSuggestions.value = await window.api.photos.getAllTags()
    } catch {
      tagSuggestions.value = []
    }
  }

  const hasExif = computed(() => {
    const p = props.photo
    if (!p) return false
    return Boolean(
      p.cameraModel ||
      p.lensModel ||
      p.iso ||
      p.aperture ||
      p.shutter ||
      p.focalLength ||
      (p.latitude != null && p.longitude != null)
    )
  })

  const currentIndex = computed(() => {
    if (!props.photo) return -1
    return props.photos.findIndex((p) => p.id === props.photo!.id)
  })

  const hasPrevious = computed(() => {
    return currentIndex.value > 0
  })

  const hasNext = computed(() => {
    return currentIndex.value >= 0 && currentIndex.value < props.photos.length - 1
  })

  const handlePrevious = (): void => {
    if (hasPrevious.value) {
      emit('previous')
    }
  }

  const handleNext = (): void => {
    if (hasNext.value) {
      emit('next')
    }
  }

  const handleAddTag = (): void => {
    if (!props.photo || !newTag.value.trim()) return
    const tag = newTag.value.trim()
    if (props.photo.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      newTag.value = ''
      return
    }
    emit('add-tag', props.photo.id, tag)
    newTag.value = ''
  }

  return {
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
  }
}
