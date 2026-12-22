/**
 * 检查器标注（comments[]）逻辑（从 PhotoInspector 拆出）：拉取/新增/删除/导出与列表联动。
 */
import { nextTick, ref, watch, type Ref } from 'vue'
import type { Photo } from '../../../types/photo'
import type { PhotoAnnotation } from '@shared/annotations'
import { useAnnotationFocus } from '../composables/useAnnotationFocus'
import { downloadAnnotations } from './photoInspectorHelpers'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useInspectorAnnotations(
  single: Ref<Photo | null>,
  toast: { error: (message: string, opts?: { description?: string }) => void }
) {
  // 这里先做"素材级批注"的可用面：列表、加、删。区域批注（rect）与时间点（atMs）由预览的
  // 框选 overlay 填，那张图此刻正被同仓另一个会话在飞改写；两边共用 @shared/annotations
  // 那一份形状与上限，主进程仍然逐条复核（渲染层递来的数字不可信）。
  const annotations = ref<PhotoAnnotation[]>([])
  const annotationDraft = ref('')
  const annotationBusy = ref(false)
  const annotationError = ref('')

  watch(
    () => single.value?.id,
    async (id) => {
      annotations.value = []
      annotationDraft.value = ''
      annotationError.value = ''
      if (!id) return
      try {
        annotations.value = await window.api.annotations.list(id)
      } catch {
        /* 读不到就当没有：换素材时的失败不该盖掉整个检查器 */
      }
    },
    { immediate: true }
  )

  /** 条目前面的位置标记：时间点 > 区域尺寸 > 无 */
  function annotationStamp(a: PhotoAnnotation): string {
    if (a.atMs !== undefined) {
      const total = Math.round(a.atMs / 1000)
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
    }
    if (a.rect) return `${Math.round(a.rect.w)}×${Math.round(a.rect.h)}`
    return ''
  }

  async function addAnnotation(): Promise<void> {
    const p = single.value
    const body = annotationDraft.value.trim()
    if (!p || !body || annotationBusy.value) return
    annotationBusy.value = true
    annotationError.value = ''
    try {
      const r = await window.api.annotations.create(p.id, { body })
      if (!r.ok) {
        annotationError.value = r.error ?? '保存失败'
        return
      }
      annotations.value = r.items ?? []
      annotationDraft.value = ''
    } catch (error) {
      annotationError.value = (error as Error).message
    } finally {
      annotationBusy.value = false
    }
  }

  async function removeAnnotation(id: string): Promise<void> {
    const p = single.value
    if (!p) return
    try {
      const r = await window.api.annotations.remove(id, p.id)
      if (!r.ok) {
        toast.error('没能删除标注', { description: r.error })
        return
      }
      annotations.value = r.items ?? []
    } catch (error) {
      toast.error('没能删除标注', { description: (error as Error).message })
    }
  }

  /** B-10：当前素材标注导出（JSON 归档 / CSV 给表格）；字段与 PhotoAnnotation 对齐 */
  function exportAnnotations(format: 'json' | 'csv'): void {
    const p = single.value
    if (!p) return
    downloadAnnotations(p, annotations.value, format)
  }

  // —— 检查器 ↔ 预览 overlay 选中联动（写端在 useAnnotationOverlay / 读端在两端模板）——// 预览关着时 hover/click 只高亮列表项自身（不去开预览）；预览开着时共享单例里的 id
  // 同时点亮 overlay 对应框。反向：overlay 点框选中 → 这里高亮并滚到可见（检查器被
  // 预览弹窗盖住时滚动无害，关掉预览即可看到留痕的选中项）。
  const {
    activeAnnotationId: focusedAnnotationId,
    setAnnotationFocus,
    clearAnnotationFocus
  } = useAnnotationFocus()
  const annotationListEl = ref<HTMLElement | null>(null)

  watch(focusedAnnotationId, async (id) => {
    // 不在本素材的列表里（别的素材的标注 / 已清空）就不滚
    if (!id || !annotations.value.some((a) => a.id === id)) return
    await nextTick()
    annotationListEl.value
      ?.querySelector(`[data-annotation-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })

  return {
    annotations,
    annotationDraft,
    annotationBusy,
    annotationError,
    annotationStamp,
    addAnnotation,
    removeAnnotation,
    exportAnnotations,
    focusedAnnotationId,
    setAnnotationFocus,
    clearAnnotationFocus,
    annotationListEl
  }
}
