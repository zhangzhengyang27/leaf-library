/**
 * 素材库筛选纯函数：时间预设、扩展名/形状/比例匹配、关键词、文件夹后代集、排序。
 */
import type { Photo, PhotoFolder, PhotoSection } from '@renderer/types/photo'
import type { OrientationValue } from '@renderer/stores/libraryTabs'
import { searchMatch, type SearchScopeOptions } from './useAdvancedSearch'
import { useQueryWords } from './useQueryWords'

export const DAY_MS = 86_400_000

let cachedDayKey = -1
let cachedTodayStart = 0
/** 今日 0 点（按天缓存；审查 M12：计数循环避免对每张图构造 Date） */
export function todayStart(): number {
  const dayKey = Math.floor(Date.now() / DAY_MS)
  if (dayKey !== cachedDayKey) {
    cachedDayKey = dayKey
    cachedTodayStart = new Date().setHours(0, 0, 0, 0)
  }
  return cachedTodayStart
}

/**
 * 二十六轮：导入时间预设判定（matchQuick 与筛选行计数共用）。
 * 昨日=仅昨天当天（不含今日），其余=自今日 0 点/ N 日前起算。
 */
export function matchImportTimePreset(p: Photo, t: string): boolean {
  const ts = todayStart()
  if (t === 'today') return p.importedAt >= ts
  if (t === 'yesterday') return p.importedAt >= ts - DAY_MS && p.importedAt < ts
  const days = t === '7d' ? 7 : t === '90d' ? 90 : t === '365d' ? 365 : 30
  return p.importedAt >= Date.now() - days * DAY_MS
}

/** 二十七轮：时间预设 → [start, end) 边界（保存筛选→智能夹规则映射用；end=0 无上界） */
export function importTimePresetBounds(t: string): [number, number] {
  const ts = todayStart()
  if (t === 'today') return [ts, 0]
  if (t === 'yesterday') return [ts - DAY_MS, ts]
  const days = t === '7d' ? 7 : t === '90d' ? 90 : t === '365d' ? 365 : 30
  return [Date.now() - days * DAY_MS, 0]
}

/** 二十六轮：扩展名（小写，无扩展名 = ''）——格式维度多选/排除共用 */
export function extOfFile(p: Photo): string {
  const idx = p.fileName.lastIndexOf('.')
  return idx >= 0 ? p.fileName.slice(idx + 1).toLowerCase() : ''
}

/** 二十六轮：形状归类（无宽高 = null）——形状维度多选/排除与计数共用 */
export function shapeOf(p: Photo): OrientationValue | null {
  if (!p.width || !p.height) return null
  const ratio = p.width / p.height
  if (ratio >= 3) return 'panoramic'
  if (ratio <= 1 / 3) return 'panoramicPortrait'
  if (ratio > 1.1) return 'landscape'
  if (ratio < 0.9) return 'portrait'
  return 'square'
}

/** 二十六轮：比例容差匹配（Eagle 形状弹层 3:4 等比例行；±2% 相对容差） */
export function ratioMatches(p: Photo, target: [number, number]): boolean {
  if (!p.width || !p.height) return false
  const t = target[0] / target[1]
  if (t <= 0) return false
  return Math.abs(p.width / p.height - t) / t <= 0.02
}

/**
 * 关键词匹配（round20：集成高级搜索 OR/括号/引号/排除词）。
 * 无高级语法时走原快速路径（空格 AND），保证性能。
 */
export function matchKeyword(p: Photo, query: string, opts?: SearchScopeOptions): boolean {
  // 词由主进程分词后经 useQueryWords 缓存传过来：两侧各切一次会得出两套结果
  return searchMatch(p, query, {
    ...opts,
    words: opts?.words ?? useQueryWords().wordsFor(query)
  })
}

/** 素材所属文件夹的名称/描述（folderName/folderDesc 搜索范围用）。
 *  收 Map：筛选每次变化对全池逐图调用，旧实现 folders.find 是 O(N×F)。 */
export function folderScopeTextOf(
  p: Photo,
  folderMap: Map<string, PhotoFolder>
): { folderName: string; folderDesc: string } {
  if (p.folderId == null) return { folderName: '', folderDesc: '' }
  const f = folderMap.get(p.folderId)
  return { folderName: f?.name ?? '', folderDesc: f?.description ?? '' }
}

export function groupByDate(photos: Photo[]): PhotoSection[] {
  const grouped = new Map<string, Photo[]>()
  for (const photo of photos) {
    if (!grouped.has(photo.dateSection)) {
      grouped.set(photo.dateSection, [])
    }
    grouped.get(photo.dateSection)!.push(photo)
  }
  return Array.from(grouped.entries())
    .map(([dateSection, photos]) => ({ dateSection, photos }))
    .sort((a, b) => b.dateSection.localeCompare(a.dateSection))
}

/** D-012「显示子文件夹内容」：根文件夹 ∪ 全部后代的 id 集（导出供单测断言形状） */
export function descendantFolderIds(
  folders: Array<{ id: string; parentId: string | null }>,
  rootId: string
): Set<string> {
  const childrenOf = new Map<string, string[]>()
  for (const f of folders) {
    if (f.parentId == null) continue
    const arr = childrenOf.get(f.parentId) ?? []
    arr.push(f.id)
    childrenOf.set(f.parentId, arr)
  }
  const out = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    const cur = queue.pop() as string
    for (const c of childrenOf.get(cur) ?? []) {
      if (!out.has(c)) {
        out.add(c)
        queue.push(c)
      }
    }
  }
  return out
}

/**
 * 组内排序（D-012：对齐 Eagle 排列方式；imported 保持导入序/日期分组序）。
 * 随机模式不走这里——由 shuffle 字段驱动 stableShuffleOrder。
 */
export function sortPhotos(photos: Photo[], sortBy: string, asc = false): Photo[] {
  const sorted = sortPhotosBase(photos, sortBy)
  if (!asc) return sorted
  // 升序：整组反转后置顶项仍保持在最前（Eagle 行为）
  const rev = [...sorted].reverse()
  return [...rev.filter((p) => p.pinnedAt), ...rev.filter((p) => !p.pinnedAt)]
}

export function sortPhotosBase(photos: Photo[], sortBy: string): Photo[] {
  // R5 置顶：pinnedAt 优先（稳定排序，组内保持原序）
  const by = (cmp: (a: Photo, b: Photo) => number): Photo[] =>
    [...photos].sort((a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt) || cmp(a, b))
  const extOf = (p: Photo): string => {
    const i = p.fileName.lastIndexOf('.')
    return i < 0 ? '' : p.fileName.slice(i + 1).toLowerCase()
  }
  const pixelsOf = (p: Photo): number => (p.width ?? 0) * (p.height ?? 0)
  switch (sortBy) {
    case 'name': // Eagle「标题」
      return by((a, b) => a.fileName.localeCompare(b.fileName))
    case 'modified': // 文件系统修改时间，缺列回退 updated_at
      return by((a, b) => (b.fsModifiedAt ?? b.modifiedAt) - (a.fsModifiedAt ?? a.modifiedAt))
    case 'created': // 文件系统创建时间，缺列回退拍摄/更新时间
      return by((a, b) => (b.fsCreatedAt ?? b.createdAt) - (a.fsCreatedAt ?? a.createdAt))
    case 'extension':
      return by((a, b) => extOf(a).localeCompare(extOf(b)) || a.fileName.localeCompare(b.fileName))
    case 'size':
      return by((a, b) => b.fileSize - a.fileSize)
    case 'dimensions':
      return by((a, b) => pixelsOf(b) - pixelsOf(a))
    case 'rating':
      return by((a, b) => b.rating - a.rating)
    case 'duration':
      return by((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
    default: // imported（置顶仍优先，组内保持导入序）
      return [...photos].sort((a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt))
  }
}
