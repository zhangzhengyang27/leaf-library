import { watchedFoldersService } from '../services/WatchedFoldersService'
import { isScanDirAllowed } from '../utils/pathPolicy'

import { safeHandle } from '../ipc/utils'
/** 监控文件夹自动导入（阶段 4.4）：设置页「自动导入」分区用 */
export function registerWatchedFoldersIpcHandlers(): void {
  safeHandle('watched:list', () => watchedFoldersService.list())
  safeHandle('watched:add', (_e, folder: string) => {
    if (typeof folder !== 'string' || !folder.trim()) return watchedFoldersService.list()
    // 目录白名单（审查 P2-2）：只登记用户对话框选过的/库根内的目录
    if (!isScanDirAllowed(folder)) {
      throw new Error('目录不在允许监控的白名单内（请通过「选择文件夹」对话框选取）')
    }
    return watchedFoldersService.add(folder)
  })
  safeHandle('watched:remove', (_e, folder: string) => watchedFoldersService.remove(folder))
  safeHandle('watched:setEnabled', (_e, on: boolean) => {
    watchedFoldersService.setEnabled(on)
    return true
  })
}
