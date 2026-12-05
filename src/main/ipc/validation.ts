import type { ZodType } from 'zod'

/**
 * I-07：IPC 入参 schema 校验。
 *
 * 只在主进程边界做「形状/范围」校验；业务语义（路径是否入库、id 是否存在）
 * 仍由各 handler/repo 负责。校验失败抛 `IPC_INVALID_ARGS`，不把原始入参写进
 * 错误（可能含用户路径/口令），只回字段名与规则。
 */
export class IpcValidationError extends Error {
  readonly code = 'IPC_INVALID_ARGS'

  constructor(channel: string, issues: Array<{ path: PropertyKey[]; message: string }>) {
    const detail = issues
      .slice(0, 3)
      .map((i) => `${i.path.length ? i.path.map(String).join('.') : 'args'}: ${i.message}`)
      .join('; ')
    super(`IPC_INVALID_ARGS ${channel}: ${detail}`)
    this.name = 'IpcValidationError'
  }
}

export type IpcArgsSchema = ZodType

/** 校验一整个参数元组；成功返回 schema 归一化后的参数（如 trim/默认值） */
export function validateIpcArgs(
  channel: string,
  schema: IpcArgsSchema,
  args: unknown[]
): unknown[] {
  const parsed = schema.safeParse(args)
  if (!parsed.success) throw new IpcValidationError(channel, parsed.error.issues)
  return parsed.data as unknown[]
}

/**
 * I-07 的兜底门禁：没显式 schema 的通道至少限制参数个数。
 * 超过 handler 声明形参的多余实参一律拒绝——IPC 是外部可调用边界，
 * 多出来的参数过去会被静默忽略，既掩盖调用方 bug，也方便将来某个
 * `...args` 重构把内部函数暴露成任意入参。rest 形参无法可靠计数，放行。
 */
export function validateIpcArity(channel: string, maxArgs: number, args: unknown[]): unknown[] {
  if (args.length > maxArgs) {
    throw new IpcValidationError(channel, [
      { path: [], message: `expected at most ${maxArgs} argument(s), got ${args.length}` }
    ])
  }
  return args
}

/** 从 handler 形参个数推默认上限；rest 形参返回 null（不设限） */
export function declaredMaxArgs(fn: (...args: never[]) => unknown, skipFirst = false): number | null {
  const src = Function.prototype.toString.call(fn)
  if (/\.\.\.[A-Za-z_$]/.test(src)) return null
  return Math.max(0, fn.length - (skipFirst ? 1 : 0))
}
