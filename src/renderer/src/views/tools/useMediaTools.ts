import { computed, onMounted, ref, type ComputedRef, type Ref } from 'vue'
import { useToast } from '@composables/useToast'
import type { MediaToolBatchResult, MediaToolProcessedItem } from '@shared/mediaTools'
import type { Photo } from '@renderer/types/photo'
import { usePhotoData } from '../photos/composables/usePhotoData'
import { usePhotoSelection } from '../photos/composables/usePhotoSelection'

export interface MediaToolStats {
  processedCount: number
  failedCount: number
  skipped: number
  totalBefore: number
  totalAfter: number
  savedPercent: number
  failed: MediaToolBatchResult['failed']
  outputNames: string[]
}

/** 工具箱媒体类面板共用的「当前选中素材 + 可处理范围」派生逻辑 */
export function useMediaToolSelection(eligiblePredicate: (photo: Photo) => boolean): {
  selectedIds: Ref<string[]>
  selectedCount: ComputedRef<number>
  eligiblePhotos: ComputedRef<Photo[]>
  skippedCount: ComputedRef<number>
} {
  const data = usePhotoData()
  const { selectedIds } = usePhotoSelection()

  onMounted(() => {
    if (data.allPhotos.value.length === 0) void data.loadPhotos()
  })

  const selectedCount = computed(() => selectedIds.value.length)
  const selectedPhotos = computed<Photo[]>(() =>
    selectedIds.value.length > 0 ? data.byIds(selectedIds.value) : []
  )
  const eligiblePhotos = computed<Photo[]>(() => selectedPhotos.value.filter(eligiblePredicate))
  const skippedCount = computed(() =>
    Math.max(0, selectedCount.value - eligiblePhotos.value.length)
  )

  return { selectedIds, selectedCount, eligiblePhotos, skippedCount }
}

/** 工具箱媒体类面板共用的执行、提示与统计 */
export function useMediaToolRun(): {
  running: Ref<boolean>
  stats: ComputedRef<MediaToolStats | null>
  execute: (run: () => Promise<MediaToolBatchResult>) => Promise<void>
} {
  const data = usePhotoData()
  const toast = useToast()
  const running = ref(false)
  const lastResult = ref<MediaToolBatchResult | null>(null)

  const stats = computed<MediaToolStats | null>(() => {
    const result = lastResult.value
    if (!result) return null
    const processed = result.processed as MediaToolProcessedItem[]
    const totalBefore = processed.reduce((sum, item) => sum + (item.beforeBytes || 0), 0)
    const totalAfter = processed.reduce((sum, item) => sum + (item.afterBytes || 0), 0)
    const savedPercent =
      totalBefore > 0 && totalAfter < totalBefore
        ? Math.round((1 - totalAfter / totalBefore) * 100)
        : 0
    return {
      processedCount: processed.length,
      failedCount: result.failed.length,
      skipped: result.skipped,
      totalBefore,
      totalAfter,
      savedPercent,
      failed: result.failed,
      outputNames: processed.map((item) => item.outputName).slice(0, 3)
    }
  })

  async function execute(run: () => Promise<MediaToolBatchResult>): Promise<void> {
    if (running.value) return
    running.value = true
    try {
      const result = await run()
      lastResult.value = result
      const parts = [`生成 ${result.processed.length} 个副本`]
      if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 项`)
      if (result.failed.length > 0) parts.push(`失败 ${result.failed.length} 项`)
      if (result.processed.length === 0 && result.failed.length === 0) {
        toast.warning('没有可处理的素材', {
          description: result.skipped > 0 ? `已跳过 ${result.skipped} 项不支持的素材` : undefined
        })
      } else if (result.failed.length > 0) {
        toast.warning(parts.join('，'), {
          description: result.failed
            .slice(0, 3)
            .map((item) => `${item.fileName || '素材'}：${item.reason}`)
            .join('；')
        })
      } else {
        toast.success(parts.join('，'))
      }
      if (result.processed.length > 0) await data.loadPhotos()
    } catch (error) {
      toast.error('处理失败', { description: (error as Error).message })
    } finally {
      running.value = false
    }
  }

  return { running, stats, execute }
}
