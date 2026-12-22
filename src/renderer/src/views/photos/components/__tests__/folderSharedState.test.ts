// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { PhotoFolder } from '@renderer/types/photo'
import { QUICK_KEY, FOLDER_SORT_KEY } from '../libraryPanelModel'
import { resetFolderSharedStateForTests, useFolderSharedState } from '../folderSharedState'

function folder(id: string, name: string, createdAt: number, updatedAt: number): PhotoFolder {
  return { id, name, parentId: null, photoCount: 0, createdAt, updatedAt }
}

describe('folderSharedState · 侧栏与卡片共享文件夹状态', () => {
  beforeEach(() => {
    localStorage.clear()
    resetFolderSharedStateForTests()
  })

  it('快速访问写入 localStorage 且同一 ref 在两侧共享', () => {
    const a = useFolderSharedState()
    const b = useFolderSharedState()
    a.toggleQuickAccess('f1')
    expect(b.quickAccessIds.value.has('f1')).toBe(true)
    expect(JSON.parse(localStorage.getItem(QUICK_KEY) ?? '[]')).toEqual(['f1'])

    b.toggleQuickAccess('f1')
    expect(a.quickAccessIds.value.has('f1')).toBe(false)
  })

  it('排列方式持久化并同步到排序结果', () => {
    const state = useFolderSharedState()
    const list = [folder('a', '乙', 10, 30), folder('b', '甲', 20, 10)]
    state.setFolderSort('name')
    expect(localStorage.getItem(FOLDER_SORT_KEY)).toBe('name')
    expect(state.sortFolderList(list).map((f) => f.id)).toEqual(['b', 'a'])

    state.setFolderSort('created')
    expect(state.sortFolderList(list).map((f) => f.id)).toEqual(['b', 'a'])
    state.setFolderSort('modified')
    expect(state.sortFolderList(list).map((f) => f.id)).toEqual(['a', 'b'])
  })

  it('解锁记录在侧栏与卡片之间共享（同会话内不再重复问密码）', () => {
    const card = useFolderSharedState()
    const panel = useFolderSharedState()
    card.markFolderUnlocked('folder-1')
    expect(panel.unlockedFolderIds.value.has('folder-1')).toBe(true)
    card.markFolderUnlocked('folder-1')
    expect(panel.unlockedFolderIds.value.size).toBe(1)
  })
})
