import { ref } from 'vue'

/**
 * B-23：导出预设对话框（模块级单例）
 *
 * 右键“导出…”不再立刻弹目录选择，而是先让用户选：原图 / Web 压缩图 / 交付包，
 * 以及平铺或按文件夹、命名规则；确认后由 usePhotoActions.exportNow 调主进程。
 */
const open = ref(false)
const ids = ref<string[]>([])

export function useExportPreset(): {
  open: typeof open
  ids: typeof ids
  present: (photoIds: string[]) => void
  close: () => void
} {
  return {
    open,
    ids,
    present: (photoIds: string[]) => {
      if (photoIds.length === 0) return
      ids.value = [...photoIds]
      open.value = true
    },
    close: () => {
      open.value = false
    }
  }
}
