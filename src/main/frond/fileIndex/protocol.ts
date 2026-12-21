/** 文件索引 worker RPC 协议（主进程客户端 ↔ utilityProcess worker） */
export type FileIndexRequestType = 'status' | 'indexRoots' | 'search' | 'hasPath' | 'clear'

export interface FileIndexRequest {
  id: number
  type: FileIndexRequestType
  payload?: unknown
}

export interface FileIndexResponse {
  id: number
  ok: boolean
  result?: unknown
  error?: string
}

const REQUEST_TYPES = new Set<string>(['status', 'indexRoots', 'search', 'hasPath', 'clear'])

export function makeRequest(
  id: number,
  type: FileIndexRequestType,
  payload?: unknown
): FileIndexRequest {
  return payload === undefined ? { id, type } : { id, type, payload }
}

export function isFileIndexRequest(value: unknown): value is FileIndexRequest {
  if (!value || typeof value !== 'object') return false
  const msg = value as Record<string, unknown>
  return (
    typeof msg.id === 'number' &&
    Number.isFinite(msg.id) &&
    typeof msg.type === 'string' &&
    REQUEST_TYPES.has(msg.type)
  )
}

export function makeResponse(
  id: number,
  ok: boolean,
  result?: unknown,
  error?: string
): FileIndexResponse {
  return ok ? { id, ok, result } : { id, ok, error: error ?? 'file-index worker error' }
}

export function isFileIndexResponse(value: unknown): value is FileIndexResponse {
  if (!value || typeof value !== 'object') return false
  const msg = value as Record<string, unknown>
  return typeof msg.id === 'number' && typeof msg.ok === 'boolean'
}
