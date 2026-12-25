/**
 * 素材视图共享的文件夹状态：侧栏（LibraryPanel）与子文件夹卡片（FolderCard）共用同一份
 * 快速访问、排列方式与会话内解锁记录，避免「侧栏改了卡片不联动 / 卡片解锁侧栏仍问密码」。
 */
import { ref, type Ref } from 'vue'
import type { PhotoFolder } from '../../../types/photo'
import {
  QUICK_KEY,
  loadStringSet,
  toggleStoredSet,
  loadFolderSort,
  saveFolderSort,
  sortFolderList as sortFolderListWithMode,
  type FolderSortMode
} from './libraryPanelModel'

function safeLoadFolderSort(): FolderSortMode {
  try {
    return loadFolderSort()
  } catch {
    return 'custom'
  }
}

const quickAccessIds = ref<Set<string>>(loadStringSet(QUICK_KEY))
const folderSort = ref<FolderSortMode>(safeLoadFolderSort())
const unlockedFolderIds = ref<Set<string>>(new Set())

export interface FolderSharedState {
  quickAccessIds: Ref<Set<string>>
  folderSort: Ref<FolderSortMode>
  unlockedFolderIds: Ref<Set<string>>
  toggleQuickAccess: (fid: string) => void
  setFolderSort: (mode: FolderSortMode) => void
  sortFolderList: (list: PhotoFolder[]) => PhotoFolder[]
  markFolderUnlocked: (fid: string) => void
}

export function useFolderSharedState(): FolderSharedState {
  function toggleQuickAccess(fid: string): void {
    quickAccessIds.value = toggleStoredSet(QUICK_KEY, quickAccessIds.value, fid)
  }
  function setFolderSort(mode: FolderSortMode): void {
    folderSort.value = mode
    saveFolderSort(mode)
  }
  function sortFolderList(list: PhotoFolder[]): PhotoFolder[] {
    return sortFolderListWithMode(list, folderSort.value)
  }
  function markFolderUnlocked(fid: string): void {
    if (unlockedFolderIds.value.has(fid)) return
    unlockedFolderIds.value = new Set([...unlockedFolderIds.value, fid])
  }
  return {
    quickAccessIds,
    folderSort,
    unlockedFolderIds,
    toggleQuickAccess,
    setFolderSort,
    sortFolderList,
    markFolderUnlocked
  }
}

/** 测试隔离：重新读取 localStorage 并清空会话解锁记录 */
export function resetFolderSharedStateForTests(): void {
  quickAccessIds.value = loadStringSet(QUICK_KEY)
  folderSort.value = safeLoadFolderSort()
  unlockedFolderIds.value = new Set()
}
