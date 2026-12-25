/**
 * Leaf 素材库 · 操作层（D-008 重构）
 *
 * 原index.vue 的全部变更类 handler 迁入：导入、删除/恢复、收藏/评分/
 * 描述/标签、相册/文件夹/智能夹 CRUD、批量重命名、转 WebP、书签、密码锁。
 * 依赖注入：数据层 + tabs + 确认/输入弹窗 + toast。
 */
import { ref } from 'vue'
import { useToast } from '@composables/useToast'
import { toastError } from '@composables/useErrorToast'
import { playNotificationSound } from '@composables/useNotificationSounds'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import type { Photo, SmartAlbum, SmartAlbumRules } from '@renderer/types/photo'
import { useDialogs } from './useDialogs'
import { usePhotoData } from './usePhotoData'
import { usePhotoFilters } from './usePhotoFilters'
import { useImportReport } from './useImportReport'
import { useExportPreset } from './useExportPreset'
import { usePhotoImport } from './usePhotoImport'
import { useOperationLog } from './useOperationLog'
import { loadImportPolicy } from './importPolicy'
import { markFunnel } from '@renderer/utils/onboardingFunnel'
import { createPhotoActionTools } from './usePhotoActionTools'
import { createPhotoActionFolders } from './usePhotoActionFolders'

const SIMILARITY_THRESHOLD = 10

const toast = useToast()

// ── 弹窗开关（模板渲染用）──
const tagManagerOpen = ref(false)
const smartAlbumModalOpen = ref(false)
const folderModalOpen = ref(false)
const batchRenameOpen = ref(false)
const bookmarkModalOpen = ref(false)
const lockModalOpen = ref(false)
const editingSmartAlbum = ref<SmartAlbum | null>(null)
/** 二十四轮：Eagle 式侧栏行内重命名中的文件夹 id（新建后立即进入；右键重命名复用） */
const renamingFolderId = ref<string | null>(null)

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式 API 返回对象由实现推导
function build() {
  const tabs = useLibraryTabs()
  const data = usePhotoData()
  const filters = usePhotoFilters()
  const { requestConfirm, requestPrompt } = useDialogs()
  const importReport = useImportReport()
  const photoImport = usePhotoImport()
  const exportPreset = useExportPreset()
  const operationLog = useOperationLog()

  // ── 导入 ──

  const handleImportFolder = async (): Promise<void> => {
    try {
      const folderPaths = await window.api.photos.selectFolder()
      const folderPath = folderPaths[0]
      if (!folderPath) return

      data.loading.value = true
      // Eagle 口径：镜像磁盘层级建夹，当前在文件夹视图内则整棵树挂在它下面
      const activeView = tabs.activeView
      const parentId = activeView.startsWith('folder:') ? activeView.slice(7) : null
      const policy = loadImportPolicy()
      const result = await window.api.photos.importFolderTree(folderPath, parentId, policy)
      const { photos: newPhotos, folders, truncated, fileCount, failures, failedPaths } = result

      if (fileCount === 0) {
        // 二十四轮（对齐 Eagle）：任意类型均入库；扫描为空通常是空目录/仅隐藏系统文件/未授权
        toast.warning('该文件夹里没有可导入的文件', {
          description: `${folderPath}（空目录、仅隐藏或系统文件、或系统未授权读取）`
        })
        // 空目录但子目录读取失败（未授权）时仍要给失败清单，否则用户不知道为什么是 0
        if (failedPaths.length > 0 || failures.length > 0) {
          importReport.present(result, async (retryPaths) => {
            await photoImport.importPaths(retryPaths, parentId)
          })
        }
        return
      }
      if (newPhotos.length === 0 && failures.length === 0 && failedPaths.length === 0) {
        toast.info(`目录里的 ${fileCount} 个文件都已在库中`)
        return
      }
      if (truncated) {
        toast.warning(`文件夹过大，仅导入前 ${newPhotos.length} 个文件`, {
          description: '建议分批导入或改用「自动导入」监控文件夹'
        })
      }

      await data.loadFolders()
      if (newPhotos.length > 0) {
        markFunnel('import')
        toast.success(
          `成功导入 ${newPhotos.length} 个素材`,
          folders.length > 0
            ? { description: `按目录结构新建了 ${folders.length} 个文件夹` }
            : undefined
        )
      }
      // C-07/C-08/C-15：截断、读取失败、逐文件失败都进结果面板
      importReport.present(result, async (retryPaths) => {
        await photoImport.importPaths(retryPaths, parentId)
      })
      await data.loadPhotos()
    } catch (error) {
      console.error('导入文件夹失败:', error)
      toastError('导入失败', error)
    } finally {
      data.loading.value = false
    }
  }

  /** 已选文件走同一管线；paths 供结果面板「重试失败项」复用 */
  const runImportFiles = async (filePaths: string[]): Promise<void> => {
    if (filePaths.length === 0) return
    data.loading.value = true
    try {
      const policy = loadImportPolicy()
      const result = await window.api.photos.addMultiple(filePaths, undefined, policy)
      if (result.photos.length > 0) {
        markFunnel('import')
        toast.success(`成功导入 ${result.photos.length} 个素材`)
      }
      importReport.present(result, async (retryPaths) => {
        await runImportFiles(retryPaths)
      })
      await data.loadPhotos()
    } catch (error) {
      console.error('导入文件失败:', error)
      toastError('导入失败', error)
    } finally {
      data.loading.value = false
    }
  }

  const handleImportFiles = async (): Promise<void> => {
    try {
      const filePaths = await window.api.photos.selectFiles()
      if (filePaths.length === 0) return
      await runImportFiles(filePaths)
    } catch (error) {
      console.error('导入文件失败:', error)
      toastError('导入失败', error)
    }
  }

  // ── 单图增量操作 ──

  async function handleToggleFavorite(photoId: string): Promise<void> {
    try {
      const updated = await window.api.photos.toggleFavorite(photoId)
      if (updated) data.replacePhotoLocal(updated)
    } catch (error) {
      // 代码审查 P1：失败需用户可见（旧实现只 console.error 静默）
      console.error('切换收藏状态失败:', error)
      toastError('操作失败', error)
    }
  }

  async function handleSetRating(photoId: string, rating: number): Promise<void> {
    try {
      const updated = await window.api.photos.setRating(photoId, rating)
      if (updated) data.replacePhotoLocal(updated)
    } catch (error) {
      console.error('评分失败:', error)
      toastError('评分失败', error)
    }
  }

  async function handleSetDescription(photoId: string, description: string): Promise<void> {
    try {
      const updated = await window.api.photos.setDescription(photoId, description)
      if (updated) data.replacePhotoLocal(updated)
    } catch (error) {
      console.error('保存描述失败:', error)
      toastError('保存失败', error)
    }
  }

  /** 批量更新（评分/描述/收藏）：一次 IPC 完成，替代逐张请求 */
  async function handleBatchUpdate(ids: string[], updates: Partial<Photo>): Promise<void> {
    if (ids.length === 0) return
    // A-08：只跟踪评分/收藏/描述三个可逆字段；撤销时逐条写回旧值
    const tracked = (['rating', 'isFavorite', 'description'] as const).filter(
      (key) => key in updates
    )
    const before =
      tracked.length > 0
        ? data.byIds(ids).map((p) => {
            const patch: Partial<Photo> = {}
            if (tracked.includes('rating')) patch.rating = p.rating
            if (tracked.includes('isFavorite')) patch.isFavorite = p.isFavorite
            if (tracked.includes('description')) patch.description = p.description ?? ''
            return { id: p.id, patch }
          })
        : []
    try {
      const updated = await window.api.photos.updatePhotos(ids, updates)
      for (const p of updated) data.replacePhotoLocal(p)
      if (tracked.length > 0 && updated.length > 0) {
        const fieldLabel: Record<string, string> = {
          rating: '评分',
          isFavorite: '收藏',
          description: '描述'
        }
        const fields = tracked.map((key) => fieldLabel[key]).join('/')
        operationLog.logOperation({
          action: 'batch-update',
          label: `批量${fields}`,
          detail: `更新 ${updated.length} 项（${fields}）`,
          affected: updated.length,
          undo: before.length > 0 ? { kind: 'restoreFields', items: before } : undefined
        })
      }
    } catch (error) {
      console.error('批量更新失败:', error)
      toastError('批量更新失败', error)
    }
  }

  async function handleAddTag(photoId: string, tag: string): Promise<void> {
    try {
      const updated = await window.api.photos.addTag(photoId, tag)
      if (updated) data.replacePhotoLocal(updated)
    } catch (error) {
      console.error('添加标签失败:', error)
      toastError('添加标签失败', error)
    }
  }

  async function handleRemoveTag(photoId: string, tag: string): Promise<void> {
    try {
      const updated = await window.api.photos.removeTag(photoId, tag)
      if (updated) data.replacePhotoLocal(updated)
    } catch (error) {
      console.error('移除标签失败:', error)
      toastError('移除标签失败', error)
    }
  }

  /** 给一组素材加标签（右键菜单/拖拽落点共用） */
  async function addTagToMany(ids: string[], tag: string): Promise<void> {
    if (ids.length === 0 || !tag.trim()) return
    try {
      await window.api.photos.addTagToMultiple(ids, tag.trim())
      await data.loadPhotos()
      // 主进程 linkTag 会为全新名称建标签，字典不刷新则筛选面板看不到它（审查 P3-37）
      void data.loadDictionaryTags()
      operationLog.logOperation({
        action: 'tag-add',
        label: '批量添加标签',
        detail: `为 ${ids.length} 项添加标签「${tag.trim()}」`,
        affected: ids.length,
        undo: { kind: 'removeTag', ids: [...ids], tag: tag.trim() }
      })
      toast.success(`已为 ${ids.length} 项添加标签「${tag.trim()}」`)
    } catch (error) {
      toastError('添加标签失败', error)
    }
  }

  // ── 删除 / 回收站 ──

  /** 软删除 + 10s 撤销（ids 捕获，撤销异步回调安全） */
  async function deleteWithUndo(ids: string[], undoRefresh?: () => Promise<void>): Promise<void> {
    // 必须 await 捕获异步拒绝（审查 P1-8）：旧实现 void promise + 同步 try/catch，
    // IPC 失败时既无 toast 也无选中集清理
    try {
      await window.api.photos.deleteMultiple(ids)
    } catch (error) {
      console.error('删除图片失败:', error)
      toastError('删除失败', error)
      return
    }
    playNotificationSound('delete-items')
    operationLog.logOperation({
      action: 'delete',
      label: '移入回收站',
      detail: `${ids.length} 项从素材库移除，可在回收站恢复`,
      affected: ids.length,
      undo: { kind: 'restorePhotos', ids: [...ids] }
    })
    toast.success(`已移除 ${ids.length} 张图片`, {
      description: '已移入回收站',
      duration: 10000,
      action: {
        label: '撤销',
        onClick: () => {
          void window.api.photos
            .restoreMultiple(ids)
            .then(async () => {
              await data.loadPhotos()
              await data.loadRecycleBin()
              await undoRefresh?.()
            })
            .catch((error: unknown) => {
              console.error('撤销删除失败:', error)
              toastError('撤销失败', error)
            })
        }
      }
    })
    await data.loadPhotos()
    await undoRefresh?.()
  }

  function handleDeleteIds(ids: string[], undoRefresh?: () => Promise<void>): void {
    if (ids.length === 0) return
    requestConfirm(
      '移除选中图片',
      `确定要从图片库中移除选中的 ${ids.length} 张图片吗？\n\n注意：这只会从应用中移除图片记录（可在回收站恢复），不会删除您的本地文件。`,
      '移除',
      async () => {
        deleteWithUndo(ids, undoRefresh)
      }
    )
  }

  /** 调用方已自带确认（预览弹窗的确认文案含文件名）时直接执行，避免二次确认框 */
  function deleteIdsConfirmed(ids: string[], undoRefresh?: () => Promise<void>): void {
    if (ids.length === 0) return
    void deleteWithUndo(ids, undoRefresh)
  }

  /** 彻底删除：回收站场景仅提供整体「清空回收站」，单条只做恢复 */
  function handleRestoreIds(ids: string[]): void {
    if (ids.length === 0) return
    void window.api.photos
      .restoreMultiple(ids)
      .then(async () => {
        await data.loadRecycleBin()
        await data.loadPhotos()
        toast.success(`已恢复 ${ids.length} 项`)
      })
      .catch((error: Error) => {
        toastError('恢复失败', error)
      })
  }

  function handleClearRecycleBin(): void {
    requestConfirm(
      '清空回收站',
      '将彻底删除回收站中的所有素材（缩略图一并清理）。\n\n注意：库内的文件副本会一起删除、不可撤销；导入时未拷贝入库的原文件（在资源库目录之外）不会被动。',
      '彻底清空',
      async () => {
        try {
          const purged = await window.api.photos.clearRecycleBin()
          await data.loadRecycleBin()
          operationLog.logOperation({
            action: 'trash-clear',
            label: '清空回收站',
            detail: `彻底删除 ${purged.length} 条记录（不可撤销）`,
            affected: purged.length
          })
          toast.success(`已彻底清理 ${purged.length} 条记录`)
        } catch (error) {
          toastError('清空失败', error)
        }
      }
    )
  }

  async function handleRemoveAll(): Promise<void> {
    // 确认弹窗必须展示真实总数（审查 P2-20）：分页窗口下 allPhotos 只是 ≤500 的窗口，
    // 旧文案「移除所有 500 张」而 clearAll 实际清空全库，属危险操作的误导性确认
    let total = 0
    try {
      const stats = await window.api.photos.getStats()
      total = stats?.total ?? data.allPhotos.value.length
    } catch {
      total = data.allPhotos.value.length
    }
    if (total === 0) {
      toast.info('图片库中已经没有图片了')
      return
    }

    requestConfirm(
      '移除所有图片',
      `确定要从图片库中移除所有 ${total} 张图片吗？\n\n注意：这只会从应用中移除图片记录（可在回收站恢复），不会删除您的本地文件。`,
      '全部移除',
      async () => {
        try {
          data.loading.value = true
          // 带确认计数（审查 P3-22）：主进程比对库内实际总数，防渲染层 bug 误触发全库清除
          await window.api.photos.clearAll(total)
          await data.loadPhotos()
          operationLog.logOperation({
            action: 'clear-all',
            label: '移除所有图片',
            detail: `${total} 项移入回收站（可逐条恢复）`,
            affected: total
          })
          toast.success('所有图片已从库中移除', {
            description: '本地文件未受影响，可在回收站恢复'
          })
        } catch (error) {
          console.error('移除所有图片失败:', error)
          toastError('移除失败', error)
        } finally {
          data.loading.value = false
        }
      }
    )
  }

  // ── 文件夹分组（实现见 usePhotoActionFolders.ts） ──
  const foldersApi = createPhotoActionFolders({
    tabs,
    data,
    filters,
    requestConfirm,
    operationLog,
    folderModalOpen,
    renamingFolderId
  })
  const {
    folderModalParentId,
    folderSettingsId,
    openFolderModal,
    openFolderSettings,
    createFolderInline,
    startFolderInlineRename,
    commitFolderInlineRename,
    cancelFolderInlineRename,
    addToFolder,
    deleteFolderById,
    removeSelectedFromFolder
  } = foldersApi

  // ── 标签 ──

  function renameTagById(tagId: string, currentName: string): void {
    requestPrompt({
      title: '重命名标签',
      label: '新的标签名称',
      initialValue: currentName,
      onSubmit: async (name) => {
        const trimmed = name.trim()
        if (!trimmed || trimmed === currentName) return
        await window.api.tag.updateTag(tagId, { name: trimmed })
        await data.loadDictionaryTags()
        await data.loadPhotos()
        toast.success('标签已重命名')
      }
    })
  }

  function deleteTagById(tagId: string, name: string): void {
    requestConfirm(
      '删除标签',
      `确定删除标签「${name}」吗？\n\n会从所有素材上移除该标签，素材本身不受影响。`,
      '删除',
      async () => {
        await window.api.tag.deleteTag(tagId)
        tabs.invalidateViews((v) => v === `tag:${tagId}`)
        await data.loadDictionaryTags()
        await data.loadPhotos()
        operationLog.logOperation({
          action: 'tag-delete',
          label: '删除标签',
          detail: `删除标签「${name}」，并从所有素材移除（不可撤销）`,
          affected: 1
        })
        toast.success('标签已删除')
      }
    )
  }

  // ── 智能文件夹 ──

  /** 二十六轮：「保存筛选」预置规则（Eagle ic-filter-saved → 智能文件夹） */
  const smartPresetRules = ref<SmartAlbumRules | null>(null)

  function openSmartAlbumModal(album: SmartAlbum | null, presetRules?: SmartAlbumRules): void {
    editingSmartAlbum.value = album
    smartPresetRules.value = album ? null : (presetRules ?? null)
    smartAlbumModalOpen.value = true
  }

  /** 二十六轮：以图找图（Eagle AI 维度；选外部图片 → 百度以图搜图，路径进剪贴板） */
  async function reverseImageSearch(): Promise<void> {
    try {
      const files = await window.api.photos.selectFiles()
      if (!files || files.length === 0) return
      const img = files[0]
      await window.api.system.openExternal('https://graph.baidu.com/')
      // 复制图片路径到剪贴板，方便用户在搜图页面粘贴/拖入
      try {
        await navigator.clipboard.writeText(img)
      } catch {
        /* 剪贴板不可用时静默 */
      }
      toast.info('已打开百度以图搜图，图片路径已复制，请拖入或选择图片')
    } catch (error) {
      console.error('以图搜图失败:', error)
      toast.error('以图搜图启动失败')
    }
  }

  function deleteSmartAlbumById(album: SmartAlbum): void {
    requestConfirm(
      '删除智能文件夹',
      `确定删除「${album.name}」吗？\n\n只删除收藏夹本身，不会删除其中的图片。`,
      '删除',
      async () => {
        await window.api.photos.deleteSmartAlbum(album.id)
        tabs.invalidateViews((v) => v === `smart:${album.id}`)
        await data.loadSmartAlbums()
        toast.success('智能文件夹已删除')
      }
    )
  }

  // ── 批量操作 / 密码锁 / 文件管理器定位（实现见 usePhotoActionTools.ts） ──
  const {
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
  } = createPhotoActionTools({ data, exportPreset, operationLog, requestConfirm, lockModalOpen })

  return {
    // 弹窗开关
    tagManagerOpen,
    smartAlbumModalOpen,
    folderModalOpen,
    folderModalParentId,
    folderSettingsId,
    openFolderSettings,
    batchRenameOpen,
    bookmarkModalOpen,
    lockModalOpen,
    editingSmartAlbum,
    smartPresetRules,
    // 导入
    handleImportFolder,
    handleImportFiles,
    // 单图
    handleToggleFavorite,
    handleSetRating,
    handleSetDescription,
    handleBatchUpdate,
    handleAddTag,
    handleRemoveTag,
    addTagToMany,
    revealInFolder,
    // 删除/回收站
    handleDeleteIds,
    deleteIdsConfirmed,
    handleRestoreIds,
    handleClearRecycleBin,
    handleRemoveAll,
    SIMILARITY_THRESHOLD,
    // 文件夹
    openFolderModal,
    renamingFolderId,
    createFolderInline,
    startFolderInlineRename,
    commitFolderInlineRename,
    cancelFolderInlineRename,
    addToFolder,
    deleteFolderById,
    removeSelectedFromFolder,
    // 标签
    renameTagById,
    deleteTagById,
    // 智能夹
    openSmartAlbumModal,
    deleteSmartAlbumById,
    reverseImageSearch,
    // 批量
    handleConvertToWebP,
    convertTo,
    exportSelected,
    exportNow,
    exportCsv,
    // 锁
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
    handleTouchIdUnlock
  }
}

type Actions = ReturnType<typeof build>

let singleton: Actions | null = null

export function usePhotoActions(): Actions {
  if (!singleton) singleton = build()
  return singleton
}
