import { ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import { confirmDialog } from '@views/photos/composables/useDialogs'
import { loadImportPolicy, saveImportPolicy } from '.././photos/composables/importPolicy'
import type { ImportDuplicatePolicy } from '@shared/importTypes'
import {
  loadTrashRetentionDays,
  saveTrashRetentionDays
} from '.././photos/composables/trashRetention'

export function useSettingsStorage(_ctx: SettingsCtx): SettingsCtx {
  // ── 自动导入（监控文件夹）──

  const watchedFolders = ref<string[]>([])
  // 主进程无 getEnabled，用 localStorage 影子值还原上次选择（默认开）
  const watchedEnabled = ref(loadWatchedEnabled())
  // C-14：重复导入策略（localStorage 记住；导入入口读取）
  const importPolicy = ref<ImportDuplicatePolicy>(loadImportPolicy())
  // B-13：回收站保留期（0 = 永久）
  const trashRetentionDays = ref(loadTrashRetentionDays())

  function setImportPolicy(v: ImportDuplicatePolicy): void {
    importPolicy.value = v
    saveImportPolicy(v)
  }

  async function setTrashRetention(v: number): Promise<void> {
    trashRetentionDays.value = v
    saveTrashRetentionDays(v)
    if (v > 0) {
      const purged = await window.api.photos.purgeOldTrash(v)
      if (purged.length > 0) {
        useToast().info(`已清理 ${purged.length} 个超过 ${v} 天的回收站素材`)
      }
    }
  }

  function loadWatchedEnabled(): boolean {
    try {
      return localStorage.getItem('leaf.watched-enabled') !== '0'
    } catch {
      return true
    }
  }

  async function loadWatchedFolders(): Promise<void> {
    try {
      watchedFolders.value = await window.api.watchedFolders.list()
    } catch {
      watchedFolders.value = []
    }
  }

  async function addWatchedFolder(): Promise<void> {
    try {
      const dirs = await window.api.photos.selectFolder()
      const folder = dirs[0]
      if (!folder) return
      watchedFolders.value = await window.api.watchedFolders.add(folder)
      useToast().success('已添加监控文件夹', { description: folder })
    } catch (error) {
      useToast().error('添加失败', { description: (error as Error).message })
    }
  }

  async function removeWatchedFolder(folder: string): Promise<void> {
    try {
      watchedFolders.value = await window.api.watchedFolders.remove(folder)
      useToast().success('已停止监控', { description: folder })
    } catch (error) {
      useToast().error('停止监控失败', { description: (error as Error).message })
    }
  }

  async function toggleWatchedEnabled(on: boolean): Promise<void> {
    const prev = watchedEnabled.value
    watchedEnabled.value = on
    try {
      localStorage.setItem('leaf.watched-enabled', on ? '1' : '0')
      await window.api.watchedFolders.setEnabled(on)
      useToast().success(on ? '自动导入已开启' : '自动导入已暂停')
    } catch (error) {
      watchedEnabled.value = prev
      try {
        localStorage.setItem('leaf.watched-enabled', prev ? '1' : '0')
      } catch {
        /* ignore */
      }
      useToast().error('切换失败', { description: (error as Error).message })
    }
  }

  // ── D-020：资源库存储（入库即拷贝）+ 丢失文件扫描迁移 ──
  const storageMsg = ref('')
  const scanningMissing = ref(false)
  const migrating = ref(false)
  /** 最近一次扫描得到的断链总数：决定「移入回收站」那颗按钮露不露 */
  const missingTotal = ref(0)

  async function onScanMissing(): Promise<void> {
    scanningMissing.value = true
    try {
      const r = await window.api.storage.scanMissing()
      if (!r.ok) {
        storageMsg.value = `扫描失败：${r.error ?? '未知错误'}`
        missingTotal.value = 0
        return
      }
      missingTotal.value = r.remaining ?? 0
      storageMsg.value =
        `扫描 ${r.scanned ?? 0} 个素材：本次新标记 ${r.missing ?? 0} 个丢失、恢复 ${r.restored ?? 0} 个；` +
        `当前共 ${missingTotal.value} 个断链。`
    } catch (error) {
      storageMsg.value = `扫描失败：${(error as Error).message}`
    } finally {
      scanningMissing.value = false
    }
  }

  /** B-15：批量重新定位——选目录后按文件名/大小匹配所有断链素材 */
  async function onRelinkMissingFromFolder(): Promise<void> {
    migrating.value = true
    try {
      const r = await window.api.storage.relinkMissingFromFolder()
      if (!r.ok) {
        if (r.error !== '已取消') storageMsg.value = `重新定位失败：${r.error ?? '未知错误'}`
        return
      }
      const names = r.unmatchedNames?.slice(0, 5).join('、') ?? ''
      storageMsg.value =
        `已重新定位 ${r.matched ?? 0} 个，失败 ${r.failed ?? 0} 个，未匹配 ${r.unmatched ?? 0} 个。` +
        (names ? `\n未匹配示例：${names}` : '')
      missingTotal.value = Math.max(0, (r.unmatched ?? 0) + (r.failed ?? 0))
    } catch (error) {
      storageMsg.value = `重新定位失败：${(error as Error).message}`
    } finally {
      migrating.value = false
    }
  }

  /** 断链素材批量移入回收站：软删可还原，找回文件后仍可从回收站还原 + 重新定位 */
  async function onMoveMissingToTrash(): Promise<void> {
    const n = missingTotal.value
    if (n === 0) return
    const ok = await confirmDialog(
      '移入回收站',
      `将把 ${n} 个「文件已丢失」的素材移入回收站（软删，可还原）。\n\n` +
        '素材记录与标签、评分等元数据都保留在回收站里；日后从备份找回文件，' +
        '还原后再「重新定位」即可。不删除磁盘上的任何文件。',
      '移入回收站'
    )
    if (!ok) {
      storageMsg.value = '已取消。'
      return
    }
    migrating.value = true
    try {
      const r = await window.api.storage.moveMissingToTrash()
      storageMsg.value = r.ok
        ? `已把 ${r.removed} 个丢失素材移入回收站。`
        : `操作失败：${r.error ?? '未知错误'}`
      missingTotal.value = 0
    } catch (error) {
      storageMsg.value = `操作失败：${(error as Error).message}`
    } finally {
      migrating.value = false
    }
  }

  async function onMigrate(dryRun: boolean): Promise<void> {
    migrating.value = true
    try {
      const r = await window.api.storage.migrateIntoLibrary(dryRun)
      if (!r.ok) {
        storageMsg.value = `迁移失败：${r.error ?? '未知错误'}`
        return
      }
      storageMsg.value = `扫描 ${r.scanned ?? 0} 个引用素材，已拷贝 ${r.copied ?? 0} 个入库（失败 ${r.failed ?? 0} 个）。`
    } catch (error) {
      storageMsg.value = `迁移失败：${(error as Error).message}`
    } finally {
      migrating.value = false
    }
  }

  // ── F17：库目录移动修复 ──

  async function onRepairMovedLibrary(): Promise<void> {
    try {
      const dirs = await window.api.photos.selectFolder()
      const oldRoot = dirs[0]
      if (!oldRoot) return
      const dry = await window.api.storage.repairMovedLibrary(oldRoot, true)
      if (!dry.ok) {
        storageMsg.value = `修复失败：${dry.error}`
        return
      }
      if ((dry.repairable ?? 0) === 0) {
        storageMsg.value = `未找到可修复项（丢失 ${dry.missing ?? 0} 个素材，但都未在所选目录下找到对应文件）。请确认选择的是移动前的原库目录。`
        return
      }
      const ok = await confirmDialog(
        '修复已移动的资源库',
        `在所选目录下找到 ${dry.repairable} 个丢失素材的对应文件（共丢失 ${dry.missing} 个）。\n将把引用路径批量改到当前资源库内的对应位置（元数据保留）。\n\n执行修复？`,
        '执行修复'
      )
      if (!ok) {
        storageMsg.value = '已取消修复。'
        return
      }
      const r = await window.api.storage.repairMovedLibrary(oldRoot, false)
      storageMsg.value = r.ok
        ? `修复完成：已重新定位 ${r.repaired ?? 0} 个素材。`
        : `修复失败：${r.error}`
    } catch (error) {
      storageMsg.value = `修复失败：${(error as Error).message}`
    }
  }

  /** 迁移两段式确认：先干跑统计体积，确认后执行（F11） */
  async function onMigrateConfirm(): Promise<void> {
    let first: Awaited<ReturnType<typeof window.api.storage.migrateIntoLibrary>>
    try {
      // 干跑阶段同样置 loading（审查 P3-59）：扫描大库可达数秒，按钮此前无反馈
      migrating.value = true
      first = await window.api.storage.migrateIntoLibrary(true)
    } catch (error) {
      storageMsg.value = `迁移失败：${(error as Error).message}`
      return
    } finally {
      migrating.value = false
    }
    if (!first.ok) {
      storageMsg.value = `迁移失败：${first.error ?? '未知错误'}`
      return
    }
    if ((first.candidates ?? 0) === 0) {
      storageMsg.value = `没有库外引用素材（共扫描 ${first.scanned ?? 0} 项），无需迁移。`
      return
    }
    const mb = ((first.totalSize ?? 0) / 1048576).toFixed(1)
    const ok = await confirmDialog(
      '迁移库外文件',
      `将把 ${first.candidates} 个库外文件（约 ${mb} MB）拷贝入资源库 images/ 目录。\n原文件不会被删除，迁移后素材改用库内副本。\n\n继续迁移？`,
      '继续迁移'
    )
    if (!ok) {
      storageMsg.value = '已取消迁移。'
      return
    }
    await onMigrate(false)
  }
  return {
    watchedFolders,
    watchedEnabled,
    importPolicy,
    trashRetentionDays,
    setImportPolicy,
    setTrashRetention,
    loadWatchedEnabled,
    loadWatchedFolders,
    addWatchedFolder,
    removeWatchedFolder,
    toggleWatchedEnabled,
    storageMsg,
    scanningMissing,
    migrating,
    missingTotal,
    onScanMissing,
    onRelinkMissingFromFolder,
    onMoveMissingToTrash,
    onMigrate,
    onRepairMovedLibrary,
    onMigrateConfirm
  }
}
