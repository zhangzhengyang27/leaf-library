/**
 * 文件夹右键菜单的纯构建逻辑：侧栏与子文件夹卡片共用，保证两处菜单项与禁态同口径。
 */
import type { MenuItem } from '@composables/useContextMenu'
import type { PhotoFolder } from '../../../types/photo'
import { FOLDER_ICON_EMOJIS, sortFolderList, type FolderSortMode } from './libraryPanelModel'

/** fid 是否为 targetId 的祖先（移动子菜单排除自身后代，防环） */
export function isDescendantFolder(folders: PhotoFolder[], targetId: string, fid: string): boolean {
  let pid: string | null | undefined = fid
  const seen = new Set<string>()
  while (pid && !seen.has(pid)) {
    if (pid === targetId) return true
    seen.add(pid)
    pid = folders.find((f) => f.id === pid)?.parentId ?? null
  }
  return false
}

/** 「移动文件夹」子菜单：根目录 + 排除自身与后代的全部文件夹 */
export function buildFolderMoveMenuItems(
  folders: PhotoFolder[],
  fid: string,
  sortMode: FolderSortMode
): MenuItem[] {
  const folder = folders.find((f) => f.id === fid)
  return [
    {
      key: 'to-root',
      label: '移动到根目录',
      icon: 'context-menu/ic-folder-move',
      disabled: (folder?.parentId ?? null) === null
    },
    ...sortFolderList(folders, sortMode)
      .filter((f) => f.id !== fid && !isDescendantFolder(folders, fid, f.id))
      .map((f) => ({
        key: f.id,
        label: f.name,
        icon: 'context-menu/ic-search-scope-folder',
        disabled: (folder?.parentId ?? null) === f.id
      }))
  ]
}

export function buildFolderSortMenuItems(mode: FolderSortMode): MenuItem[] {
  const labels: Record<FolderSortMode, string> = {
    custom: '自定义',
    name: '名称',
    created: '添加日期',
    modified: '修改日期'
  }
  return (['custom', 'name', 'created', 'modified'] as const).map((m) => ({
    key: m,
    label: labels[m],
    checked: mode === m
  }))
}

export function buildFolderIconMenuItems(currentIcon: string | undefined): MenuItem[] {
  return [
    {
      key: '__none',
      label: '无图标',
      icon: 'context-menu/ic-folder-remove',
      checked: !currentIcon
    },
    ...FOLDER_ICON_EMOJIS.map((em) => ({
      key: em,
      label: em,
      checked: currentIcon === em
    }))
  ]
}

export function buildFolderPasswordMenuItems(hasPassword: boolean): MenuItem[] {
  return [
    {
      key: 'pw-set',
      label: hasPassword ? '更改密码' : '设置密码',
      icon: 'context-menu/ic-password'
    },
    {
      key: 'pw-remove',
      label: '移除密码',
      icon: 'context-menu/ic-file-remove-folder',
      disabled: !hasPassword
    }
  ]
}
