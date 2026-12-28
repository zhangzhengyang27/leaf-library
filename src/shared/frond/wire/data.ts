/**
 * 数据域线格式类型（N6）：标签 / 提醒 / 笔记 / 片段 / 文件夹。
 *
 * 这些形状同时是 SQLite 行映射后的业务对象与 IPC 返回值；主进程仓库从这里
 * import 后原路 re-export，避免 shared 反向依赖 src/main。
 */

// ─────────── 标签 ───────────

export interface Tag {
  id: string
  name: string
  color?: string | null
  /** 六期标签分组：父标签 id（null=顶层） */
  parentId?: string | null
  usageCount?: number
  createdAt: number
}

// ─────────── 提醒 ───────────

export interface Reminder {
  id: string
  title: string
  notes: string
  dueAt: number | null
  remindAt: number | null
  isCompleted: boolean
  isDeleted: boolean
  completedAt: number | null
  /** 最后一次发送通知的时间，NULL 表示从未通知过 */
  notifiedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface ReminderFilter {
  isCompleted?: boolean
  isDeleted?: boolean
  search?: string
  /** 只返回 remind_at <= 此时间戳的未完成提醒（用于定时通知扫描） */
  dueBefore?: number
}

// ─────────── 笔记 ───────────

export interface Note {
  id: string
  title: string
  content: string
  folderId: string | null
  isPinned: boolean
  isDeleted: boolean
  createdAt: number
  updatedAt: number
}

export interface NoteFolder {
  id: string
  name: string
  position: number
  createdAt: number
  updatedAt: number
}

export interface NoteFilter {
  folderId?: string | null
  isPinned?: boolean
  isDeleted?: boolean
  search?: string
}

// ─────────── 片段 ───────────

export type SnippetContentType = 'text' | 'rich'

export interface SnippetContent {
  id: string
  label: string
  value: string
  language: string
  /** 'rich' 时 value 为 HTML 源，扩展走剪贴板 text/html 双格式粘贴 */
  contentType?: SnippetContentType
}

export interface Snippet {
  id: string
  name: string
  description?: string | undefined
  contents: SnippetContent[]
  /** 文本扩展触发词（M5.1，如 ";brb"）；空 = 不参与全局扩展 */
  trigger?: string
  folderId?: string | null | undefined
  tagIds: string[]
  isDeleted: boolean
  isFavorites: boolean
  createdAt: number
  updatedAt: number
}

export interface SnippetFilter {
  folderId?: string | null | undefined
  tagId?: string
  isFavorites?: boolean
  isDeleted?: boolean
  isInbox?: boolean
  search?: string
}

// ─────────── 文件夹 ───────────

export interface Folder {
  id: string
  name: string
  parentId: string | null
  icon: string | null
  defaultLanguage: string
  isOpen: boolean
  orderIndex: number
  createdAt: number
  updatedAt: number
}

export type FolderWithChildren = Folder & { children: FolderWithChildren[] }
