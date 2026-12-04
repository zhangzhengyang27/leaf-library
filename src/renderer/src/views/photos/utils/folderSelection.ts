/**
 * B-12：子文件夹卡片多选/连选（纯函数）。
 *
 * 语义对齐素材网格：
 * - 普通点击 = 单选并设锚点
 * - ⌘/Ctrl 点击 = 切换该项，锚点移到该项
 * - Shift 点击 = 从锚点到当前项的可见顺序范围（含两端），当前项成为主选中
 * - 锚点不在当前可见列表 / 未设锚点 = 退化为单选
 */
export interface FolderSelectModifiers {
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
}

export interface FolderSelectionState {
  ids: string[]
  primaryId: string | null
  anchorId: string | null
}

export function resolveFolderSelection(params: {
  folders: Array<{ id: string }>
  currentIds: string[]
  currentPrimaryId: string | null
  anchorId: string | null
  clickedId: string
  modifiers?: FolderSelectModifiers
}): FolderSelectionState {
  const { folders, currentIds, currentPrimaryId, anchorId, clickedId, modifiers = {} } = params
  const clickedIndex = folders.findIndex((f) => f.id === clickedId)
  if (clickedIndex < 0) {
    return { ids: currentIds, primaryId: currentPrimaryId, anchorId }
  }

  if (modifiers.shiftKey && anchorId) {
    const anchorIndex = folders.findIndex((f) => f.id === anchorId)
    if (anchorIndex >= 0) {
      const from = Math.min(anchorIndex, clickedIndex)
      const to = Math.max(anchorIndex, clickedIndex)
      return {
        ids: folders.slice(from, to + 1).map((f) => f.id),
        primaryId: clickedId,
        anchorId
      }
    }
  }

  if (modifiers.metaKey || modifiers.ctrlKey) {
    const set = new Set(currentIds)
    if (set.has(clickedId)) {
      set.delete(clickedId)
      return {
        ids: Array.from(set),
        primaryId:
          currentPrimaryId === clickedId ? (Array.from(set).at(-1) ?? null) : currentPrimaryId,
        anchorId: clickedId
      }
    }
    set.add(clickedId)
    return { ids: Array.from(set), primaryId: clickedId, anchorId: clickedId }
  }

  return { ids: [clickedId], primaryId: clickedId, anchorId: clickedId }
}
