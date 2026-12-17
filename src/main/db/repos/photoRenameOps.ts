/**
 * 批量重命名（磁盘改名 + DB 同步）：先全量预检生成计划，任一不合法/重名记冲突不落盘；
 * 应用阶段任一条失败则按逆序回滚本批已改条目。
 */
import { existsSync, renameSync } from 'fs'
import { dirname, extname, join as joinPath } from 'path'
import type Database from 'better-sqlite3'
import { isInsideOrEqual } from '../../utils/pathContainment'
import { evaluateRenameTokens, sanitizeFileNameBase } from '@shared/filename'
import { now } from '../repo'
import type { Photo } from './photoTypes'

type LoadPhoto = (id: string) => Photo | undefined
/**
 * 批量重命名（磁盘改名 + DB 同步）。目标重名跳过。
 * 两种 payload：`{id, name}` = 渲染端已渲染好的最终基础名（F2 模板引擎，
 * 弹窗主路径——预览所见即提交值）；
 * `{id, pattern, start}` = 模板路径，P2 token 扩容起支持全部 RENAME_TOKENS
 * （shared evaluateRenameTokens 求值，渲染端预览与 AI 产出同一份实现）。
 * `opts.libraryName` 供 {library} token：库名在注册表里，photo 库 DB 查不到，
 * 由 IPC 层从 libraryRegistry 取好传入。
 */
export function renameFiles(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  folderNameOf: (folderId: string) => string | undefined,
  items: Array<{ id: string; pattern?: string; start?: number; name?: string }>,
  opts?: { libraryName?: string }
): {
  renamed: Array<{ id: string; fileName: string; filePath: string }>
  conflicts: Array<{ id: string; fileName: string }>
} {
  const renamed: Array<{ id: string; fileName: string; filePath: string }> = []
  const conflicts: Array<{ id: string; fileName: string }> = []

  // B-21：先全量预检并生成计划，任何一条不合法/重名都只记冲突，不落盘；
  // 预检通过后逐条改名，中途 renameSync 失败则把本批已改的按逆序全部回滚。
  interface RenamePlan {
    photo: Photo
    originalPath: string
    originalName: string
    newName: string
    target: string
  }
  const plans: RenamePlan[] = []
  const plannedTargets = new Set<string>()

  for (const item of items) {
    const photo = loadPhoto(item.id)
    if (!photo) continue
    const ext = extname(photo.fileName)
    const dir = dirname(photo.filePath)
    let base: string
    if (typeof item.name === 'string' && item.name.trim().length > 0) {
      base = sanitizeFileNameBase(item.name.trim())
    } else {
      const seq = (item.start ?? 1) + renamed.length + conflicts.length + plans.length
      // pattern 与 name 同样消毒（审查 P1-2）：模板串来自渲染层，`../` 会逃出素材目录。
      // 序号占号语义保持：冲突跳过的条目也占一个号，避免中途改名导致后续序号回退
      const evaluated = evaluateRenameTokens(item.pattern ?? '', {
        fileName: photo.fileName,
        importedAt: photo.importedAt,
        index: seq,
        folderName: photo.folderId ? folderNameOf(photo.folderId) : undefined,
        fsCreatedAt: photo.fsCreatedAt,
        fsModifiedAt: photo.fsModifiedAt,
        takenAt: photo.takenAt,
        fileSize: photo.fileSize,
        rating: photo.rating,
        durationMs: photo.durationMs,
        width: photo.width,
        height: photo.height,
        id: photo.id,
        tags: photo.tags,
        libraryName: opts?.libraryName
      })
      base = sanitizeFileNameBase(evaluated)
    }
    const newName = `${base || extname(photo.fileName).slice(1) || photo.fileName}${ext}`
    const target = joinPath(dir, newName)
    // 双保险：解析后的目标必须仍在素材原目录内
    if (!isInsideOrEqual(target, dir)) {
      conflicts.push({ id: photo.id, fileName: newName })
      continue
    }
    // 目标已存在 = 冲突；同批次内两个条目算到同一目标也拒绝，避免后写覆盖先写。
    const targetKey = target.normalize('NFC').toLowerCase()
    if (existsSync(target) || plannedTargets.has(targetKey)) {
      conflicts.push({ id: photo.id, fileName: newName })
      continue
    }
    plannedTargets.add(targetKey)
    plans.push({
      photo,
      originalPath: photo.filePath,
      originalName: photo.fileName,
      newName,
      target
    })
  }

  const applied: RenamePlan[] = []
  const applyPlan = (plan: RenamePlan): void => {
    renameSync(plan.originalPath, plan.target)
    db.prepare(
      `UPDATE photo_photos SET file_path = ?, file_name = ?, updated_at = ? WHERE id = ?`
    ).run(plan.target, plan.newName, now(), plan.photo.id)
    applied.push(plan)
    renamed.push({ id: plan.photo.id, fileName: plan.newName, filePath: plan.target })
  }

  for (const plan of plans) {
    try {
      applyPlan(plan)
    } catch (err) {
      console.error('[PhotoRepository] rename failed, rolling back batch:', plan.originalPath, err)
      // 逆序回滚：只回滚本次已成功改过的条目，未执行的计划保持原样。
      for (const done of [...applied].reverse()) {
        try {
          renameSync(done.target, done.originalPath)
          db.prepare(
            `UPDATE photo_photos SET file_path = ?, file_name = ?, updated_at = ? WHERE id = ?`
          ).run(done.originalPath, done.originalName, now(), done.photo.id)
        } catch (rollbackErr) {
          console.error('[PhotoRepository] rename rollback failed:', done.target, rollbackErr)
        }
      }
      // 失败项 + 未执行项逐条列出，调用方据此提示“整批已回滚”。
      for (const pending of plans) {
        conflicts.push({ id: pending.photo.id, fileName: pending.newName })
      }
      renamed.length = 0
      return { renamed, conflicts }
    }
  }
  return { renamed, conflicts }
}
