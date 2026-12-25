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

/** 标签 store 的 IPC 面（只列契约用到的方法；实现见 src/main/stores/TagDataStore） */
export interface TagStoreApi {
  getTags(): Tag[]
  getTagById(id: string): Tag | undefined
  addTag(name: string, opts?: { color?: string; icon?: string; parentId?: string }): Tag
  updateTag(id: string, updates: Partial<Omit<Tag, 'id' | 'createdAt'>>): Tag | undefined
  deleteTag(id: string): boolean
  getTagsByIds(ids: string[]): Tag[]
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

export interface ReminderServiceApi {
  list(filter?: ReminderFilter): Reminder[]
  get(id: string): Reminder | null
  create(data: {
    title: string
    notes?: string
    dueAt?: number | null
    remindAt?: number | null
  }): Reminder
  update(
    id: string,
    patch: Partial<Pick<Reminder, 'title' | 'notes' | 'dueAt' | 'remindAt'>>
  ): Reminder | null
  complete(id: string): Reminder | null
  uncomplete(id: string): Reminder | null
  remove(id: string): boolean
  countActive(): number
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

export interface NotesRepositoryApi {
  getNotes(filter?: NoteFilter): Note[]
  getNoteById(id: string): Note | undefined
  addNote(data: { title?: string; content?: string; folderId?: string | null }): Note
  updateNote(
    id: string,
    updates: Partial<Pick<Note, 'title' | 'content' | 'folderId' | 'isPinned'>>
  ): Note | undefined
  trashNote(id: string): boolean
  restoreNote(id: string): boolean
  permanentlyDeleteNote(id: string): boolean
  emptyTrash(): number
  togglePin(id: string): Note | undefined
  getStatistics(): { total: number; trash: number; pinned: number }
  getFolders(): NoteFolder[]
  addFolder(name: string): NoteFolder
  updateFolder(id: string, name: string): NoteFolder | undefined
  deleteFolder(id: string): boolean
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

export interface SnippetStoreApi {
  getSnippets(filters?: SnippetFilter): Snippet[]
  listSnippets(
    filters: SnippetFilter | undefined,
    limit: number,
    offset: number
  ): { items: Snippet[]; total: number }
  getSnippetById(id: string): Snippet | undefined
  addSnippet(snippet: Omit<Snippet, 'id' | 'createdAt' | 'updatedAt'>): Snippet
  updateSnippet(id: string, updates: Partial<Snippet>): Snippet | undefined
  deleteSnippet(id: string): boolean
  permanentlyDeleteSnippet(id: string): boolean
  restoreSnippet(id: string): boolean
  duplicateSnippet(id: string): Snippet | undefined
  getStatistics(): { total: number; trash: number }
  emptyTrash(): number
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

export interface FolderStoreApi {
  getAllFolders(): Folder[]
  getFolderTree(): FolderWithChildren[]
  getFolderById(id: string): Folder | undefined
  getFoldersByParentId(parentId: string | null): Folder[]
  addFolder(folder: Omit<Folder, 'id' | 'createdAt' | 'updatedAt'>): Folder
  updateFolder(id: string, updates: Partial<Folder>): Folder | undefined
  deleteFolder(id: string): boolean
  canMoveFolder(folderId: string, targetParentId: string | null): boolean
}
