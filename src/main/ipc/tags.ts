import type { Tag, TagDataStore } from '../stores/TagDataStore'

import { safeHandle } from '../ipc/utils'
export function registerTagIpcHandlers(tagStore: TagDataStore): void {
  safeHandle('tag:getTags', () => {
    return tagStore.getTags()
  })

  safeHandle('tag:getTagById', (_event, id: string) => {
    return tagStore.getTagById(id)
  })

  safeHandle(
    'tag:addTag',
    (_event, name: string, opts?: { parentId?: string; isGroup?: boolean }) => {
      return tagStore.addTag(name, opts)
    }
  )

  safeHandle(
    'tag:updateTag',
    (_event, id: string, updates: Partial<Omit<Tag, 'id' | 'createdAt'>>) => {
      return tagStore.updateTag(id, updates)
    }
  )

  safeHandle('tag:deleteTag', (_event, id: string, opts?: { cascadeChildren?: boolean }) => {
    return tagStore.deleteTag(String(id), opts ?? {})
  })

  // F19：多标签合并为一个（批量重命名语义）
  safeHandle('tag:mergeTags', (_event, ids: string[], name: string) => {
    return tagStore.mergeTags(Array.isArray(ids) ? ids : [], String(name ?? ''))
  })

  safeHandle('tag:getTagsByIds', (_event, ids: string[]) => {
    return tagStore.getTagsByIds(ids)
  })

  // 028（Eagle 标签管理复刻）：常用标签 / 群组排序 / 解散群组
  safeHandle('tag:setTagsStarred', (_event, ids: string[], starred: boolean) => {
    tagStore.setTagsStarred(ids, starred)
    return true
  })

  safeHandle('tag:setGroupsOrder', (_event, orderedIds: string[]) => {
    tagStore.setGroupsOrder(orderedIds)
    return true
  })

  safeHandle('tag:dissolveGroup', (_event, groupId: string) => {
    return tagStore.dissolveGroup(groupId)
  })
}
