import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { confirmDialog } from '@views/photos/composables/useDialogs'

export function useSettingsMigration(_ctx: SettingsCtx): SettingsCtx {
  // ── K-09：整库迁移向导（U 盘 / 移动硬盘）──
  const migrationTarget = ref('')
  const migrationName = ref('LeafLibrary-移动硬盘')
  const migrationBusy = ref(false)
  const migrationMsg = ref('')
  const migrationProgress = ref<{
    phase: 'scan' | 'copy' | 'verify' | 'done'
    current: number
    total: number
    bytes: number
    totalBytes: number
    file?: string
  } | null>(null)
  const migratedLibraryId = ref('')
  let offMigrationProgress: (() => void) | null = null

  onMounted(() => {
    offMigrationProgress = window.api.libraries.onMigrationProgress((p) => {
      migrationProgress.value = p
    })
  })
  onBeforeUnmount(() => {
    offMigrationProgress?.()
    offMigrationProgress = null
  })

  async function pickMigrationTarget(): Promise<void> {
    try {
      const dir = await window.api.libraries.pickMigrationTarget()
      if (dir) migrationTarget.value = dir
    } catch (error) {
      migrationMsg.value = `选择目录失败：${(error as Error).message}`
    }
  }

  function migrationPercent(): number {
    const p = migrationProgress.value
    if (!p) return 0
    if (p.phase === 'verify' || p.phase === 'done') return 100
    if (p.phase === 'scan') return 0
    if (p.totalBytes > 0) return Math.min(99, Math.round((p.bytes / p.totalBytes) * 100))
    return p.total > 0 ? Math.min(99, Math.round((p.current / p.total) * 100)) : 0
  }

  async function runMigration(): Promise<void> {
    if (!migrationTarget.value) {
      migrationMsg.value = '请先选择目标文件夹（U 盘 / 移动硬盘上的空目录）'
      return
    }
    migrationBusy.value = true
    migrationMsg.value = ''
    migrationProgress.value = null
    try {
      const r = await window.api.libraries.migrateTo(
        migrationTarget.value,
        migrationName.value.trim() || 'LeafLibrary'
      )
      if (!r.ok) {
        migrationMsg.value = `迁移失败：${r.error ?? '未知错误'}`
        return
      }
      migratedLibraryId.value = r.entry?.id ?? ''
      const mb = (r.bytes / 1048576).toFixed(1)
      migrationMsg.value = `迁移完成：${r.files} 个文件 / ${mb} MB → ${r.path}\n数据库已做完整性检查；确认无误后可切换并重启。`
    } catch (error) {
      migrationMsg.value = `迁移失败：${(error as Error).message}`
    } finally {
      migrationBusy.value = false
    }
  }

  async function switchToMigrated(): Promise<void> {
    if (!migratedLibraryId.value) return
    if (
      !(await confirmDialog(
        '切换到新库',
        '切换到迁移后的新库并重启 Leaf？原库不会被删除，可随时切回。',
        '切换并重启'
      ))
    )
      return
    await window.api.libraries.switchTo(migratedLibraryId.value)
  }
  return {
    migrationTarget,
    migrationName,
    migrationBusy,
    migrationMsg,
    migrationProgress,
    migratedLibraryId,
    offMigrationProgress,
    pickMigrationTarget,
    migrationPercent,
    runMigration,
    switchToMigrated
  }
}
