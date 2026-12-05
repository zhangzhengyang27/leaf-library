/**
 * A-08 · 本地操作历史（批量动作可追溯、可撤销）
 *
 * 只记录用户可感知的批量动作；存 localStorage（单机单人，200 条滚动上限）。
 * 撤销只执行明确的逆操作；没有逆操作的条目保留记录、按钮置灰。
 */
import { ref, type Ref } from 'vue'
import type { Photo } from '../../../types/photo'

export type OperationUndo =
  | { kind: 'restorePhotos'; ids: string[] }
  | { kind: 'deletePhotos'; ids: string[] }
  | { kind: 'removeTag'; ids: string[]; tag: string }
  | { kind: 'addTag'; ids: string[]; tag: string }
  | { kind: 'moveToFolder'; ids: string[]; folderId: string | null }
  | { kind: 'renamePhotos'; items: Array<{ id: string; name: string }> }
  | { kind: 'restoreFields'; items: Array<{ id: string; patch: Partial<Photo> }> }

export interface OperationLogEntry {
  id: string
  at: number
  action: string
  label: string
  detail: string
  affected: number
  undo?: OperationUndo
  undoneAt?: number
}

const KEY = 'leaf.operation-log'
const MAX_ENTRIES = 200

function load(): OperationLogEntry[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is OperationLogEntry => {
      if (!x || typeof x !== 'object') return false
      const e = x as Record<string, unknown>
      return (
        typeof e.id === 'string' &&
        typeof e.at === 'number' &&
        typeof e.label === 'string' &&
        typeof e.affected === 'number'
      )
    })
  } catch {
    return []
  }
}

function persist(list: OperationLogEntry[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)))
  } catch {
    /* 配额满时历史丢失可接受，不打断主操作 */
  }
}

// 跨组件单例：侧栏弹窗、工具栏都读同一份
const entries = ref<OperationLogEntry[]>(load())

export interface OperationLogApi {
  entries: Ref<OperationLogEntry[]>
  logOperation: (input: Omit<OperationLogEntry, 'id' | 'at'>) => void
  undoOperation: (id: string) => Promise<void>
  clearHistory: () => void
}

export function useOperationLog(): OperationLogApi {
  function logOperation(input: Omit<OperationLogEntry, 'id' | 'at'>): void {
    const entry: OperationLogEntry = {
      ...input,
      id: `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now()
    }
    entries.value = [entry, ...entries.value].slice(0, MAX_ENTRIES)
    persist(entries.value)
  }

  async function undoOperation(id: string): Promise<void> {
    const entry = entries.value.find((e) => e.id === id)
    if (!entry || !entry.undo || entry.undoneAt) throw new Error('这条记录没有可执行的撤销')
    const undo = entry.undo
    switch (undo.kind) {
      case 'restorePhotos':
        await window.api.photos.restoreMultiple(undo.ids)
        break
      case 'deletePhotos':
        await window.api.photos.deleteMultiple(undo.ids)
        break
      case 'removeTag':
        await window.api.photos.removeTagFromMultiple(undo.ids, undo.tag)
        break
      case 'addTag':
        await window.api.photos.addTagToMultiple(undo.ids, undo.tag)
        break
      case 'moveToFolder':
        await window.api.photos.assignPhotosToFolder(undo.folderId, undo.ids)
        break
      case 'renamePhotos':
        await window.api.photos.renamePhotos(undo.items)
        break
      case 'restoreFields':
        for (const item of undo.items) {
          await window.api.photos.updatePhotos([item.id], item.patch)
        }
        break
    }
    entry.undoneAt = Date.now()
    entries.value = [...entries.value]
    persist(entries.value)
  }

  function clearHistory(): void {
    entries.value = []
    persist(entries.value)
  }

  return { entries, logOperation, undoOperation, clearHistory }
}
