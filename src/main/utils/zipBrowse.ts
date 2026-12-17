/**
 * F18：ZIP 内容浏览（对齐 Eagle 压缩包浏览）。
 *
 * - listZipEntries：yauzl 惰性遍历目录项（不解压，仅读中央目录）
 * - 路径安全：拒绝绝对路径 / ../ 穿越 / 空名（zipEntryPathSafe 纯函数可单测）
 * - 提取：仅支持 <10MB 的图片与文本项，返回 data URL（渲染层直接预览，
 *   不落盘、不走 file://，规避任意文件读取面）
 */
import yauzl from 'yauzl'

export interface ZipEntry {
  name: string
  size: number
  isDir: boolean
  /** F-11：ZIP 传统加密/ZipCrypto 标记，加密项无法用当前只读流预览 */
  encrypted: boolean
}

const MAX_EXTRACT_BYTES = 10 * 1024 * 1024
/** F-11：嵌套 ZIP 读取上限（只读中央目录/按需取内层条目，防止 zip 炸弹） */
const MAX_NESTED_ZIP_BYTES = 50 * 1024 * 1024
const MAX_ZIP_DEPTH = 3
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml'
}
const TEXT_EXTS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'csv',
  'log',
  'yml',
  'yaml',
  'xml',
  'html',
  'htm'
])

/** 加密位判断（ZIP general purpose bit 0）：独立出来便于单测，无需造加密 zip */
export function isEncryptedZipEntry(generalPurposeBitFlag: number): boolean {
  return (generalPurposeBitFlag & 0x1) !== 0
}

/** zip 项名安全过滤（纯函数）：拒绝绝对路径/盘符/../穿越/空名/反斜杠混用 */
export function zipEntryPathSafe(name: string): boolean {
  if (!name) return false
  if (name.startsWith('/') || name.startsWith('\\')) return false
  if (/^[a-zA-Z]:/.test(name)) return false
  if (name.includes('\\')) return false
  const segs = name.split('/')
  if (segs.some((s) => s === '..')) return false
  return segs.filter(Boolean).length > 0
}

function extOf(name: string): string {
  const idx = name.lastIndexOf('.')
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : ''
}

function mimeOf(name: string): string | null {
  const ext = extOf(name)
  if (IMAGE_MIME[ext]) return IMAGE_MIME[ext]
  if (TEXT_EXTS.has(ext)) return 'text/plain'
  return null
}

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: true }, (err, zip) =>
      err ? reject(err) : resolve(zip)
    )
  })
}

function openZipBuffer(buffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, autoClose: true }, (err, zip) =>
      err ? reject(err) : resolve(zip)
    )
  })
}

/** 列出已打开 zip 的全部条目（目录项 size=0） */
function listEntriesOf(zip: yauzl.ZipFile, limit: number): Promise<ZipEntry[]> {
  return new Promise((resolve, reject) => {
    const out: ZipEntry[] = []
    zip.on('error', (err) => {
      zip.close()
      reject(err)
    })
    zip.on('entry', (entry: yauzl.Entry) => {
      if (out.length < limit) {
        out.push({
          name: entry.fileName,
          size: entry.uncompressedSize,
          isDir: entry.fileName.endsWith('/'),
          encrypted: isEncryptedZipEntry(entry.generalPurposeBitFlag)
        })
      }
      zip.readEntry()
    })
    zip.on('end', () => {
      zip.close()
      resolve(out)
    })
    zip.readEntry()
  })
}

/** 列出 zip 全部条目（目录项 size=0） */
export async function listZipEntries(filePath: string, limit = 2000): Promise<ZipEntry[]> {
  const zip = await openZip(filePath)
  return listEntriesOf(zip, limit)
}

/** 把 `inner.zip` / `inner.zip/sub.zip` 拆成安全段，并限制深度 */
function splitZipChain(chain: string): string[] {
  const segs = chain.split('/').filter(Boolean)
  if (segs.length === 0 || segs.length > MAX_ZIP_DEPTH) throw new Error('bad zip chain')
  for (const seg of segs) {
    if (!zipEntryPathSafe(seg)) throw new Error('unsafe zip entry')
    if (extOf(seg) !== 'zip') throw new Error('not a nested zip')
  }
  return segs
}

function readEntry(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  maxBytes = MAX_EXTRACT_BYTES
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(err ?? new Error('no stream'))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      stream.on('data', (c: Buffer) => {
        size += c.length
        if (size > maxBytes) {
          stream.destroy()
          reject(new Error('entry too large'))
          return
        }
        chunks.push(c)
      })
      stream.on('error', reject)
      stream.on('end', () => resolve(Buffer.concat(chunks)))
    })
  })
}

/** 在已打开的 zip 中定位条目；惰性遍历到命中即停 */
function findEntry(zip: yauzl.ZipFile, name: string): Promise<yauzl.Entry | null> {
  return new Promise((resolve, reject) => {
    zip.on('error', reject)
    zip.on('entry', (e: yauzl.Entry) => {
      if (e.fileName === name) {
        resolve(e)
        return
      }
      zip.readEntry()
    })
    zip.on('end', () => resolve(null))
    zip.readEntry()
  })
}

/** 打开外层 ZIP，并按 chain 逐层解到最后一层 zip（不读取最后一层的条目内容） */
async function openZipChain(filePath: string, chain: string): Promise<yauzl.ZipFile> {
  let zip = await openZip(filePath)
  try {
    for (const seg of splitZipChain(chain)) {
      const entry = await findEntry(zip, seg)
      if (!entry) throw new Error('nested zip not found')
      if (isEncryptedZipEntry(entry.generalPurposeBitFlag)) throw new Error('nested zip encrypted')
      if (entry.uncompressedSize > MAX_NESTED_ZIP_BYTES) throw new Error('nested zip too large')
      const buf = await readEntry(zip, entry, MAX_NESTED_ZIP_BYTES)
      zip.close()
      zip = await openZipBuffer(buf)
    }
    return zip
  } catch (err) {
    zip.close()
    throw err
  }
}

/** F-11：列出嵌套 ZIP（inner.zip 或 inner.zip/sub.zip）的条目 */
export async function listNestedZipEntries(
  filePath: string,
  chain: string,
  limit = 2000
): Promise<ZipEntry[]> {
  const zip = await openZipChain(filePath, chain)
  return listEntriesOf(zip, limit)
}

/**
 * 提取单个条目为 data URL（≤10MB 图片/文本；parentPath 用于从嵌套 ZIP 提取）。
 * 返回 null = 不支持的类型或超限（渲染层显示提示）。
 */
export async function extractZipEntryDataUrl(
  filePath: string,
  entryName: string,
  parentPath = ''
): Promise<{ mime: string; dataUrl: string } | null> {
  if (!zipEntryPathSafe(entryName)) return null
  const mime = mimeOf(entryName)
  if (!mime) return null
  if (parentPath) {
    const parentSegs = splitZipChain(parentPath)
    if (parentSegs.length >= MAX_ZIP_DEPTH) return null
  }
  const zip = parentPath ? await openZipChain(filePath, parentPath) : await openZip(filePath)
  try {
    const entry = await findEntry(zip, entryName)
    if (!entry || entry.uncompressedSize > MAX_EXTRACT_BYTES) return null
    if (isEncryptedZipEntry(entry.generalPurposeBitFlag)) return null
    const buf = await readEntry(zip, entry)
    return { mime, dataUrl: `data:${mime};base64,${buf.toString('base64')}` }
  } finally {
    zip.close()
  }
}
