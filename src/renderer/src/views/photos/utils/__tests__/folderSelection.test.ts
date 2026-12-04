import { describe, expect, it } from 'vitest'
import { resolveFolderSelection } from '../folderSelection'

const folders = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
const base = {
  folders,
  currentIds: [] as string[],
  currentPrimaryId: null as string | null,
  anchorId: null as string | null
}

describe('B-12 文件夹卡片多选/连选', () => {
  it('普通点击单选并设锚点', () => {
    expect(resolveFolderSelection({ ...base, clickedId: 'b' })).toEqual({
      ids: ['b'],
      primaryId: 'b',
      anchorId: 'b'
    })
  })

  it('⌘/Ctrl 切换加入与移除；移除主选中时回退到剩余最后一项', () => {
    const added = resolveFolderSelection({
      ...base,
      currentIds: ['a'],
      currentPrimaryId: 'a',
      anchorId: 'a',
      clickedId: 'c',
      modifiers: { metaKey: true }
    })
    expect(added).toEqual({ ids: ['a', 'c'], primaryId: 'c', anchorId: 'c' })
    const removed = resolveFolderSelection({
      ...base,
      currentIds: ['a', 'c'],
      currentPrimaryId: 'c',
      anchorId: 'c',
      clickedId: 'c',
      modifiers: { ctrlKey: true }
    })
    expect(removed).toEqual({ ids: ['a'], primaryId: 'a', anchorId: 'c' })
  })

  it('Shift 按可见顺序取范围，反向点击也一致；主选中是当前点击项', () => {
    const forward = resolveFolderSelection({
      ...base,
      anchorId: 'b',
      currentIds: ['b'],
      currentPrimaryId: 'b',
      clickedId: 'd',
      modifiers: { shiftKey: true }
    })
    expect(forward).toEqual({ ids: ['b', 'c', 'd'], primaryId: 'd', anchorId: 'b' })
    const backward = resolveFolderSelection({
      ...base,
      anchorId: 'd',
      currentIds: ['d'],
      currentPrimaryId: 'd',
      clickedId: 'b',
      modifiers: { shiftKey: true }
    })
    expect(backward).toEqual({ ids: ['b', 'c', 'd'], primaryId: 'b', anchorId: 'd' })
  })

  it('锚点已离开可见列表时 Shift 退化为单选；未知卡片不改状态', () => {
    const fallback = resolveFolderSelection({
      ...base,
      anchorId: 'gone',
      clickedId: 'c',
      modifiers: { shiftKey: true }
    })
    expect(fallback).toEqual({ ids: ['c'], primaryId: 'c', anchorId: 'c' })
    const unknown = resolveFolderSelection({
      ...base,
      currentIds: ['a'],
      currentPrimaryId: 'a',
      anchorId: 'a',
      clickedId: 'zz'
    })
    expect(unknown).toEqual({ ids: ['a'], primaryId: 'a', anchorId: 'a' })
  })
})
