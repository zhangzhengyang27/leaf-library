/**
 * I-13：日志脱敏。
 *
 * 日志/诊断包会离开本机，路径、URL 查询串、Authorization 头都可能带隐私。
 * 这里只做“可机器判定”的脱敏，不做全文 NLP：
 * - home / userData 路径 → ~ / <userData>
 * - URL 查询串里的 token/api_key/secret/password/signature → <redacted>
 * - Authorization: Bearer xxx / Bearer xxx → Bearer <redacted>
 */
import type { LogEntry } from '../../shared/types'

export interface LogRedactionOptions {
  homeDir?: string
  userDataDir?: string
  extraSecrets?: string[]
}

const SECRET_QUERY_RE =
  /([?&](?:token|access_token|refresh_token|api[_-]?key|key|secret|password|passwd|auth|signature|sig)=)[^&#\s]+/gi
const AUTH_HEADER_RE =
  /((?:authorization|proxy-authorization)\s*[:=]\s*(?:bearer\s+)?)[A-Za-z0-9._~+/=-]{8,}/gi
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function pathVariants(p: string): string[] {
  const set = new Set<string>([p])
  set.add(p.replace(/\\/g, '/'))
  set.add(p.replace(/\//g, '\\'))
  return [...set].filter(Boolean)
}

export function redactLogText(input: string, opts: LogRedactionOptions = {}): string {
  let out = input
  if (opts.homeDir) {
    for (const v of pathVariants(opts.homeDir)) {
      out = out.replace(new RegExp(escapeRegExp(v), 'g'), '~')
    }
  }
  if (opts.userDataDir) {
    for (const v of pathVariants(opts.userDataDir)) {
      out = out.replace(new RegExp(escapeRegExp(v), 'g'), '<userData>')
    }
  }
  for (const secret of opts.extraSecrets ?? []) {
    if (secret.length >= 4) out = out.split(secret).join('<redacted>')
  }
  out = out.replace(SECRET_QUERY_RE, '$1<redacted>')
  out = out.replace(AUTH_HEADER_RE, '$1<redacted>')
  out = out.replace(BEARER_RE, 'Bearer <redacted>')
  return out
}

export function redactLogEntry(entry: LogEntry, opts: LogRedactionOptions = {}): LogEntry {
  return {
    ...entry,
    msg: redactLogText(entry.msg, opts),
    stack: entry.stack ? redactLogText(entry.stack, opts) : entry.stack
  }
}
