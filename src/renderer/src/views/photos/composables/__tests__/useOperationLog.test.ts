/**
 * A-08 操作历史：记录、持久化字段、撤销分发与二次撤销拦截。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOperationLog } from '../useOperationLog'

const storage = new Map<string, string>()
const calls: Array<{ op: string; args: unknown[] }> = []

function stubWindow(): void {
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k)
    },
    api: {
      photos: {
        restoreMultiple: async (...args: unknown[]) => calls.push({ op: 'restore', args }),
        deleteMultiple: async (...args: unknown[]) => calls.push({ op: 'delete', args }),
        removeTagFromMultiple: async (...args: unknown[]) => calls.push({ op: 'removeTag', args }),
        addTagToMultiple: async (...args: unknown[]) => calls.push({ op: 'addTag', args }),
        assignPhotosToFolder: async (...args: unknown[]) => calls.push({ op: 'move', args })
      }
    }
  })
}

beforeEach(() => {
  storage.clear()
  calls.length = 0
  stubWindow()
  useOperationLog().clearHistory()
})

describe('useOperationLog', () => {
  it('记录批量动作并持久化到 localStorage', () => {
    const log = useOperationLog()
    log.logOperation({
      action: 'delete',
      label: '移入回收站',
      detail: '2 项',
      affected: 2,
      undo: { kind: 'restorePhotos', ids: ['a', 'b'] }
    })
    expect(log.entries.value).toHaveLength(1)
    expect(log.entries.value[0]!.label).toBe('移入回收站')
    const raw = JSON.parse(window.localStorage.getItem('leaf.operation-log') ?? '[]')
    expect(raw[0].affected).toBe(2)
  })

  it('撤销删除调用 restoreMultiple，并标记 undoneAt', async () => {
    const log = useOperationLog()
    log.logOperation({
      action: 'delete',
      label: '移入回收站',
      detail: '2 项',
      affected: 2,
      undo: { kind: 'restorePhotos', ids: ['a', 'b'] }
    })
    await log.undoOperation(log.entries.value[0]!.id)
    expect(calls[0]).toEqual({ op: 'restore', args: [['a', 'b']] })
    expect(log.entries.value[0]!.undoneAt).toBeGreaterThan(0)
  })

  it('标签逆操作走 removeTagFromMultiple，重复撤销被拒', async () => {
    const log = useOperationLog()
    log.logOperation({
      action: 'tag-add',
      label: '批量添加标签',
      detail: '1 项',
      affected: 1,
      undo: { kind: 'removeTag', ids: ['a'], tag: '蓝色' }
    })
    const id = log.entries.value[0]!.id
    await log.undoOperation(id)
    expect(calls[0]).toEqual({ op: 'removeTag', args: [['a'], '蓝色'] })
    await expect(log.undoOperation(id)).rejects.toThrow('没有可执行的撤销')
  })

  it('没有逆操作的条目不可撤销', async () => {
    const log = useOperationLog()
    log.logOperation({ action: 'move', label: '移动素材', detail: '1 项', affected: 1 })
    await expect(log.undoOperation(log.entries.value[0]!.id)).rejects.toThrow('没有可执行的撤销')
  })
})
