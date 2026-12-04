/**
 * A-07 工作区场景：同名覆盖、上限、摘要与坏数据丢弃。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addWorkspaceScene,
  loadWorkspaceScenes,
  removeWorkspaceScene,
  summarizeScene
} from '../workspaceScenes'

const storage = new Map<string, string>()

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k)
    }
  })
})

const base = {
  name: '客户 A',
  view: 'folder:abc',
  title: '客户 A 提案',
  layout: 'grid' as const,
  sortBy: 'imported' as const,
  rules: { kinds: ['image'] }
}

describe('workspaceScenes', () => {
  it('保存后可读回，摘要含视图/布局/条件数', () => {
    const res = addWorkspaceScene(base)
    expect(res.error).toBeUndefined()
    const list = loadWorkspaceScenes()
    expect(list).toHaveLength(1)
    expect(summarizeScene(list[0]!)).toContain('客户 A 提案')
    expect(summarizeScene(list[0]!)).toContain('方格')
    expect(summarizeScene(list[0]!)).toContain('1 个条件')
  })

  it('同名保存按更新处理，不新增第二条', () => {
    addWorkspaceScene(base)
    addWorkspaceScene({ ...base, layout: 'list', rules: {} })
    const list = loadWorkspaceScenes()
    expect(list).toHaveLength(1)
    expect(list[0]!.layout).toBe('list')
    expect(summarizeScene(list[0]!)).toContain('无筛选')
  })

  it('空名拒绝，删除按 id 生效', () => {
    expect(addWorkspaceScene({ ...base, name: '  ' }).error).toContain('不能为空')
    const list = addWorkspaceScene(base).list
    expect(loadWorkspaceScenes()).toHaveLength(1)
    expect(removeWorkspaceScene(list[0]!.id)).toHaveLength(0)
  })

  it('坏数据不会让整个列表失败', () => {
    storage.set('leaf.workspace-scenes', JSON.stringify([{ nope: true }, base]))
    expect(loadWorkspaceScenes()).toHaveLength(0)
  })
})
