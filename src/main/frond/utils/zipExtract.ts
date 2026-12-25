/**
 * 安全解包 zip（启动器插件导入/市场更新共用）
 *
 * - zip slip：拒绝含 `..`、NUL 或解析后逃逸 destDir 的条目
 * - zip bomb：条目数 + 解压后总字节双上限；并按实际流出字节再兜底一次
 * - 流错误必须挂监听，避免损坏包击穿主进程
 */
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'fs'
import { dirname, resolve, sep } from 'path'
import yauzl from 'yauzl'

const MAX_ENTRIES = 5000
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024

export function extractZipSafely(
  zipPath: string,
  destDir: string
): Promise<{ ok: boolean; error?: string }> {
  return new Promise((settle) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zip) => {
      if (err || !zip) {
        settle({ ok: false, error: '插件包损坏或不是有效的 zip' })
        return
      }
      const safeRoot = resolve(destDir) + sep
      let failed: string | null = null
      let entryCount = 0
      let totalBytes = 0
      const abort = (message: string): void => {
        if (failed) return
        failed = message
        zip.close()
        settle({ ok: false, error: message })
      }
      zip.on('entry', (entry: yauzl.Entry) => {
        if (failed) return
        const name = entry.fileName
        if (name.endsWith('/')) {
          zip.readEntry()
          return
        }
        if (
          name.includes('\0') ||
          name.includes('..') ||
          resolve(destDir, name).startsWith(safeRoot) === false
        ) {
          abort(`包内含不安全的路径: ${name}`)
          return
        }
        entryCount += 1
        totalBytes += entry.uncompressedSize
        if (entryCount > MAX_ENTRIES) {
          abort(`插件包条目数超过上限（${MAX_ENTRIES}）`)
          return
        }
        if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
          abort(`插件包解压后体积超过上限（${MAX_UNCOMPRESSED_BYTES / 1024 / 1024} MB）`)
          return
        }
        zip.openReadStream(entry, (serr, stream) => {
          if (serr || !stream) {
            abort('包内条目无法读取')
            return
          }
          const target = resolve(destDir, name)
          if (!existsSync(dirname(target))) mkdirSync(dirname(target), { recursive: true })
          const out = createWriteStream(target)
          let written = 0
          out.on('close', () => zip.readEntry())
          out.on('error', () => abort('解包写盘失败'))
          stream.on('data', (chunk: Buffer) => {
            written += chunk.length
            if (written > MAX_UNCOMPRESSED_BYTES) {
              out.destroy()
              abort(`插件包解压后体积超过上限（${MAX_UNCOMPRESSED_BYTES / 1024 / 1024} MB）`)
            }
          })
          stream.on('error', (streamErr) => {
            out.destroy()
            abort(`包内条目解压失败: ${(streamErr as Error).message}`)
          })
          stream.pipe(out)
        })
      })
      zip.on('end', () => {
        if (!failed) settle({ ok: true })
      })
      zip.on('error', () => settle({ ok: false, error: '插件包损坏或不是有效的 zip' }))
      zip.readEntry()
    })
  })
}

/** 解到临时目录，定位含 plugin.json 的最外层目录（兼容 zip 顶层多包一层目录） */
export async function extractPluginPackage(
  zipPath: string,
  tempDir: string
): Promise<{ ok: boolean; dir?: string; error?: string }> {
  const res = await extractZipSafely(zipPath, tempDir)
  if (!res.ok) {
    rmSync(tempDir, { recursive: true, force: true })
    return res
  }
  const direct = resolve(tempDir)
  if (existsSync(resolve(direct, 'plugin.json'))) return { ok: true, dir: direct }
  try {
    const { readdirSync, statSync } = await import('fs')
    const dirs = readdirSync(direct).filter((name) => {
      try {
        return statSync(resolve(direct, name)).isDirectory()
      } catch {
        return false
      }
    })
    if (dirs.length === 1 && existsSync(resolve(direct, dirs[0]!, 'plugin.json'))) {
      return { ok: true, dir: resolve(direct, dirs[0]!) }
    }
  } catch {
    /* ignore */
  }
  rmSync(tempDir, { recursive: true, force: true })
  return { ok: false, error: '插件包内未找到 plugin.json' }
}
