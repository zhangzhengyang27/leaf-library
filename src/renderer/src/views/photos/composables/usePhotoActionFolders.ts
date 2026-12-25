/**
 * 素材操作层 · 文件夹 CRUD / 行内重命名 / 拖入移出 / 删除撤销（从 usePhotoActions 拆出）。
 */
import { ref, type Ref } from 'vue'
import { useToast } from '@composables/useToast'
import { toastError } from '@composables/useErrorToast'
import { playNotificationSound } from '@composables/useNotificationSounds'
import type { useLibraryTabs } from '@renderer/stores/libraryTabs'
import type { usePhotoData } from './usePhotoData'
import type { usePhotoFilters } from './usePhotoFilters'
import type { useDialogs } from './useDialogs'
import type { useOperationLog } from './useOperationLog'

const toast = useToast()

export interface PhotoActionFoldersDeps {
  tabs: ReturnType<typeof useLibraryTabs>
  data: ReturnType<typeof usePhotoData>
  filters: ReturnType<typeof usePhotoFilters>
  requestConfirm: ReturnType<typeof useDialogs>['requestConfirm']
  operationLog: ReturnType<typeof useOperationLog>
  folderModalOpen: Ref<boolean>
  renamingFolderId: Ref<string | null>
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoActionFolders(deps: PhotoActionFoldersDeps) {
  const { tabs, data, filters, requestConfirm, folderModalOpen, renamingFolderId } = deps

  /** 三轮 G10：新建子文件夹时预选的父级（FolderModal initialParent） */
  const folderModalParentId = ref<string | null>(null)

  function openFolderModal(parentId?: string): void {
    folderModalParentId.value = parentId ?? null
    folderSettingsId.value = null
    folderModalOpen.value = true
  }

  /** 十二轮：打开文件夹设置（Eagle 空白区右键「打开文件夹设置…」） */
  const folderSettingsId = ref<string | null>(null)
  function openFolderSettings(folderId: string | null): void {
    if (!folderId) return
    folderSettingsId.value = folderId
    folderModalOpen.value = true
  }

  /** 二十四轮（Eagle 实测）：「+」/ 右键新建 / ⌘⇧N 均无弹窗——立即创建
   *  「未命名文件夹」，侧栏该行进入行内重命名，视图自动跳入新文件夹。
   *  parentId 缺省 = 根级（Eagle：「+」始终在根目录创建，嵌套走右键「新增子文件夹」） */
  async function createFolderInline(parentId?: string | null): Promise<void> {
    const target = parentId ?? null
    try {
      const folder = await window.api.photos.createPhotoFolder('未命名文件夹', target)
      // B-03：新文件夹继承当前生效视图（布局/排序/显示），不再让用户重复设置
      try {
        await window.api.photos.setFolderViewSettings(folder.id, {
          layout: filters.viewLayout.value,
          sort: filters.viewSortBy.value,
          display: JSON.stringify(filters.viewDisplay.value)
        })
      } catch (error) {
        console.warn('[folders] 继承视图设置失败:', error)
      }
      await data.loadFolders()
      renamingFolderId.value = folder.id
    } catch (error) {
      toastError('创建文件夹失败', error)
    }
  }

  /** 右键「重命名」→ 侧栏行内编辑（Eagle ⌘R 行为） */
  function startFolderInlineRename(fid: string): void {
    renamingFolderId.value = fid
  }

  /** 行内重命名提交（Eagle：Enter/失焦提交；空值或未变视为放弃） */
  async function commitFolderInlineRename(fid: string, rawName: string): Promise<void> {
    const folder = data.folders.value.find((f) => f.id === fid)
    renamingFolderId.value = null
    if (!folder) return
    const trimmed = rawName.trim()
    if (!trimmed || trimmed === folder.name) return
    try {
      await window.api.photos.renamePhotoFolder(fid, trimmed)
      await data.loadFolders()
      tabs.retitleByViewPrefix('folder:', fid, trimmed)
      toast.success(`「${folder.name}」已重命名为「${trimmed}」`, {
        action: { label: '撤销', onClick: () => void revertFolderRename(fid, folder.name) }
      })
    } catch (error) {
      toastError('重命名失败', error)
    }
  }

  /** 重命名 toast 的「撤销」：改回原名 */
  async function revertFolderRename(fid: string, originalName: string): Promise<void> {
    try {
      await window.api.photos.renamePhotoFolder(fid, originalName)
      await data.loadFolders()
      tabs.retitleByViewPrefix('folder:', fid, originalName)
    } catch (error) {
      toastError('撤销失败', error)
    }
  }

  /** 行内重命名取消（Eagle：ESC 退出编辑，保留当前名称） */
  function cancelFolderInlineRename(): void {
    renamingFolderId.value = null
  }

  function addToFolder(folderId: string, photoIds: string[]): void {
    if (photoIds.length === 0) return
    void window.api.photos
      .assignPhotosToFolder(folderId, photoIds)
      .then(() => {
        data.loadFolders()
        // 加入文件夹后变为「已分类」，刷新固定入口的未分类池
        data.loadUnsorted()
        void data.refreshFolderPhotos(folderId)
      })
      .catch((error: Error) => {
        toastError('加入文件夹失败', error)
      })
  }

  /**
   * Eagle `dialog.removeFolder` 口径（本机 4.0.0 bundle 取证，旧注释「Eagle 无确认弹窗」取错了）：
   * 文件夹有素材或有子文件夹才弹确认，勾选框「把文件夹内项目丢到回收站」默认勾选；
   * 确认后整棵子树连带删除，素材走软删除进回收站（磁盘原文件不动）。
   */
  function deleteFolderById(folderId: string, name: string): void {
    void (async () => {
      try {
        const doomed = folderSubtreeIds(folderId)
        const impact = await window.api.photos.getFolderDeleteImpact(folderId)
        if (!impact) {
          toast.error('删除失败', { description: '文件夹不存在或已被删除' })
          return
        }
        // 空文件夹（无子文件夹、无素材）保持 Eagle 的“不弹确认”行为
        if (impact.folderCount <= 1 && impact.photoCount === 0 && impact.trashedPhotoCount === 0) {
          await runFolderDelete(folderId, name, false, doomed)
          return
        }

        const lines = [
          `将删除「${name}」${impact.childFolderCount > 0 ? `及 ${impact.childFolderCount} 个子文件夹` : ''}。`,
          `子树内共 ${impact.photoCount} 个素材${impact.photoCount > 0 ? '，会按下方选项处理' : ''}。`
        ]
        if (impact.trashedPhotoCount > 0) {
          lines.push(`另有 ${impact.trashedPhotoCount} 个已在回收站的素材会脱离文件夹。`)
        }
        lines.push('删除后 10 秒内可在提示条里撤销。')

        requestConfirm(
          '删除文件夹',
          lines.join('\n'),
          '确认删除',
          async (toTrash) => {
            await runFolderDelete(folderId, name, toTrash, doomed)
          },
          { label: '把文件夹内项目丢到回收站', checked: true }
        )
      } catch (error) {
        toastError('删除失败', error)
      }
    })()
  }

  /** 自身 + 全部后代（子文件夹随父级一起删，不再上提） */
  function folderSubtreeIds(rootId: string): string[] {
    const out = new Set<string>([rootId])
    let grew = true
    while (grew) {
      grew = false
      for (const f of data.folders.value) {
        if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
          out.add(f.id)
          grew = true
        }
      }
    }
    return [...out]
  }

  async function runFolderDelete(
    folderId: string,
    name: string,
    toTrash: boolean,
    doomed: string[]
  ): Promise<void> {
    const folder = data.folders.value.find((f) => f.id === folderId)
    // 前一个同级（删除后选中项的落点，对齐 Eagle）
    const siblings = data.folders.value.filter(
      (f) => (f.parentId ?? null) === (folder?.parentId ?? null)
    )
    const idx = siblings.findIndex((f) => f.id === folderId)
    const prevSibling = idx > 0 ? siblings[idx - 1] : null
    const wasActive = tabs.activeView === `folder:${folderId}`
    try {
      const result = await window.api.photos.deletePhotoFolder(folderId, toTrash)
      if (!result.ok) {
        toast.error('删除失败', { description: '文件夹不存在或已被删除' })
        return
      }
      playNotificationSound('delete-folder')
      // 整棵子树的视图都要失效（含停在子文件夹里的标签页）
      tabs.invalidateViews((v) => v.startsWith('folder:') && doomed.includes(v.slice(7)))
      if (wasActive && prevSibling) {
        // Eagle：删除后选中项落到前一个同级文件夹
        tabs.setView(`folder:${prevSibling.id}`, prevSibling.name)
      }
      await data.loadFolders()
      if (toTrash) {
        await data.loadRecycleBin()
        await data.loadPhotos()
      } else {
        await data.loadUnsorted()
      }

      const count = result.impact?.photoCount ?? 0
      const token = result.undoToken
      toast.success(`「${name}」已删除`, {
        description: toTrash
          ? count > 0
            ? `文件夹内 ${count} 个素材已移入回收站`
            : '文件夹已删除'
          : count > 0
            ? `文件夹内 ${count} 个素材已归入未分类`
            : '文件夹已删除',
        duration: token ? 10_000 : 3_000,
        action: token
          ? {
              label: '撤销',
              onClick: () => {
                void undoFolderDelete(token, folderId, name, wasActive)
              }
            }
          : undefined
      })
    } catch (error) {
      toastError('删除失败', error)
    }
  }

  /** B-02：10 秒撤销窗口内恢复文件夹树、素材归属与自由网格坐标 */
  async function undoFolderDelete(
    undoToken: string,
    folderId: string,
    name: string,
    wasActive: boolean
  ): Promise<void> {
    try {
      const ok = await window.api.photos.restorePhotoFolder(undoToken)
      if (!ok) {
        toast.error('撤销失败', {
          description: '撤销窗口已过，或文件夹已被重新创建'
        })
        return
      }
      await data.loadFolders()
      await data.loadPhotos()
      await data.loadRecycleBin()
      await data.loadUnsorted()
      if (wasActive) tabs.setView(`folder:${folderId}`, name)
      toast.success(`已恢复「${name}」`)
    } catch (error) {
      toastError('撤销失败', error)
    }
  }

  function removeSelectedFromFolder(folderId: string, ids: string[]): void {
    if (ids.length === 0) return
    const folder = data.folders.value.find((f) => f.id === folderId)
    requestConfirm(
      '移出文件夹',
      `把 ${ids.length} 项移出「${folder?.name ?? '文件夹'}」吗？\n\n素材保留在图库中，仅变为未分组。`,
      '移出',
      async () => {
        await window.api.photos.assignPhotosToFolder(null, ids)
        await data.loadFolders()
        // 移出文件夹后变回「未分类」，刷新固定入口的未分类池
        await data.loadUnsorted()
        await data.refreshFolderPhotos(folderId)
        toast.success('已移出文件夹')
      }
    )
  }

  return {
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
  }
}
