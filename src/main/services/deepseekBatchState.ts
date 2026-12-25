/**
 * E-07/E-08：AI 批量的内存运行态与两段缓存。
 * - batchState：暂停/继续/取消与进度，IPC 可读用于标题栏按钮；
 * - previewCache：预览时已经付过费的模型结果，执行同一批时直接复用，避免二次计费；
 * - lastMetaUndo：最近一次 AI 批量写入前的描述/标签快照，撤销只回滚这份快照。
 * 三者都只活在主进程；预览缓存 10 分钟过期，撤销快照保留到下一次批量成功写入。
 */
import { photoRepository } from '../db/repos/PhotoRepository'
import { getActiveLibrary } from '../modules/libraryRegistry'
import { previewDescription } from './deepseekApply'
import { suggestMeta, suggestVisionMeta, type SuggestMeta } from './deepseekSuggest'

/** E-07：批量 AI 写入前的样本差异（只预览，不落库） */
export interface AiMetaPreviewItem {
  id: string
  fileName: string
  descriptionBefore: string
  descriptionAfter: string
  tagsBefore: string[]
  tagsAfter: string[]
  error?: string
}

export interface AiMetaPreview {
  items: AiMetaPreviewItem[]
  /** 实际取样条数（≤10） */
  sampled: number
  /** 入参总数（截断前） */
  total: number
}

export interface AiBatchUndoInfo {
  available: boolean
  at: number
  count: number
  label: string
}

/** E-08：批量任务运行态（暂停/继续/取消），IPC 可读用于标题栏按钮 */
export interface BatchRuntimeState {
  running: boolean
  paused: boolean
  cancelled: boolean
  done: number
  total: number
  /** E-08：任务归属库；切库后旧库 IPC 不能再暂停/取消新库任务 */
  libraryId?: string
}

/** 在飞标记：IPC 可重复触发，重入会让两条进度流互相覆盖计数（文本/视觉两路共用一把锁） */
let batchState: BatchRuntimeState = {
  running: false,
  paused: false,
  cancelled: false,
  done: 0,
  total: 0
}

/** 测试/早期启动时注册表可能未初始化，归一到稳定占位值 */
function currentLibraryId(): string {
  try {
    return getActiveLibrary().id
  } catch {
    return 'default'
  }
}

function idleState(): BatchRuntimeState {
  return {
    running: false,
    paused: false,
    cancelled: false,
    done: 0,
    total: 0,
    libraryId: currentLibraryId()
  }
}

export function getBatchState(): BatchRuntimeState {
  // 切库后旧库任务不向外暴露，避免标题栏把别的库进度当成本库
  if (batchState.running && batchState.libraryId !== currentLibraryId()) {
    return { running: false, paused: false, cancelled: false, done: 0, total: 0 }
  }
  return { ...batchState }
}

/** E-08：库内队列隔离——只有当前库能暂停/继续/取消在飞批量 */
function ownsActiveBatch(): { ok: true } | { ok: false; error: string } {
  if (!batchState.running) return { ok: false, error: '当前没有运行中的批量任务' }
  if (batchState.libraryId && batchState.libraryId !== currentLibraryId()) {
    return { ok: false, error: '批量任务属于另一个素材库，切回该库后再操作' }
  }
  return { ok: true }
}

export function pauseBatch(): { ok: boolean; error?: string } {
  const own = ownsActiveBatch()
  if (!own.ok) return own
  if (batchState.cancelled) return { ok: false, error: '任务正在取消' }
  batchState.paused = true
  return { ok: true }
}

export function resumeBatch(): { ok: boolean; error?: string } {
  const own = ownsActiveBatch()
  if (!own.ok) return own
  batchState.paused = false
  return { ok: true }
}

export function cancelBatch(): { ok: boolean; error?: string } {
  const own = ownsActiveBatch()
  if (!own.ok) return own
  batchState.cancelled = true
  batchState.paused = false
  return { ok: true }
}

// —— 批量任务控制（供 deepseekBatch 使用）——

export function isBatchRunning(): boolean {
  return batchState.running
}

/** 原子占锁：已在跑则返回 false；否则重置运行态并绑定当前库 */
export function beginBatch(total: number): boolean {
  if (batchState.running) return false
  batchState = {
    running: true,
    paused: false,
    cancelled: false,
    done: 0,
    total,
    libraryId: currentLibraryId()
  }
  return true
}

export function finishBatch(): void {
  batchState = idleState()
}

export function markBatchDone(done: number): void {
  batchState.done = done
}

export function isBatchCancelled(): boolean {
  return batchState.cancelled
}

/** E-08：每处理一条前调用——暂停用短轮询等待，取消立即返回 true */
export async function waitWhilePaused(): Promise<boolean> {
  while (batchState.paused && !batchState.cancelled) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return batchState.cancelled
}

// —— E-07：预览缓存与撤销快照 ——

interface MetaSnapshot {
  id: string
  description: string
  tags: string[]
}
const PREVIEW_TTL_MS = 10 * 60 * 1000
const previewCache = new Map<string, { at: number; mode: 'text' | 'vision'; meta: SuggestMeta }>()
let lastMetaUndo: { at: number; items: MetaSnapshot[] } | null = null

export function takePreview(id: string, mode: 'text' | 'vision'): SuggestMeta | null {
  const hit = previewCache.get(id)
  if (!hit || hit.mode !== mode || Date.now() - hit.at > PREVIEW_TTL_MS) return null
  previewCache.delete(id)
  // 预览时 chat() 已经记过 usage；执行时复用结果不再重复计 token
  return { ...hit.meta, tokens: null }
}

export function rememberUndo(targets: string[]): void {
  const items: MetaSnapshot[] = []
  for (const id of targets) {
    const p = photoRepository.getPhotoById(id)
    if (!p) continue
    items.push({ id, description: p.description ?? '', tags: [...p.tags] })
  }
  lastMetaUndo = items.length ? { at: Date.now(), items } : null
}

export function clearLastAiBatchUndoSnapshot(): void {
  lastMetaUndo = null
}

/** E-07：撤销最近一次 AI 批量摘要/标签写入；返回实际恢复条数 */
export function getLastAiBatchUndo(): AiBatchUndoInfo {
  return {
    available: lastMetaUndo !== null,
    at: lastMetaUndo?.at ?? 0,
    count: lastMetaUndo?.items.length ?? 0,
    label: 'AI 批量摘要与标签'
  }
}

export function undoLastAiBatch(): { ok: boolean; restored: number; error?: string } {
  if (!lastMetaUndo) return { ok: false, restored: 0, error: '没有可撤销的 AI 批量写入' }
  const items = lastMetaUndo.items
  let restored = 0
  for (const item of items) {
    if (!photoRepository.getPhotoById(item.id)) continue
    photoRepository.setDescription(item.id, item.description)
    photoRepository.setTags(item.id, item.tags)
    restored += 1
  }
  lastMetaUndo = null
  return { ok: true, restored }
}

/**
 * E-07：执行前取 10 条样本，返回「描述/标签」前后差异，不写库。
 * 文本链与视觉链共用；结果缓存给紧接着的 batch 调用复用。
 */
export async function previewAiMeta(
  photoIds: string[],
  mode: 'text' | 'vision' = 'text'
): Promise<AiMetaPreview> {
  const targets = photoIds.filter((id) => typeof id === 'string' && id).slice(0, 10)
  const items: AiMetaPreviewItem[] = []
  for (const id of targets) {
    const p = photoRepository.getPhotoById(id)
    if (!p) {
      items.push({
        id,
        fileName: '',
        descriptionBefore: '',
        descriptionAfter: '',
        tagsBefore: [],
        tagsAfter: [],
        error: '素材不存在（可能已被移除）'
      })
      continue
    }
    const r = mode === 'vision' ? await suggestVisionMeta(id) : await suggestMeta(id)
    if (r.ok) {
      previewCache.set(id, { at: Date.now(), mode, meta: r })
    }
    const before = (p.description ?? '').trim()
    items.push({
      id,
      fileName: p.fileName,
      descriptionBefore: before,
      descriptionAfter: r.ok ? previewDescription(before, r.description ?? '') : before,
      tagsBefore: [...p.tags],
      tagsAfter: r.ok ? [...new Set([...p.tags, ...(r.tags ?? [])])] : [...p.tags],
      error: r.ok ? undefined : r.error
    })
  }
  return { items, sampled: items.length, total: photoIds.length }
}
