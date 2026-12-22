import { describe, it, expect } from 'vitest'
import type { PhotoFolder } from '@renderer/types/photo'
import {
  buildFolderIconMenuItems,
  buildFolderMoveMenuItems,
  buildFolderPasswordMenuItems,
  buildFolderSortMenuItems,
  isDescendantFolder
} from '../folderMenuModel'

function folder(partial: Partial<PhotoFolder> & Pick<PhotoFolder, 'id' | 'name'>): PhotoFolder {
  return {
    parentId: null,
    photoCount: 0,
    createdAt: 0,
    updatedAt: 0,
    ...partial
  }
}

const folders: PhotoFolder[] = [
  folder({ id: 'root', name: '根文件夹', parentId: null }),
  folder({ id: 'child', name: '子文件夹', parentId: 'root' }),
  folder({ id: 'grand', name: '孙文件夹', parentId: 'child' }),
  folder({ id: 'other', name: '其他', parentId: null })
]

describe('folderMenuModel · 文件夹右键菜单纯构建', () => {
  it('isDescendantFolder 沿 parentId 向上查祖先并防环', () => {
    expect(isDescendantFolder(folders, 'root', 'child')).toBe(true)
    expect(isDescendantFolder(folders, 'root', 'grand')).toBe(true)
    expect(isDescendantFolder(folders, 'child', 'grand')).toBe(true)
    expect(isDescendantFolder(folders, 'root', 'other')).toBe(false)
    expect(isDescendantFolder(folders, 'grand', 'root')).toBe(false)
  })

  it('移动子菜单排除自身与后代，当前父级与根目录按需禁用', () => {
    const items = buildFolderMoveMenuItems(folders, 'root', 'custom')
    expect(items.map((i) => i.key)).toEqual(['to-root', 'other'])
    expect(items[0].disabled).toBe(true)
    expect(items[1].disabled).toBe(false)

    const childItems = buildFolderMoveMenuItems(folders, 'grand', 'custom')
    expect(childItems.map((i) => i.key)).toEqual(['to-root', 'root', 'child', 'other'])
    expect(childItems[0].disabled).toBe(false)
    expect(childItems.find((i) => i.key === 'child')?.disabled).toBe(true)
  })

  it('排列子菜单当前项打勾', () => {
    const items = buildFolderSortMenuItems('name')
    expect(items.map((i) => i.key)).toEqual(['custom', 'name', 'created', 'modified'])
    expect(items.filter((i) => i.checked).map((i) => i.key)).toEqual(['name'])
  })

  it('图标子菜单当前图标打勾，无图标时勾选「无图标」', () => {
    expect(buildFolderIconMenuItems(undefined)[0]).toMatchObject({
      key: '__none',
      checked: true
    })
    const withIcon = buildFolderIconMenuItems('🎨')
    expect(withIcon[0].checked).toBe(false)
    expect(withIcon.find((i) => i.key === '🎨')?.checked).toBe(true)
  })

  it('密码子菜单：已设置时显示更改，未设置时禁用移除', () => {
    const unset = buildFolderPasswordMenuItems(false)
    expect(unset[0]).toMatchObject({ key: 'pw-set', label: '设置密码' })
    expect(unset[1].disabled).toBe(true)

    const set = buildFolderPasswordMenuItems(true)
    expect(set[0]).toMatchObject({ key: 'pw-set', label: '更改密码' })
    expect(set[1].disabled).toBe(false)
  })
})
