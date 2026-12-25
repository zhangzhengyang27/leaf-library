import { ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import { notify } from '@composables/useNotifications'

export function useSettingsBackup(_ctx: SettingsCtx): SettingsCtx {
  // ── F16：库定时备份 ──

  const backupCfg = ref<{
    enabled: boolean
    intervalDays: number
    keep: number
    lastAt: number | null
    dir: string
  } | null>(null)
  const backupKeep = ref(10)
  const backupRunning = ref(false)
  const backupMsg = ref('')

  async function loadBackupConfig(): Promise<void> {
    try {
      backupCfg.value = await window.api.backup.getConfig()
      backupKeep.value = backupCfg.value.keep
    } catch {
      backupCfg.value = null
    }
  }

  async function saveBackupConfig(patch: {
    enabled?: boolean
    intervalDays?: number
    keep?: number
  }): Promise<void> {
    try {
      backupCfg.value = await window.api.backup.setConfig(patch)
      backupKeep.value = backupCfg.value.keep
    } catch (error) {
      useToast().error('备份设置保存失败', { description: (error as Error).message })
    }
  }

  function setBackupEnabled(on: boolean): void {
    void saveBackupConfig({ enabled: on })
    useToast().success(on ? '自动备份已开启' : '自动备份已关闭')
  }

  function setBackupInterval(days: number): void {
    void saveBackupConfig({ intervalDays: days })
  }

  function setBackupKeep(): void {
    if (!backupKeep.value || backupKeep.value < 1) backupKeep.value = 10
    void saveBackupConfig({ keep: backupKeep.value })
  }

  async function onBackupNow(): Promise<void> {
    backupRunning.value = true
    backupMsg.value = ''
    try {
      const r = await window.api.backup.runNow()
      if (r.ok) {
        const mode = r.encrypted ? '已用系统密钥加密' : '未加密（系统密钥环不可用）'
        backupMsg.value = `备份完成（${mode}）：${r.file}${r.sha256 ? ` · SHA256 ${r.sha256}` : ''}${r.warning ? ` · ${r.warning}` : ''}`
        notify({
          kind: 'update',
          title: '数据库备份完成',
          description: `${r.file}${r.encrypted ? ' · 已加密' : ''}`
        })
        await loadBackupConfig()
      } else {
        backupMsg.value = `备份失败：${r.error}`
        notify({ kind: 'update', title: '数据库备份失败', description: r.error ?? '未知错误' })
      }
    } finally {
      backupRunning.value = false
    }
  }

  function onOpenBackupDir(): void {
    void window.api.backup.openDir()
  }

  // I-04：整库导出/导入/恢复出厂（导入和清空由主进程二次确认后重启）
  const dbBusy = ref<'export' | 'import' | 'reset' | 'snapshot' | 'restore' | null>(null)
  const dbMsg = ref('')
  const snapshotEstimate = ref<{ bytes: number; files: number } | null>(null)

  async function loadSnapshotEstimate(): Promise<void> {
    try {
      const e = await window.api.backup.estimateSnapshot()
      snapshotEstimate.value = { bytes: e.bytes, files: e.files }
    } catch {
      snapshotEstimate.value = null
    }
  }

  async function onCreateSnapshot(): Promise<void> {
    dbBusy.value = 'snapshot'
    dbMsg.value = ''
    try {
      const r = await window.api.backup.createSnapshot()
      if (!r.created) dbMsg.value = '已取消创建快照'
      else {
        const mb = ((r.bytes ?? 0) / 1024 / 1024).toFixed(1)
        dbMsg.value = `库快照已创建：${r.dir}（${mb} MB，${r.files ?? 0} 个文件）`
      }
    } catch (error) {
      useToast().error('创建库快照失败', { description: (error as Error).message })
    } finally {
      dbBusy.value = null
    }
  }

  async function onRestoreSnapshot(): Promise<void> {
    dbBusy.value = 'restore'
    dbMsg.value = ''
    try {
      const r = await window.api.backup.restoreSnapshot()
      if (!r.restored) dbMsg.value = '已取消从快照恢复'
      else {
        dbMsg.value = `已从 ${r.dir ?? ''} 恢复，应用正在重启…（旧数据保留为 .pre-restore-*）`
      }
    } catch (error) {
      useToast().error('从快照恢复失败', { description: (error as Error).message })
    } finally {
      dbBusy.value = null
    }
  }

  async function onExportDb(): Promise<void> {
    dbBusy.value = 'export'
    dbMsg.value = ''
    try {
      const path = await window.api.backup.exportDb()
      dbMsg.value = path ? `数据库已导出：${path}` : '已取消导出'
    } catch (error) {
      useToast().error('数据库导出失败', { description: (error as Error).message })
    } finally {
      dbBusy.value = null
    }
  }

  async function onImportDb(): Promise<void> {
    dbBusy.value = 'import'
    dbMsg.value = ''
    try {
      const r = await window.api.backup.importDb()
      if (!r.imported) dbMsg.value = '已取消导入'
      else dbMsg.value = `已导入 ${r.filePath ?? ''}，应用正在重启…`
    } catch (error) {
      useToast().error('数据库导入失败', { description: (error as Error).message })
    } finally {
      dbBusy.value = null
    }
  }

  async function onFactoryReset(): Promise<void> {
    dbBusy.value = 'reset'
    dbMsg.value = ''
    try {
      const ok = await window.api.backup.factoryReset()
      dbMsg.value = ok ? '已确认清空，应用正在重启并重建空库…' : '已取消恢复出厂'
    } catch (error) {
      useToast().error('恢复出厂失败', { description: (error as Error).message })
    } finally {
      dbBusy.value = null
    }
  }

  // ── M-04：元数据清单导出/导入 ──
  const metadataBusy = ref<'csv' | 'json' | 'import' | null>(null)
  const metadataMsg = ref('')

  async function onExportMetadata(format: 'csv' | 'json'): Promise<void> {
    metadataBusy.value = format
    metadataMsg.value = ''
    try {
      const r = await window.api.photos.exportMetadata({ format, scope: 'all' })
      metadataMsg.value = r.ok
        ? `已导出 ${r.count ?? 0} 条：${r.path ?? ''}`
        : r.error || '导出失败'
    } catch (error) {
      useToast().error('元数据导出失败', { description: (error as Error).message })
    } finally {
      metadataBusy.value = null
    }
  }

  async function onImportMetadata(): Promise<void> {
    metadataBusy.value = 'import'
    metadataMsg.value = ''
    try {
      const r = await window.api.photos.importMetadata()
      if (r.canceled) {
        metadataMsg.value = '已取消导入'
      } else if (!r.ok || !r.summary) {
        metadataMsg.value = r.error || '导入失败'
      } else {
        const s = r.summary
        metadataMsg.value =
          `更新 ${s.updated}/${s.total} 条（${r.strategy === 'fill-empty' ? '只补空值' : '覆盖清单值'}）` +
          `；未匹配 ${s.unmatched}，同名歧义 ${s.ambiguous}，无效 ${s.invalid}` +
          `，字段错误 ${s.fieldErrors}，写入失败 ${s.failed.length}`
        if (s.updated > 0) window.dispatchEvent(new CustomEvent('leaf:refresh-photos'))
      }
    } catch (error) {
      useToast().error('元数据导入失败', { description: (error as Error).message })
    } finally {
      metadataBusy.value = null
    }
  }
  return {
    backupCfg,
    backupKeep,
    backupRunning,
    backupMsg,
    loadBackupConfig,
    saveBackupConfig,
    setBackupEnabled,
    setBackupInterval,
    setBackupKeep,
    onBackupNow,
    onOpenBackupDir,
    dbBusy,
    dbMsg,
    snapshotEstimate,
    loadSnapshotEstimate,
    onCreateSnapshot,
    onRestoreSnapshot,
    onExportDb,
    onImportDb,
    onFactoryReset,
    metadataBusy,
    metadataMsg,
    onExportMetadata,
    onImportMetadata
  }
}
