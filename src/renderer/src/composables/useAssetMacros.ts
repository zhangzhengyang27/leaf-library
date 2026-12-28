/**
 * 十五轮批5：素材动作宏（Eagle ✦ 动作系统的 Leaf 自研 MVP）
 *
 * - 动作 = 有序步骤集，对「当前选中」按序批量执行；定义存 localStorage（leaf.macros.v1）
 * - 步骤类型：重命名 / 添加标签 / 评分 / 备注 / 转 WebP / 移入文件夹 / AI 摘要+标签
 * - 执行失败即中断并提示已完成进度；AI 步骤走 batchMeta，描述与标签按设置页策略写入
 */
import { ref } from 'vue'
import { evaluateRenameTokens } from '@shared/filename'
import { confirmDialog } from '@views/photos/composables/useDialogs'
import { useToast } from './useToast'

export type MacroStep =
  | { type: 'rename'; pattern: string }
  | { type: 'addTags'; tags: string }
  | { type: 'rating'; value: number }
  | { type: 'description'; text: string }
  | { type: 'webp' }
  | { type: 'moveToFolder'; folderId: string }
  | { type: 'aiMeta' }
  | { type: 'aiDescribe' }
  | { type: 'aiTags' }
  | { type: 'aiClassify' }
  | { type: 'aiRename'; instruction: string }

export interface AssetMacro {
  id: string
  name: string
  steps: MacroStep[]
}

const STORAGE_KEY = 'leaf.macros.v1'

function load(): AssetMacro[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (m): m is AssetMacro =>
        !!m &&
        typeof (m as AssetMacro).id === 'string' &&
        typeof (m as AssetMacro).name === 'string' &&
        Array.isArray((m as AssetMacro).steps)
    )
  } catch {
    return []
  }
}

const macros = ref<AssetMacro[]>(load())

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(macros.value))
  } catch {
    /* 忽略 */
  }
}

export function useAssetMacros(): {
  macros: typeof macros
  save: (macro: AssetMacro) => void
  remove: (id: string) => void
  runMacro: (macro: AssetMacro, ids: string[]) => Promise<boolean>
} {
  const toast = useToast()

  function save(macro: AssetMacro): void {
    const i = macros.value.findIndex((m) => m.id === macro.id)
    if (i >= 0) macros.value.splice(i, 1, macro)
    else macros.value.push(macro)
    persist()
  }

  function remove(id: string): void {
    macros.value = macros.value.filter((m) => m.id !== id)
    persist()
  }

  /** 对选中素材按序执行；失败中断，返回是否全部成功 */
  async function runMacro(macro: AssetMacro, ids: string[]): Promise<boolean> {
    if (ids.length === 0) {
      toast.warning('请先选中素材再运行动作')
      return false
    }
    const { usePhotoActions } = await import('@views/photos/composables/usePhotoActions')
    const actions = usePhotoActions()
    for (const [i, step] of macro.steps.entries()) {
      try {
        switch (step.type) {
          case 'rename':
            await window.api.photos.renamePhotos(
              ids.map((id, idx) => ({ id, pattern: step.pattern, start: idx + 1 }))
            )
            break
          case 'addTags': {
            const tags = step.tags
              .split(/[\s,，、]+/)
              .map((t) => t.trim())
              .filter(Boolean)
            for (const tag of tags) await actions.addTagToMany(ids, tag)
            break
          }
          case 'rating':
            await actions.handleBatchUpdate(ids, { rating: step.value })
            break
          case 'description':
            await actions.handleBatchUpdate(ids, { description: step.text })
            break
          case 'webp':
            await actions.handleConvertToWebP(ids)
            break
          case 'moveToFolder':
            await window.api.photos.assignPhotosToFolder(step.folderId, ids)
            break
          case 'aiMeta': {
            const r = await window.api.ai.batchMeta(ids)
            if (r.failed > 0) {
              toast.warning(`AI 摘要/标签：${r.done} 成功，${r.skipped} 跳过，${r.failed} 失败`)
            }
            break
          }
          case 'aiDescribe': {
            const r = await window.api.ai.batchField(ids, 'description')
            if (r.failed > 0) {
              toast.warning(`AI 描述：${r.done} 成功，${r.skipped} 跳过，${r.failed} 失败`)
            }
            break
          }
          case 'aiTags': {
            const r = await window.api.ai.batchField(ids, 'tags')
            if (r.failed > 0) {
              toast.warning(`AI 标签：${r.done} 成功，${r.skipped} 跳过，${r.failed} 失败`)
            }
            break
          }
          case 'aiClassify': {
            const r = await window.api.ai.batchClassify(ids)
            toast.info(`AI 归类：${r.done} 已归入文件夹，${r.skipped} 无法判断，${r.failed} 失败`)
            break
          }
          case 'aiRename': {
            // E-06：用自然语言让模型生成命名模板，再走与手动重命名同一条 IPC（含预检/回滚）。
            const photos = (
              await Promise.all(ids.slice(0, 8).map((id) => window.api.photos.getById(id)))
            ).filter((p): p is NonNullable<typeof p> => !!p)
            const r = await window.api.ai.renamePattern(
              step.instruction,
              photos.map((p) => p.fileName)
            )
            if (!r.ok) throw new Error(r.error)
            // E-07：先给 5 条「原名 → 新名」样本，确认后才走 renamePhotos
            const sampleLines = photos.slice(0, 5).map((p, idx) => {
              const ext = p.fileName.includes('.')
                ? p.fileName.slice(p.fileName.lastIndexOf('.'))
                : ''
              const base = evaluateRenameTokens(r.pattern, {
                fileName: p.fileName,
                importedAt: p.importedAt,
                index: idx + 1,
                fileSize: p.fileSize,
                rating: p.rating,
                durationMs: p.durationMs,
                width: p.width,
                height: p.height,
                id: p.id,
                tags: p.tags
              })
              return `· ${p.fileName} → ${base || p.fileName}${ext}`
            })
            if (
              !(await confirmDialog(
                'AI 批量重命名',
                `AI 命名模板：${r.pattern}\n\n${sampleLines.join('\n')}` +
                  `\n\n共 ${ids.length} 项；确认后按此模板批量重命名，可在操作记录里撤销。继续？`,
                '重命名'
              ))
            ) {
              toast.info('已取消 AI 重命名，未改动任何文件')
              return false
            }
            await window.api.photos.renamePhotos(
              ids.map((id, idx) => ({ id, pattern: r.pattern, start: idx + 1 }))
            )
            break
          }
        }
      } catch (error) {
        toast.error(`动作「${macro.name}」第 ${i + 1} 步失败`, {
          description: (error as Error).message
        })
        return false
      }
    }
    toast.success(`动作「${macro.name}」已应用于 ${ids.length} 项`)
    return true
  }

  return { macros, save, remove, runMacro }
}
