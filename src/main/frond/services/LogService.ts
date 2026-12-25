/**
 * Frond 模块日志适配：统一写入 Leaf 主进程日志，同时提供 debug 级别兼容方法。
 */
import { log as leafLog } from '../../services/LogService'

export const log = {
  debug(scope: string, msg: string, error?: unknown): void {
    if (error === undefined) console.debug(`[${scope}] ${msg}`)
    else console.debug(`[${scope}] ${msg}`, error)
  },
  info(scope: string, msg: string): void {
    leafLog.info(scope, msg)
  },
  warn(scope: string, msg: string, error?: unknown): void {
    leafLog.warn(scope, msg, error)
  },
  error(scope: string, msg: string, error?: unknown): void {
    leafLog.error(scope, msg, error)
  }
}
