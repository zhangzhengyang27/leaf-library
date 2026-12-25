/**
 * Leaf · Log IPC（导出 + telemetry mode 切换）
 *
 * 暴露给渲染端：
 * - log:export         导出当前 ring buffer + meta 为 JSON 文件，返回绝对路径
 * - log:getMode        取当前 telemetry mode
 * - log:setMode        切换 mode（持久化到 pref_preferences）
 *
 * 遥测仅本地 off / local 两档（D-041：明确不做远程上报）。
 */

import { app, dialog, shell } from 'electron'
import { join } from 'node:path'
import { log } from '../services/LogService'
import type { TelemetryMode } from '../../shared/types'

import { safeHandle } from '../ipc/utils'
export function registerLogIpcHandlers(): void {
  safeHandle('log:preview', () => log.preview())

  // J-09：渲染层未捕获错误/未处理 Promise 统一落主进程日志。
  // 只收字符串并截断，不接收任意对象，避免把 DOM/大对象带进来。
  safeHandle('log:renderer', (_e, payload: unknown): boolean => {
    const p = payload as { level?: unknown; message?: unknown; stack?: unknown } | null
    if (!p || (p.level !== 'warn' && p.level !== 'error')) return false
    const message = typeof p.message === 'string' ? p.message.slice(0, 1000) : ''
    const stack = typeof p.stack === 'string' ? p.stack.slice(0, 4000) : undefined
    if (!message) return false
    if (p.level === 'error') log.error('renderer', message, stack ? new Error(stack) : undefined)
    else log.warn('renderer', message)
    return true
  })

  safeHandle(
    'log:export',
    async (_e, options?: { onlyErrors?: boolean }): Promise<string | null> => {
      const onlyErrors = options?.onlyErrors === true
      const filePath = await log.export({ onlyErrors })
      // 友好地弹一个「保存到…」对话框，让用户主动选路径
      const result = await dialog.showMessageBox({
        type: 'info',
        message: onlyErrors ? '错误日志已导出（已脱敏）' : '日志已导出（已脱敏）',
        detail: `${filePath}\n\n导出前已把 home/userData 路径、URL token、Authorization/Bearer 替换为 ~ / <userData> / <redacted>。`,
        buttons: ['打开所在目录', '确定'],
        defaultId: 0,
        cancelId: 1
      })
      if (result.response === 0) {
        shell.showItemInFolder(filePath)
      }
      return filePath
    }
  )

  safeHandle('log:exportDiagnostics', async (): Promise<string | null> => {
    const filePath = await log.exportDiagnostics()
    const result = await dialog.showMessageBox({
      type: 'info',
      message: '诊断包已导出（已脱敏）',
      detail: `${filePath}\n\n包含运行环境、最近日志、数据库体量与 quick_check 结果；不含素材路径与 API Key。`,
      buttons: ['打开所在目录', '确定'],
      defaultId: 0,
      cancelId: 1
    })
    if (result.response === 0) {
      shell.showItemInFolder(filePath)
    }
    return filePath
  })

  safeHandle('log:getCrashReporting', (): boolean => log.getCrashReportingEnabled())
  safeHandle('log:setCrashReporting', (_e, enabled: boolean): boolean => {
    if (typeof enabled !== 'boolean') throw new TypeError('enabled 需为 boolean')
    log.setCrashReportingEnabled(enabled)
    return log.getCrashReportingEnabled()
  })
  safeHandle('log:listCrashes', () => log.listCrashes())
  safeHandle('log:openCrashDir', async (): Promise<string> => {
    const dir = join(app.getPath('userData'), 'crashes')
    return shell.openPath(dir)
  })

  safeHandle('log:getMode', (): TelemetryMode => log.getMode())
  safeHandle('log:setMode', (_e, mode: TelemetryMode): TelemetryMode => {
    if (mode !== 'off' && mode !== 'local') {
      throw new TypeError('mode 需为 off 或 local')
    }
    log.setMode(mode)
    return log.getMode()
  })
}
