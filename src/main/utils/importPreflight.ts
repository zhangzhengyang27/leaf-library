/**
 * B-19：导入前可读性探测。
 *
 * 只读卷、UNC、OneDrive 占位文件的 `stat` 可能很快返回，但真正打开/读取时才
 * 触发下载或权限失败；网络盘更可能直接卡住。这里对每个文件做一次 1 字节读取，
 * 并用超时兜底，把「不可读/超时」变成逐文件失败报告，而不是拖死整批导入。
 */
import { promises as fs } from 'node:fs'

export interface ImportProbeFailure {
  path: string
  reason: string
}

interface ProbeOptions {
  /** 单文件打开+首字节读取的超时（毫秒） */
  timeoutMs?: number
  /** 同时探测的文件数（网络盘不要打满） */
  concurrency?: number
}

function withTimeout<T>(promise: Promise<T>, ms: number, reason: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(reason)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/** 单文件：能 open('r') 且能读到 1 字节才算可导入 */
export async function probeImportFile(
  path: string,
  timeoutMs = 2500
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const holder: { handle: Awaited<ReturnType<typeof fs.open>> | null } = { handle: null }
  let timedOut = false
  try {
    await withTimeout(
      (async () => {
        const st = await fs.stat(path)
        if (!st.isFile()) throw new Error('不是普通文件')
        const opened = await fs.open(path, 'r')
        // 超时已经返回后底层 open 才完成：立刻关掉，避免句柄泄漏
        if (timedOut) {
          await opened.close().catch(() => {})
          return
        }
        holder.handle = opened
        const buf = Buffer.alloc(1)
        await opened.read(buf, 0, 1, 0)
      })(),
      timeoutMs,
      `读取超时（>${timeoutMs}ms）`
    )
    return { ok: true }
  } catch (error) {
    if ((error as Error).message.startsWith('读取超时')) timedOut = true
    return { ok: false, reason: (error as Error).message || '文件不可读' }
  } finally {
    if (holder.handle) {
      try {
        await holder.handle.close()
      } catch {
        /* 超时后底层句柄可能仍在收尾，关不掉不阻塞报告 */
      }
    }
  }
}

/** 批量探测：限制并发，保持输入顺序返回可读列表 */
export async function probeImportFiles(
  paths: string[],
  opts: ProbeOptions = {}
): Promise<{ readable: string[]; failures: ImportProbeFailure[] }> {
  const timeoutMs = opts.timeoutMs ?? 2500
  const concurrency = Math.max(1, Math.min(16, opts.concurrency ?? 8))
  const readable: string[] = []
  const failures: ImportProbeFailure[] = []
  const results = new Array<{ ok: true } | { ok: false; reason: string }>(paths.length)
  let cursor = 0

  async function worker(): Promise<void> {
    while (cursor < paths.length) {
      const index = cursor++
      results[index] = await probeImportFile(paths[index], timeoutMs)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, () => worker()))
  for (let i = 0; i < paths.length; i++) {
    const r = results[i]
    if (!r) continue
    if (r.ok) readable.push(paths[i])
    else failures.push({ path: paths[i], reason: r.reason })
  }
  return { readable, failures }
}
