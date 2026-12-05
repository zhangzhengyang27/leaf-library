/** K-09 · 迁移向导 IPC（选目标目录 / 执行迁移 / 进度） */
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { migrateLibraryTo, type MigrationProgress } from '../services/LibraryMigrationService'

export function registerLibraryMigrationIpcHandlers(): void {
  ipcMain.handle('libraries:pickMigrationTarget', async (event): Promise<string | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = win
      ? await dialog.showOpenDialog(win, {
          title: '选择 U 盘 / 移动硬盘上的目标文件夹',
          properties: ['openDirectory', 'createDirectory']
        })
      : await dialog.showOpenDialog({
          title: '选择 U 盘 / 移动硬盘上的目标文件夹',
          properties: ['openDirectory', 'createDirectory']
        })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle(
    'libraries:migrateTo',
    async (event, parentDir: unknown, name: unknown) => {
      if (typeof parentDir !== 'string' || typeof name !== 'string') {
        return { ok: false, files: 0, bytes: 0, error: '参数不合法' }
      }
      return migrateLibraryTo(parentDir, name, (p: MigrationProgress) => {
        if (!event.sender.isDestroyed()) event.sender.send('libraries:migrationProgress', p)
      })
    }
  )
}
