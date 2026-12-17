/**
 * LibraryPanel · 侧栏树模型、排序与 localStorage 持久化（无组件状态）。
 * 从 LibraryPanel.vue 拆出，行为保持不变。
 */
import type { PhotoFolder, SmartAlbum } from '../../../types/photo'

export interface TreeItem {
  key: string
  view: string
  title: string
  icon: string
  count?: number
  color?: string | null
  /** 为 true 时用 color 给图标染色（如文件夹）；为 false/缺省则 color 仅渲染为色点 */
  tintIcon?: boolean
  /** R5 文件夹封面缩略图（存在时替代图标） */
  coverUrl?: string
  /** 二十四轮：emoji 图标（Eagle 文件夹图标，存在时替代图形图标） */
  emoji?: string
}

export interface FlatSmart {
  item: TreeItem
  depth: number
  hasChildren: boolean
  expanded: boolean
}

export interface FlatFolder {
  item: TreeItem
  depth: number
  hasChildren: boolean
  expanded: boolean
}

export type FolderSortMode = 'custom' | 'name' | 'created' | 'modified'

export const SMART_EXPANDED_KEY = 'leaf.sidebar-smart-expanded'
export const QUICK_KEY = 'leaf.quick-access'
export const FOLDER_SORT_KEY = 'leaf.folder-sort'
export const EXPANDED_KEY = 'leaf.sidebar-folder-expanded'
export const COLLAPSED_KEY = 'leaf.sidebar-collapsed'
export const SIDEBAR_VIS_KEY = 'leaf.sidebar-visibility'

export const EAGLE_FOLDER_COLOR = '#64748b'

export function loadStringSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    return new Set<string>(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set<string>()
  }
}

export function saveStringSet(key: string, set: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...set]))
  } catch {
    /* ignore */
  }
}

export function toggleStoredSet(key: string, current: Set<string>, id: string): Set<string> {
  const next = new Set(current)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  saveStringSet(key, next)
  return next
}

export function loadFolderSort(): FolderSortMode {
  const raw = localStorage.getItem(FOLDER_SORT_KEY)
  return raw === 'name' || raw === 'created' || raw === 'modified' ? raw : 'custom'
}

export function saveFolderSort(mode: FolderSortMode): void {
  try {
    localStorage.setItem(FOLDER_SORT_KEY, mode)
  } catch {
    /* ignore */
  }
}

export function sortFolderList(list: PhotoFolder[], mode: FolderSortMode): PhotoFolder[] {
  const arr = [...list]
  if (mode === 'name') arr.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  else if (mode === 'created') arr.sort((a, b) => b.createdAt - a.createdAt)
  else if (mode === 'modified') arr.sort((a, b) => b.updatedAt - a.updatedAt)
  return arr
}

export function loadSidebarVis(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(SIDEBAR_VIS_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

export function makeSmartTreeItem(a: SmartAlbum, count?: number): TreeItem {
  return {
    key: `smart:${a.id}`,
    view: `smart:${a.id}`,
    title: a.name,
    icon: 'ic_smart-folder',
    count
  }
}

/** 智能夹树：按 parentId 递归拍平；仅展开的节点递归子级（Eagle 逐行折叠）。 */
export function buildSmartTree(
  albums: SmartAlbum[],
  counts: Record<string, number> | undefined,
  expandedIds: Set<string>
): FlatSmart[] {
  const live = new Set(albums.map((a) => a.id))
  const byParent = new Map<string | null, SmartAlbum[]>()
  for (const a of albums) {
    const key = a.parentId !== null && live.has(a.parentId) ? a.parentId : null
    const bucket = byParent.get(key)
    if (bucket) bucket.push(a)
    else byParent.set(key, [a])
  }
  const out: FlatSmart[] = []
  const placed = new Set<string>()
  const walk = (parentId: string | null, depth: number): void => {
    for (const a of byParent.get(parentId) ?? []) {
      if (placed.has(a.id)) continue
      placed.add(a.id)
      const hasChildren = (byParent.get(a.id) ?? []).length > 0
      const expanded = expandedIds.has(a.id)
      out.push({ item: makeSmartTreeItem(a, counts?.[a.id]), depth, hasChildren, expanded })
      if (expanded) walk(a.id, depth + 1)
    }
  }
  walk(null, 0)
  for (const a of albums) {
    if (!placed.has(a.id)) {
      placed.add(a.id)
      out.push({
        item: makeSmartTreeItem(a, counts?.[a.id]),
        depth: 0,
        hasChildren: false,
        expanded: false
      })
    }
  }
  return out
}

/** 文件夹树：按 parentId 递归拍平；同级按「排列」排序（自定义 = 数据库顺序） */
export function buildFolderTree(args: {
  folders: PhotoFolder[]
  expandedIds: Set<string>
  unlockedFolderIds: Set<string>
  sortMode: FolderSortMode
}): FlatFolder[] {
  const { folders, expandedIds, unlockedFolderIds, sortMode } = args
  const byParent = new Map<string | null, PhotoFolder[]>()
  for (const f of folders) {
    const key = f.parentId ?? null
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(f)
  }
  const out: FlatFolder[] = []
  const walk = (parentId: string | null, depth: number): void => {
    for (const f of sortFolderList(byParent.get(parentId) ?? [], sortMode)) {
      const children = byParent.get(f.id) ?? []
      const expanded = expandedIds.has(f.id)
      out.push({
        item: {
          key: `folder:${f.id}`,
          view: `folder:${f.id}`,
          title: f.hasPassword && !unlockedFolderIds.has(f.id) ? `${f.name} 🔒` : f.name,
          icon: 'ic_folder-close',
          count: f.photoCount,
          color: f.color ?? EAGLE_FOLDER_COLOR,
          tintIcon: true,
          coverUrl: f.coverPhotoId ? `thumb://256/${f.coverPhotoId}` : undefined,
          emoji: f.icon
        },
        depth,
        hasChildren: children.length > 0,
        expanded
      })
      if (expanded) walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

export const FOLDER_COLORS: Array<{ key: string; hex: string }> = [
  { key: '无颜色', hex: '#e8e8e8' },
  { key: '红', hex: '#e54545' },
  { key: '橙', hex: '#f29a3a' },
  { key: '黄', hex: '#e8c93a' },
  { key: '绿', hex: '#5bb85d' },
  { key: '青', hex: '#3ac9d9' },
  { key: '蓝', hex: '#3a7af2' },
  { key: '紫', hex: '#9a5bf2' },
  { key: '粉', hex: '#f25bc8' }
]

/** 二十四轮：folder-icon 子菜单的 emoji 候选（Eagle 文件夹图标▸） */
export const FOLDER_ICON_EMOJIS = [
  '📁',
  '📂',
  '🗂️',
  '📅',
  '📷',
  '🎨',
  '🎬',
  '🎵',
  '💼',
  '🏠',
  '⭐',
  '❤️',
  '🔥',
  '📚',
  '💡',
  '🛠️'
]
