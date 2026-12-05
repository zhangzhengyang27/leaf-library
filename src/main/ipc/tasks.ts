/** G-08 · 统一任务中心 IPC（注册表 + 处理队列适配） */
import { ipcMain } from 'electron'
import { taskRegistry, type TaskSnapshot } from '../services/TaskRegistry'
import { getAssetProcessingRef } from '../services/assetProcessingRef'

const PROCESSING_TASK_ID = 'processing-queue'

function processingTask(): TaskSnapshot | null {
  const stats = getAssetProcessingRef()?.getQueueStats()
  if (!stats || (stats.pending === 0 && stats.running === 0)) return null
  const now = Date.now()
  return {
    id: PROCESSING_TASK_ID,
    kind: 'index',
    title: '缩略图 / 索引处理',
    status: stats.paused ? 'paused' : 'running',
    current: stats.running,
    total: stats.running + stats.pending,
    detail: `${stats.running} 运行 / ${stats.pending} 排队`,
    startedAt: now,
    updatedAt: now,
    speedPerSec: 0,
    etaSec: null,
    failedItems: [],
    pausable: true,
    cancellable: true,
    error: ''
  }
}

export function registerTaskIpcHandlers(): void {
  ipcMain.handle('tasks:list', (): TaskSnapshot[] => {
    const list = taskRegistry.list()
    const proc = processingTask()
    return proc ? [proc, ...list] : list
  })

  ipcMain.handle('tasks:cancel', (_e, id: unknown): boolean => {
    if (id === PROCESSING_TASK_ID) {
      getAssetProcessingRef()?.cancelPending()
      return true
    }
    return typeof id === 'string' ? taskRegistry.cancel(id) : false
  })

  ipcMain.handle('tasks:setPaused', (_e, id: unknown, paused: unknown): boolean => {
    if (id === PROCESSING_TASK_ID) {
      const ref = getAssetProcessingRef()
      if (!ref) return false
      if (paused === true) ref.pause()
      else ref.resume()
      return true
    }
    return typeof id === 'string' ? taskRegistry.setPaused(id, paused === true) : false
  })
}
