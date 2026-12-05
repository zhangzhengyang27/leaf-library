/**
 * F16：库定时备份 IPC（配置读写 / 立即备份 / 打开备份目录）。
 *
 * 注册时启动到期检查定时器（自包含，main/index.ts 仅一行注册）。
 */
import { ipcMain, shell, type BrowserWindow } from 'electron'
import { existsSync } from 'fs'
import { backupSchedulerService } from '../services/BackupSchedulerService'
import { taskRegistry } from '../services/TaskRegistry'
import {
  createLibrarySnapshot,
  estimateLibrarySnapshot,
  exportDb,
  factoryReset,
  importDb,
  restoreLibrarySnapshot
} from '../db/dbBackup'

export function registerBackupIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle('backup:getConfig', () => backupSchedulerService.getConfig())

  ipcMain.handle(
    'backup:setConfig',
    (_e, patch: { enabled?: boolean; intervalDays?: number; keep?: number }) =>
      backupSchedulerService.setConfig(patch)
  )

  ipcMain.handle('backup:runNow', async () => {
    const task = taskRegistry.start({ kind: 'backup', title: '数据库自动备份', cancellable: false })
    try {
      const r = await backupSchedulerService.runNow()
      taskRegistry.update(task.id, { detail: '备份完成' })
      taskRegistry.finish(task.id)
      return r
    } catch (err) {
      taskRegistry.fail(task.id, err instanceof Error ? err.message : String(err))
      throw err
    }
  })

  ipcMain.handle('backup:openDir', () => {
    const dir = backupSchedulerService.getConfig().dir
    if (!existsSync(dir)) return false
    void shell.openPath(dir)
    return true
  })

  // I-04：整库导出/导入与恢复出厂。导入和清空都会在确认后重启应用。
  ipcMain.handle('backup:exportDb', () => exportDb(getMainWindow))
  ipcMain.handle('backup:importDb', () => importDb(getMainWindow))
  ipcMain.handle('backup:factoryReset', () => factoryReset(getMainWindow))

  // I-04：含原文件的库快照（DB + images/thumbs/...）；恢复后重启。
  ipcMain.handle('backup:estimateSnapshot', () => estimateLibrarySnapshot())
  ipcMain.handle('backup:createSnapshot', async () => {
    const task = taskRegistry.start({ kind: 'export', title: '整库快照（DB + 原文件）', cancellable: false })
    try {
      const r = await createLibrarySnapshot(getMainWindow)
      taskRegistry.update(task.id, { detail: r?.dir ?? '快照完成' })
      taskRegistry.finish(task.id)
      return r
    } catch (err) {
      taskRegistry.fail(task.id, err instanceof Error ? err.message : String(err))
      throw err
    }
  })
  ipcMain.handle('backup:restoreSnapshot', () => restoreLibrarySnapshot(getMainWindow))

  // 到期检查定时器（启动即挂上；首查延迟 30s 由服务内部控制）
  if (backupSchedulerService.getConfig().enabled) {
    backupSchedulerService.start()
  }
}
