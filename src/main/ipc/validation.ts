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
