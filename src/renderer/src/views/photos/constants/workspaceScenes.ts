/**
 * A-07 · 工作区场景（项目 / 客户 / 主题）
 *
 * 一次保存「视图 + 布局 + 排序 + 全部筛选」，点一下回到工作现场。
 * 存 localStorage，与保存的筛选器（只存规则）分工不同：场景是完整视角。
 */
import type { SmartAlbumRules } from '@shared/smartAlbumRules'
import type { LibraryLayout, LibrarySort } from '@renderer/stores/libraryTabs'

export interface WorkspaceScene {
  id: string
  name: string
  view: string
  title: string
  layout: LibraryLayout
  sortBy: LibrarySort
  rules: SmartAlbumRules
  createdAt: number
}

const KEY = 'leaf.workspace-scenes'
const MAX_SCENES = 20

function newId(): string {
  return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function isScene(x: unknown): x is WorkspaceScene {
  if (!x || typeof x !== 'object') return false
  const s = x as Record<string, unknown>
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    typeof s.view === 'string' &&
    typeof s.layout === 'string' &&
    typeof s.sortBy === 'string' &&
    !!s.rules &&
    typeof s.rules === 'object'
  )
}

export function loadWorkspaceScenes(): WorkspaceScene[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isScene).slice(0, MAX_SCENES)
  } catch {
    return []
  }
}

function persist(list: WorkspaceScene[]): WorkspaceScene[] {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_SCENES)))
  } catch {
    /* 配额满时静默：场景丢了可重建，不打断筛选 */
  }
  return list.slice(0, MAX_SCENES)
}

export function addWorkspaceScene(scene: Omit<WorkspaceScene, 'id' | 'createdAt'>): {
  list: WorkspaceScene[]
  error?: string
} {
  const name = scene.name.trim()
  if (!name) return { list: loadWorkspaceScenes(), error: '场景名不能为空' }
  const list = loadWorkspaceScenes()
  const existing = list.find((s) => s.name === name)
  if (existing) {
    existing.view = scene.view
    existing.title = scene.title
    existing.layout = scene.layout
    existing.sortBy = scene.sortBy
    existing.rules = scene.rules
    existing.createdAt = Date.now()
    return { list: persist(list) }
  }
  if (list.length >= MAX_SCENES) {
    return { list, error: `场景数量已达上限 ${MAX_SCENES} 条，请先删除一部分` }
  }
  return {
    list: persist([...list, { ...scene, name, id: newId(), createdAt: Date.now() }])
  }
}

export function removeWorkspaceScene(id: string): WorkspaceScene[] {
  return persist(loadWorkspaceScenes().filter((s) => s.id !== id))
}

/** 给场景列表一行可读摘要：视图 · 布局 · 条件数 */
export function summarizeScene(scene: WorkspaceScene): string {
  const layoutLabel: Record<string, string> = {
    grid: '方格',
    waterfall: '瀑布流',
    list: '列表',
    auto: '自适应'
  }
  const conditions = Object.keys(scene.rules).length
  const view = scene.title || scene.view
  return `${view} · ${layoutLabel[scene.layout] ?? scene.layout} · ${
    conditions > 0 ? `${conditions} 个条件` : '无筛选'
  }`
}
