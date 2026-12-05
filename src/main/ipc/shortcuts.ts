import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { SHORTCUT_DEFS } from '../../shared/shortcut'
import {
  getShortcutMap,
  resetShortcutMap,
  setShortcutMap,
  shortcutConfigSnapshot
} from '../modules/shortcutConfig'
import { installAppMenu } from '../modules/appMenu'

function broadcastChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('shortcuts:changed')
  }
}

/** G-02：设置页快捷键面板的读写 / 导入导出 */
export function registerShortcutIpcHandlers(): void {
  ipcMain.handle('shortcuts:getConfig', () => ({
    defs: SHORTCUT_DEFS,
    values: getShortcutMap()
  }))

  ipcMain.handle('shortcuts:setConfig', (_event, map: unknown) => {
    const result = setShortcutMap(map)
    if (result.ok) {
      installAppMenu()
      broadcastChanged()
    }
    return result
  })

  ipcMain.handle('shortcuts:resetConfig', () => {
    const values = resetShortcutMap()
    installAppMenu()
    broadcastChanged()
    return { defs: SHORTCUT_DEFS, values }
  })

  ipcMain.handle('shortcuts:exportConfig', async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      title: '导出快捷键配置',
      defaultPath: 'leaf-shortcuts.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (canceled || !filePath) return { ok: false as const, canceled: true as const }
    writeFileSync(filePath, `${JSON.stringify(shortcutConfigSnapshot(), null, 2)}\n`, 'utf8')
    return { ok: true as const, path: filePath }
  })

  ipcMain.handle('shortcuts:importConfig', async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
      title: '导入快捷键配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (canceled || filePaths.length === 0) return { ok: false as const, canceled: true as const }
    try {
      const parsed = JSON.parse(readFileSync(filePaths[0]!, 'utf8')) as unknown
      const result = setShortcutMap(parsed)
      if (result.ok) {
        installAppMenu()
        broadcastChanged()
      }
      return result
    } catch (error) {
      return {
        ok: false as const,
        values: {},
        conflicts: [],
        error: `配置文件读不出来：${(error as Error).message}`
      }
    }
  })
}
