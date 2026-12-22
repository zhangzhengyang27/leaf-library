/**
 * 素材操作层 · 批量转换 / 导出 / 密码锁 / 文件管理器定位（从 usePhotoActions 拆出）。
 */
import { computed, ref, type Ref } from 'vue'
import type { TouchIdStatus } from '@shared/touchId'
import { useToast } from '@composables/useToast'
import { isBitmapImageAsset } from '@shared/assetVisuals'
import { toastError } from '@composables/useErrorToast'
import type { Photo } from '@renderer/types/photo'
import type { usePhotoData } from './usePhotoData'
import type { useExportPreset } from './useExportPreset'
import type { useOperationLog } from './useOperationLog'
import type { useDialogs } from './useDialogs'

const toast = useToast()

export interface PhotoActionToolsDeps {
  data: ReturnType<typeof usePhotoData>
  exportPreset: ReturnType<typeof useExportPreset>
  operationLog: ReturnType<typeof useOperationLog>
  requestConfirm: ReturnType<typeof useDialogs>['requestConfirm']
  lockModalOpen: Ref<boolean>
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoActionTools(deps: PhotoActionToolsDeps) {
  const { data, exportPreset, operationLog, requestConfirm, lockModalOpen } = deps

  function handleConvertToWebP(ids: string[]): void {
    const imageIds = data
      .byIds(ids)
      .filter((p) => isBitmapImageAsset(p) && !p.fileName.toLowerCase().endsWith('.webp'))
      .map((p) => p.id)
    if (imageIds.length === 0) {
      toast.info('选中项中没有可转换的图片（已跳过视频/音频/已是 WebP）')
      return
    }
    requestConfirm(
      '转换为 WebP',
      `将选中的 ${imageIds.length} 张图片转换为 WebP 并作为新素材入库（质量 82）。\n\n原文件保持不动。`,
      '转换',
      async () => {
        data.loading.value = true
        try {
          const { count } = await window.api.photos.convertPhotosToWebP(imageIds)
          toast.success(`已转换 ${count} 张并入库`)
          if (count > 0) {
            operationLog.logOperation({
              action: 'convert-webp',
              label: '转换为 WebP',
              detail: `${count} 张已作为新素材入库（原文件保留）`,
              affected: count
            })
          }
          await data.loadPhotos()
        } catch (error) {
          toastError('转换失败', error)
        } finally {
          data.loading.value = false
        }
      }
    )
  }

  /** F3：按指定格式/参数直接转换（右键「转换为」子菜单；自定参数经 ConvertModal） */
  async function convertTo(
    ids: string[],
    format: 'webp' | 'png' | 'jpg' | 'avif',
    opts?: { quality?: number; maxWidth?: number; nameMode?: 'timestamp' | 'suffix' }
  ): Promise<void> {
    const ext = `.${format}`
    const imageIds = data
      .byIds(ids)
      .filter((p) => isBitmapImageAsset(p) && !p.fileName.toLowerCase().endsWith(ext))
      .map((p) => p.id)
    if (imageIds.length === 0) {
      toast.info('选中项中没有可转换的图片（已跳过非图片与同格式）')
      return
    }
    data.loading.value = true
    try {
      const { count } = await window.api.photos.convertPhotos(imageIds, { format, ...opts })
      if (count > 0) {
        toast.success(`已转换 ${count} 张（${ext.toUpperCase()}）并入库`)
        operationLog.logOperation({
          action: 'convert',
          label: `转换为 ${ext.slice(1).toUpperCase()}`,
          detail: `${count} 张已作为新素材入库（原文件保留）`,
          affected: count
        })
        await data.loadPhotos()
      } else {
        toast.info('没有可转换的图片')
      }
    } catch (error) {
      toastError('转换失败', error)
    } finally {
      data.loading.value = false
    }
  }

  /** B-23：右键“导出…”先打开预设对话框，不再直接弹目录 */
  function exportSelected(ids: string[]): void {
    if (ids.length === 0) {
      toast.info('没有选中可导出的素材')
      return
    }
    exportPreset.present(ids)
  }

  /** B-23：对话框确认后真正执行导出 */
  async function exportNow(
    ids: string[],
    opts: {
      preset: 'original' | 'web' | 'delivery' | 'gallery'
      layout: 'flat' | 'folder'
      nameMode: 'original' | 'sequence' | 'prefix-folder'
      share?: { password?: string; expiresAt?: number; watermark?: string }
    }
  ): Promise<void> {
    data.loading.value = true
    try {
      const r = await window.api.photos.exportSelected(ids, opts)
      if (!r.ok) {
        if (r.error !== '已取消') toastError('导出失败', r.error)
        return
      }
      if (r.exported > 0) {
        toast.success(`已导出 ${r.exported} 个素材`, {
          description: r.manifest ? `交付清单：${r.manifest}` : undefined
        })
      } else {
        toast.info('没有可导出的素材')
      }
      if (r.failed.length > 0) {
        const preview = r.failed
          .slice(0, 5)
          .map((f) => `${f.fileName}（${f.reason}）`)
          .join('、')
        toast.warning(`${r.failed.length} 个素材导出失败`, {
          description: r.failed.length > 5 ? `${preview} 等` : preview
        })
      }
      exportPreset.close()
    } catch (error) {
      toastError('导出失败', error)
    } finally {
      data.loading.value = false
    }
  }

  /** round20：导出选中素材元数据为 CSV */
  async function exportCsv(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      toast.info('没有选中可导出的素材')
      return
    }
    try {
      const result = await window.api.photos.exportCsv(ids)
      if (result.ok && result.count) {
        toast.success(`已导出 ${result.count} 条元数据为 CSV`)
      } else if (result.error !== '已取消') {
        toastError('CSV 导出失败', result.error)
      }
    } catch (error) {
      toastError('CSV 导出失败', error)
    }
  }

  // ── 密码锁 ──

  const lockEnabled = ref(false)
  const locked = ref(false)
  const unlockPassword = ref('')
  const touchIdStatus = ref<TouchIdStatus | null>(null)
  const touchIdBusy = ref(false)
  const touchIdAvailable = computed(
    () =>
      Boolean(touchIdStatus.value?.supported) &&
      Boolean(touchIdStatus.value?.available) &&
      Boolean(touchIdStatus.value?.enabled)
  )

  async function refreshTouchIdStatus(): Promise<void> {
    try {
      touchIdStatus.value = await window.api.photos.lockTouchIdStatus()
    } catch {
      touchIdStatus.value = null
    }
  }

  async function refreshLockState(): Promise<void> {
    try {
      lockEnabled.value = await window.api.photos.lockIsEnabled()
      // 启用锁时进程启动默认锁定；移除锁后必须同步放开，不能残留 locked=true
      locked.value = lockEnabled.value
    } catch {
      // 主进程未就绪等场景静默
    }
    await refreshTouchIdStatus()
  }

  /** 🔒 统一打开管理弹窗（设置/移除/立即锁定都在弹窗内） */
  function handleLockAction(): void {
    lockModalOpen.value = true
  }

  async function handleQuickLock(): Promise<void> {
    try {
      await window.api.photos.lockLock()
      lockModalOpen.value = false
      locked.value = true
      unlockPassword.value = ''
    } catch (error) {
      toastError('锁定失败', error)
    }
  }

  async function handleUnlock(): Promise<void> {
    if (!unlockPassword.value) return
    try {
      const ok = await window.api.photos.lockVerify(unlockPassword.value)
      if (ok) {
        locked.value = false
        unlockPassword.value = ''
      } else {
        toast.error('密码不正确')
      }
    } catch (error) {
      toastError('解锁失败', error)
    }
  }

  /** Touch ID 解锁（仅 macOS；其他平台按钮不显示，走密码降级路径） */
  async function handleTouchIdUnlock(): Promise<void> {
    if (!touchIdAvailable.value || touchIdBusy.value) return
    touchIdBusy.value = true
    try {
      const result = await window.api.photos.lockTouchIdUnlock()
      if (result.ok) {
        locked.value = false
        unlockPassword.value = ''
        toast.success('已通过 Touch ID 解锁')
      } else if (result.code === 'failed') {
        toast.error(result.error ?? 'Touch ID 验证未通过或已取消')
      } else {
        toast.warning(result.error ?? 'Touch ID 不可用，请使用密码解锁')
        void refreshTouchIdStatus()
      }
    } catch (error) {
      toastError('Touch ID 解锁失败', error)
    } finally {
      touchIdBusy.value = false
    }
  }

  // ── 在系统文件管理器中显示 ──

  function revealInFolder(photos: Photo[]): void {
    const last = photos[photos.length - 1]
    if (last) void window.api.photos.showInFolder(last.filePath)
  }

  return {
    handleConvertToWebP,
    convertTo,
    exportSelected,
    exportNow,
    exportCsv,
    lockEnabled,
    locked,
    unlockPassword,
    refreshLockState,
    refreshTouchIdStatus,
    touchIdStatus,
    touchIdBusy,
    touchIdAvailable,
    handleLockAction,
    handleQuickLock,
    handleUnlock,
    handleTouchIdUnlock,
    revealInFolder
  }
}
