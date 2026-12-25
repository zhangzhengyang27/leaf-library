/**
 * PhotoPreview AI 摘要/标签建议与描述草稿提交。
 */
import { computed, ref, type Ref } from 'vue'
import { useToast } from '@composables/useToast'
import { hasAiWorthyText } from '@shared/ocrText'
import { isTextualAsset } from '@shared/assetVisuals'
import type { Photo } from '../../../types/photo'

export interface PhotoPreviewAiMetaEmit {
  (e: 'add-tag', photoId: string, tag: string): void
  (e: 'set-description', photoId: string, description: string): void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewAiMeta(deps: {
  props: { photo: Photo | null }
  descriptionDraft: Ref<string>
  emit: PhotoPreviewAiMetaEmit
}) {
  const { props, descriptionDraft, emit } = deps
  // —— DeepSeek 文本模型（D-017）：摘要 + 标签建议 ——
  // 输入只有文字信号（doc_text / ocr_text / 纯文本文件内容）；模型无视觉输入
  const hasTextSignal = computed(() => {
    const p = props.photo
    if (!p) return false
    return isTextualAsset(p) || hasAiWorthyText(p.docText) || hasAiWorthyText(p.ocrText)
  })
  const aiMetaBusy = ref(false)
  const aiMetaError = ref('')

  async function handleAiMeta(): Promise<void> {
    const p = props.photo
    if (!p || aiMetaBusy.value) return
    aiMetaBusy.value = true
    aiMetaError.value = ''
    try {
      const r = await window.api.ai.suggestMeta(p.id)
      if (!r.ok) {
        aiMetaError.value = r.error ?? '生成失败'
        return
      }
      // 请求在飞时可能已切换素材：过期响应不得写进当前草稿
      if (props.photo?.id !== p.id) return
      if (r.description) descriptionDraft.value = r.description
      const fresh = (r.tags ?? []).filter(
        (t) => !p.tags.some((had) => had.toLowerCase() === t.toLowerCase())
      )
      for (const t of fresh) emit('add-tag', p.id, t)
      useToast().success('已生成摘要' + (fresh.length ? `与 ${fresh.length} 个标签` : ''), {
        description: '标签即时写入；描述需失焦才落库'
      })
    } catch (error) {
      aiMetaError.value = (error as Error).message
    } finally {
      aiMetaBusy.value = false
    }
  }

  const commitDescription = (): void => {
    if (!props.photo) return
    const next = descriptionDraft.value.trim()
    if ((props.photo.description ?? '') === next) return
    emit('set-description', props.photo.id, next)
  }

  return { hasTextSignal, aiMetaBusy, aiMetaError, handleAiMeta, commitDescription }
}
