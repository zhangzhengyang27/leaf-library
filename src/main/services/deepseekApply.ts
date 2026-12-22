/**
 * E-12：AI 描述写入与预览策略（empty-only / overwrite / append / keep）。
 * 批量写入与预览共用同一套分支，预览按当前策略算「实际会写成什么」。
 */
import { getDescriptionPolicy } from './deepseekPolicies'
import { photoRepository } from '../db/repos/PhotoRepository'

/**
 * E-12：按策略写入 AI 描述。
 * - empty-only：仅空描述
 * - overwrite：覆盖
 * - append：追加一段（同文不重复追加）
 * - keep：完全不写
 */
export function applyDescription(id: string, generated: string, existing: string | null): void {
  const policy = getDescriptionPolicy()
  const old = (existing ?? '').trim()
  const text = generated.trim()
  if (!text || policy === 'keep') return
  if (policy === 'empty-only' && old) return
  if (policy === 'overwrite') {
    photoRepository.setDescription(id, text)
    return
  }
  if (old.includes(text)) return
  photoRepository.setDescription(id, old ? `${old}\n\n${text}` : text)
}

/**
 * E-07：预览按当前描述策略算「实际会写成什么」，避免弹窗显示的建议与落库结果不一致。
 * 与 applyDescription 同一套分支；真正写入时仍以 applyDescription 为准。
 */
export function previewDescription(before: string, generated: string): string {
  const text = generated.trim()
  if (!text) return before
  const policy = getDescriptionPolicy()
  if (policy === 'keep') return before
  if (policy === 'empty-only' && before) return before
  if (policy === 'overwrite') return text
  if (before.includes(text)) return before
  return before ? `${before}\n\n${text}` : text
}
