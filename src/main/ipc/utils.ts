import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { homedir } from 'node:os'
import { log } from '../services/LogService'
import {
  declaredMaxArgs,
  validateIpcArgs,
  validateIpcArity,
  type IpcArgsSchema
} from './validation'

// IPC 边界：参数由各 handler 自行收窄，这里只能表达任意入参/返回值
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type IpcHandler = (event: IpcMainInvokeEvent, ...args: any[]) => any | Promise<any>

/**
 * 错误脱敏（审查 P3-18）：原始 fs/DB 错误 message 常含绝对路径（甚至库外路径），
 * 直接抛给渲染层是信息泄露面。主进程日志留全量，渲染层只收脱敏后的 message。
 */
function sanitizeError(err: unknown): Error {
  return new Error(sanitizeIpcMessage(err), { cause: err instanceof Error ? err : undefined })
}

/** 供 catch 块里以 `{ ok:false, error }` 形式返回的 handler 复用的脱敏版 */
export function sanitizeIpcMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  let msg = raw
  try {
    const userData = app.getPath('userData')
    const home = homedir()
    if (msg.includes(userData)) msg = msg.split(userData).join('~/.leaf')
    if (msg.includes(home)) msg = msg.split(home).join('~')
  } catch {
    /* ignore */
  }
  return msg
}

/**
 * 裸 `ipcMain.handle` 的统一替代（审查 2026-12-17 P1）。
 *
 * 此前只有 photos/deepseek/notifications/screenshots 走 registerHandlers/registerPrefixedHandlers，
 * 其余约 170 个通道直接 `ipcMain.handle`：异常带着完整绝对路径原样进渲染层，
 * 多余实参也不拦截。这里与 registerHandlers 同口径：统一 log + 脱敏 + 形参个数兜底，
 * 并先 removeHandler 防重复注册。
 */
export function safeHandle(channel: string, handler: IpcHandler): void {
  const maxArgs = declaredMaxArgs(handler, true)
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      const checked = maxArgs === null ? args : validateIpcArity(channel, maxArgs, args)
      return await handler(event, ...checked)
    } catch (err) {
      log.error('ipc', `${channel} failed`, err)
      throw sanitizeError(err)
    }
  })
}

/**
 * 批量注册 IPC 处理器，减少样板代码。
 * 先移除已有 handler 防止重复注册报错。
 * 统一错误包装：log 原始错误，向渲染层抛脱敏后的错误。
 */
export function registerHandlers(map: Record<string, IpcHandler>): void {
  for (const [channel, handler] of Object.entries(map)) {
    const maxArgs = declaredMaxArgs(handler, true)
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        const checked = maxArgs === null ? args : validateIpcArity(channel, maxArgs, args)
        return await handler(event, ...checked)
      } catch (err) {
        log.error('ipc', `${channel} failed`, err)
        throw sanitizeError(err)
      }
    })
  }
}

/**
 * 将对象方法按前缀注册为 IPC 处理器。
 * 例如：prefix = 'photos', methods = { getAll: store.getAll }
 * 会注册 'photos:getAll' → handler
 * 先移除已有 handler 防止重复注册报错。
 * 统一错误包装：log 原始错误，向渲染层抛脱敏后的错误。
 */
export function registerPrefixedHandlers(
  prefix: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  methods: Record<string, (...args: any[]) => any | Promise<any>>,
  /** 可选：按方法名校验参数元组；未列出的通道保持原行为（I-07 渐进覆盖） */
  schemas: Record<string, IpcArgsSchema> = {}
): void {
  for (const [name, fn] of Object.entries(methods)) {
    const channel = `${prefix}:${name}`
    const schema = schemas[name]
    const maxArgs = schema ? null : declaredMaxArgs(fn)
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        const parsed = schema
          ? validateIpcArgs(channel, schema, args)
          : maxArgs === null
            ? args
            : validateIpcArity(channel, maxArgs, args)
        return await fn(...parsed)
      } catch (err) {
        log.error('ipc', `${channel} failed`, err)
        throw sanitizeError(err)
      }
    })
  }
}
