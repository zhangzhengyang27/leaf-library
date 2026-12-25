/**
 * Frond · file-index-worker（utilityProcess 独立索引进程入口）
 *
 * 主进程经 utilityProcess.fork 拉起，argv[2] = userData 路径；
 * 扫描、SQLite 写入、FTS5 rebuild 全在本进程，主进程只做 RPC 代理。
 */
import { join } from 'path'
import { FileIndexEngine } from '../fileIndex/engine'
import { isFileIndexRequest, makeResponse, type FileIndexRequestType } from '../fileIndex/protocol'

interface ParentPortLike {
  postMessage(message: unknown): void
  on(event: 'message', listener: (event: { data: unknown }) => void): void
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
if (!parentPort) {
  throw new Error('file-index-worker 必须在 Electron utilityProcess 中运行')
}

const userDataPath = process.argv[2]
if (!userDataPath) {
  throw new Error('file-index-worker 缺少 userData 路径参数')
}

let engine: FileIndexEngine | null = null
try {
  engine = new FileIndexEngine(join(userDataPath, 'frond-file-index.sqlite'), {
    legacyJsonPath: join(userDataPath, 'frond-file-index.json')
  })
} catch (error) {
  console.error('[file-index-worker] 初始化索引引擎失败:', (error as Error).message)
}

function requireEngine(): FileIndexEngine {
  if (!engine) throw new Error('文件索引引擎不可用')
  return engine
}

async function handle(type: FileIndexRequestType, payload: unknown): Promise<unknown> {
  switch (type) {
    case 'status':
      return requireEngine().status()
    case 'indexRoots': {
      const roots = Array.isArray(payload)
        ? payload.filter((r): r is string => typeof r === 'string').slice(0, 10)
        : []
      return requireEngine().indexRoots(roots)
    }
    case 'search': {
      const p = (payload ?? {}) as { query?: unknown; limit?: unknown }
      const query = typeof p.query === 'string' ? p.query : ''
      const limit = typeof p.limit === 'number' && Number.isFinite(p.limit) ? p.limit : 20
      return requireEngine().search(query, limit)
    }
    case 'hasPath':
      return requireEngine().hasPath(typeof payload === 'string' ? payload : '')
    case 'clear':
      return requireEngine().clear()
  }
}

parentPort.on('message', (event) => {
  const msg = event?.data
  if (!isFileIndexRequest(msg)) return
  void handle(msg.type, msg.payload)
    .then((result) => parentPort.postMessage(makeResponse(msg.id, true, result)))
    .catch((error: unknown) =>
      parentPort.postMessage(makeResponse(msg.id, false, undefined, (error as Error).message))
    )
})

process.on('exit', () => {
  try {
    engine?.close()
  } catch {
    /* noop */
  }
})
