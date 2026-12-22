/**
 * TitleBar AI 批量 / 后台处理队列的暂停、继续、取消控制。
 */
import { ref, watch } from 'vue'
import { useToast } from '@composables/useToast'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useTitleBarAiControls(deps: { aiBatch: { progress: { value: unknown } } }) {
  const { aiBatch } = deps
  /** E-08：标题栏进度 chip 的暂停/继续/取消；批量结束后自动复位 */
  const aiPaused = ref(false)
  /** H-12：后台素材处理队列暂停状态 */
  const processingPaused = ref(false)

  async function toggleProcessingPause(): Promise<void> {
    try {
      processingPaused.value = await window.api.photos.setProcessingPaused(!processingPaused.value)
    } catch (e) {
      useToast().error('后台处理操作失败', { description: (e as Error).message })
    }
  }

  async function toggleAiPause(): Promise<void> {
    try {
      const r = aiPaused.value
        ? await window.api.ai.resumeBatch()
        : await window.api.ai.pauseBatch()
      if (!r.ok) {
        useToast().error(r.error || '操作失败')
        return
      }
      aiPaused.value = !aiPaused.value
    } catch (e) {
      useToast().error('AI 批量任务操作失败', { description: (e as Error).message })
    }
  }

  async function cancelAiBatch(): Promise<void> {
    try {
      const r = await window.api.ai.cancelBatch()
      if (!r.ok) useToast().error(r.error || '取消失败')
    } catch (e) {
      useToast().error('取消 AI 批量任务失败', { description: (e as Error).message })
    }
  }

  watch(
    () => aiBatch.progress.value,
    (p) => {
      if (!p) aiPaused.value = false
    }
  )

  return { aiPaused, processingPaused, toggleProcessingPause, toggleAiPause, cancelAiBatch }
}
