/**
 * Leaf 素材库 · 文件夹卡片动作层（特性：父文件夹视图的子文件夹卡片）
 *
 * 网格/列表里的文件夹卡片复用侧栏同款链路，本 composable 是它们的单点出口：
 * - openFolderView：双击进入 = 侧栏 openItem 的导航语义（含密码解锁前置）；
 * - openFolderCardMenu：右键菜单与侧栏文件夹菜单同口径（打开/快速访问/重命名/
 *   移动/显示子文件夹内容/密码保护/排列/图标/删除）；
 * - dropPhotosToFolderCard：拖拽落点 = 侧栏行 onDrop 同款（库内素材移入 +
 *   外部文件导入该文件夹，stopPropagation 防 window 级 drop 再导一遍）。
 *
 * 快速访问、排列方式与会话内解锁记录统一由 useFolderSharedState 持有，
 * 与 LibraryPanel 共享——侧栏与卡片任一入口改动都会即时联动。
 */
import { useContextMenu, type MenuItem } from '@composables/useContextMenu'
import { useRouter } from 'vue-router'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { usePhotoData } from './usePhotoData'
import { usePhotoActions } from './usePhotoActions'
import { usePhotoImport } from './usePhotoImport'
import { useDialogs } from './useDialogs'
import { useToast } from '@composables/useToast'
import { useFolderSharedState } from '../components/folderSharedState'
import {
  buildFolderIconMenuItems,
  buildFolderMoveMenuItems,
  buildFolderPasswordMenuItems,
  buildFolderSortMenuItems
} from '../components/folderMenuModel'
import { useFolderPasswordFlow } from './useFolderPasswordFlow'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式 API 返回对象由实现推导
export function useFolderCardActions() {
  const menu = useContextMenu()
  const router = useRouter()
  const tabs = useLibraryTabs()
  const data = usePhotoData()
  const actions = usePhotoActions()
  const photoImport = usePhotoImport()
  const { requestPrompt } = useDialogs()
  const {
    quickAccessIds,
    folderSort,
    unlockedFolderIds,
    toggleQuickAccess,
    setFolderSort,
    markFolderUnlocked
  } = useFolderSharedState()
  const { setOrChangePassword, removePassword } = useFolderPasswordFlow()

  /** 与侧栏 openItem 同款的导航（folder:id 视图 + 回图库路由） */
  function navigateToFolder(fid: string): void {
    const folder = data.folders.value.find((f) => f.id === fid)
    tabs.setView(`folder:${fid}`, folder?.name ?? '文件夹')
    router.push('/photos').catch(() => {
      /* 已在图库 */
    })
  }

  /** 双击进入：带密码的文件夹先解锁（与侧栏共享会话解锁记录） */
  function openFolderView(fid: string): void {
    const folder = data.folders.value.find((f) => f.id === fid)
    if (folder?.hasPassword && !unlockedFolderIds.value.has(fid)) {
      requestPrompt({
        title: `「${folder.name}」已加密`,
        label: '输入文件夹密码',
        initialValue: '',
        confirmLabel: '解锁',
        onSubmit: async (pw) => {
          const ok = await window.api.photos.verifyFolderPassword(fid, pw)
          if (ok) {
            markFolderUnlocked(fid)
            navigateToFolder(fid)
          } else {
            useToast().error('密码错误')
          }
        }
      })
      return
    }
    navigateToFolder(fid)
  }

  /** 锁定文件夹的重命名/删除：先解锁再执行（侧栏菜单同款门禁） */
  function withFolderUnlock(fid: string, run: () => void): void {
    const folder = data.folders.value.find((f) => f.id === fid)
    if (folder?.hasPassword && !unlockedFolderIds.value.has(fid)) {
      requestPrompt({
        title: `「${folder.name}」已加密`,
        label: '输入文件夹密码',
        initialValue: '',
        confirmLabel: '解锁',
        onSubmit: async (pw) => {
          const ok = await window.api.photos.verifyFolderPassword(fid, pw)
          if (!ok) {
            useToast().error('密码错误')
            return
          }
          markFolderUnlocked(fid)
          run()
        }
      })
      return
    }
    run()
  }

  /** 「在父文件夹显示子文件夹内容」= 该文件夹的 includeSubfolders 视图覆盖翻转 */
  function toggleFolderIncludesSubfolders(fid: string): void {
    const f = data.folders.value.find((x) => x.id === fid)
    if (!f) return
    const display: Record<string, boolean> = {}
    if (f.viewDisplay) {
      try {
        Object.assign(display, JSON.parse(f.viewDisplay) as Record<string, boolean>)
      } catch {
        /* 容错 */
      }
    }
    display.includeSubfolders = !display.includeSubfolders
    void window.api.photos
      .setFolderViewSettings(fid, {
        layout: f.viewLayout ?? null,
        sort: f.viewSort ?? null,
        display: JSON.stringify(display)
      })
      .then(() => data.loadFolders())
      .catch((err: Error) => useToast().error('设置失败', { description: err.message }))
  }

  function moveFolder(fid: string, target: string | null): void {
    void window.api.photos
      .movePhotoFolder(fid, target)
      .then(() => {
        void data.loadFolders()
        useToast().success(target ? '文件夹已移动' : '已移动到根目录')
      })
      .catch((err: Error) => useToast().error('移动失败', { description: err.message }))
  }

  /** 卡片右键菜单（与侧栏 openFolderMenu 同口径） */
  function openFolderCardMenu(fid: string, x: number, y: number): void {
    const folder = data.folders.value.find((f) => f.id === fid)
    const hasPw = folder?.hasPassword === true
    const inQuick = quickAccessIds.value.has(fid)
    const items: MenuItem[] = [
      { key: 'open', label: '打开', icon: 'ic-arrow-right' },
      { key: 'd0', divider: true },
      {
        key: 'quick',
        label: inQuick ? '从"快速访问"移除' : '添加至"快速访问"',
        icon: 'context-menu/ic-favorite-add'
      },
      { key: 'd1', divider: true },
      { key: 'rename', label: '重命名', icon: 'context-menu/ic-rename', shortcut: '⌘R' },
      {
        key: 'move',
        label: '移动文件夹',
        icon: 'context-menu/ic-folder-move',
        children: buildFolderMoveMenuItems(data.folders.value, fid, folderSort.value)
      },
      {
        key: 'show-sub',
        label: '在父文件夹显示子文件夹内容',
        icon: 'context-menu/ic-folder-show-sub-folder-content',
        checked: folder?.viewDisplay
          ? (() => {
              try {
                return (
                  (JSON.parse(folder.viewDisplay) as Record<string, boolean>).includeSubfolders ===
                  true
                )
              } catch {
                return false
              }
            })()
          : false
      },
      {
        key: 'password',
        label: '密码保护',
        icon: 'context-menu/ic-password',
        children: buildFolderPasswordMenuItems(hasPw)
      },
      {
        key: 'sort',
        label: '排列',
        icon: 'context-menu/ic-order-by',
        children: buildFolderSortMenuItems(folderSort.value)
      },
      {
        key: 'folder-icon',
        label: '文件夹图标',
        icon: 'context-menu/ic-emoji',
        grid: true,
        children: buildFolderIconMenuItems(folder?.icon)
      },
      { key: 'd2', divider: true },
      {
        key: 'delete',
        label: '删除文件夹',
        icon: 'context-menu/ic-folder-remove',
        shortcut: '⌘⌫',
        danger: true
      }
    ]
    menu.open(
      x,
      y,
      items,
      (key) => {
        if (key === 'open') openFolderView(fid)
        else if (key === 'quick') {
          toggleQuickAccess(fid)
          useToast().success(
            quickAccessIds.value.has(fid) ? '已添加至快速访问' : '已从快速访问移除'
          )
        } else if (key === 'show-sub') toggleFolderIncludesSubfolders(fid)
        else if (key === 'rename') withFolderUnlock(fid, () => actions.startFolderInlineRename(fid))
        else if (key === 'delete')
          withFolderUnlock(fid, () => actions.deleteFolderById(fid, folder?.name ?? '文件夹'))
        else if (key.startsWith('sub:move:')) {
          const target = key.slice('sub:move:'.length)
          moveFolder(fid, target === 'to-root' ? null : target)
        } else if (key.startsWith('sub:password:')) {
          if (key.endsWith(':pw-set')) setOrChangePassword(fid, hasPw, () => data.loadFolders())
          else if (key.endsWith(':pw-remove')) removePassword(fid, () => data.loadFolders())
        } else if (key.startsWith('sub:sort:')) {
          const mode = key.slice('sub:sort:'.length)
          if (mode === 'name' || mode === 'created' || mode === 'modified' || mode === 'custom') {
            setFolderSort(mode)
          }
        } else if (key.startsWith('sub:folder-icon:')) {
          const emoji = key.slice('sub:folder-icon:'.length)
          void window.api.photos
            .setFolderIcon(fid, emoji === '__none' ? null : emoji)
            .then(() => data.loadFolders())
            .catch((err: Error) => useToast().error('设置失败', { description: err.message }))
        }
      },
      { searchable: true }
    )
  }

  /** 库内素材载荷判定（侧栏 hasPhotoPayload 同款） */
  function hasPhotoPayload(e: DragEvent): boolean {
    return e.dataTransfer?.types.includes('application/x-leaf-photos') === true
  }

  /** 拖拽落到卡片：库内素材移入该文件夹；外部文件导入该文件夹（侧栏 onDrop 同款） */
  function dropPhotosToFolderCard(fid: string, e: DragEvent): void {
    if (!hasPhotoPayload(e)) {
      if (e.dataTransfer?.types.includes('Files')) {
        e.stopPropagation()
        void photoImport.dropFilesTo(e, fid)
      }
      return
    }
    e.preventDefault()
    const raw = e.dataTransfer?.getData('application/x-leaf-photos')
    if (!raw) return
    let ids: string[] = []
    try {
      ids = JSON.parse(raw) as string[]
    } catch {
      return
    }
    if (ids.length === 0) return
    actions.addToFolder(fid, ids)
  }

  return {
    openFolderView,
    openFolderCardMenu,
    hasPhotoPayload,
    dropPhotosToFolderCard
  }
}
