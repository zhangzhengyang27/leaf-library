/**
 * 素材网格 · D-012 就地重命名状态（从 PhotoGrid.vue 拆出）。
 * 预选主文件名（不含扩展名），Enter/失焦提交、Esc 取消由父层驱动。
 */
import { nextTick, ref, type Ref } from 'vue'
import type { Photo, PhotoSection } from '../../../types/photo'

export interface PhotoGridRenameDeps {
  gridEl: Ref<HTMLElement | null>
  sections: () => PhotoSection[]
  onCommit: (photo: Photo, newName: string) => void
  onCancel: () => void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoGridRename(deps: PhotoGridRenameDeps) {
  const { gridEl, sections, onCommit, onCancel } = deps
  const renameValue = ref('')
  const renamingPhotoId = ref<string | null>(null)
  let renameSettled = false

  function startRename(p: Photo): void {
    renamingPhotoId.value = p.id
    renameValue.value = p.fileName
    renameSettled = false
    void nextTick(() => {
      const input = gridEl.value?.querySelector<HTMLInputElement>('input[data-rename-input]')
      if (input) {
        input.focus()
        const dot = p.fileName.lastIndexOf('.')
        input.setSelectionRange(0, dot > 0 ? dot : p.fileName.length)
      }
    })
  }

  function flatPhotos(): Photo[] {
    return sections().flatMap((s) => s.photos)
  }

  function commitRename(p: Photo): void {
    if (renameSettled) return
    renameSettled = true
    if (renameValue.value.trim() && renameValue.value !== p.fileName) {
      onCommit(p, renameValue.value)
    } else {
      onCancel()
    }
  }

  return { renameValue, renamingPhotoId, startRename, flatPhotos, commitRename }
}
