/**
 * M-01 / M-02：Eagle `.eaglepack` 导出 / `.library` 导入。
 *
 * Eagle 的库结构：`<library>/metadata.json` 存文件夹树与标签词典，
 * `<library>/images/<id>.info/metadata.json` 存单条素材的 name/ext/tags/folders/
 * star/url/annotation，旁边是原图与 thumbnail.png。`.eaglepack` 是同一结构的
 * zip 打包（不保证有压缩），因此读写共用一套目录解析。
 *
 * 本模块刻意不 import electron / 全局数据库：解析与打包是纯函数，导入写库
 * 通过 deps 注入，方便用临时目录 + :memory: 库测 1000 条往返。
 */
import { createReadStream, createWriteStream, promises as fsp } from 'fs'
import { dirname, extname, join, resolve, sep } from 'path'
import { isInsideOrEqual } from '../utils/pathContainment'
import { tmpdir } from 'os'
import yauzl from 'yauzl'
import type { Photo } from '../db/repos/PhotoRepository'
import type { PhotoFolder } from '../db/repos/PhotoFolderRepository'
import type { PhotoAnnotation } from '@shared/annotations'

export interface EagleFolder {
  id: string
  name: string
  parentId: string | null
  description?: string
  color?: string
}

export interface EagleAnnotation {
  body: string
  rect?: { x: number; y: number; w: number; h: number }
  atMs?: number
}

export interface EagleItem {
  id: string
  name: string
  ext: string
  assetPath: string
  tags: string[]
  folderIds: string[]
  rating: number
  sourceUrl?: string
  description?: string
  annotation?: string
  width?: number
  height?: number
  btime?: number
  mtime?: number
  /** Leaf 扩展：保住区域框/时间点标注，Eagle 本身只存纯文本 annotation */
  annotations?: EagleAnnotation[]
}

export interface EagleLibrary {
  root: string
  folders: EagleFolder[]
  tags: string[]
  items: EagleItem[]
  /** 结构损坏/缺原图的条目：不阻断整库导入，进报告 */
  invalid: Array<{ path: string; reason: string }>
  /** 临时解包目录，调用方用完负责清理 */
  cleanup?: () => Promise<void>
}

export interface EagleImportStats {
  total: number
  imported: number
  updated: number
  skipped: number
  missing: number
  invalid: number
  foldersCreated: number
  tagsApplied: number
  annotations: number
}

export interface EagleImportDeps {
  findFolder(parentId: string | null, name: string): string | null
  createFolder(parentId: string | null, name: string): string
  addPhoto(
    filePath: string,
    meta: {
      width?: number
      height?: number
      createdAt?: number
      modifiedAt?: number
      source?: string
      sourceUrl?: string
      description?: string
    }
  ): { photo: Photo; isNew: boolean }
  setTags(photoId: string, tags: string[]): void
  setRating(photoId: string, rating: number): void
  assignFolder(folderId: string, photoId: string): void
  addAnnotation(photoId: string, annotation: EagleAnnotation): void
}

const IGNORED_INFO_FILES = new Set(['metadata.json', 'thumbnail.png', 'thumbnail.jpg'])

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v : undefined
}
function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}
function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []
}
function parseJson(raw: string, path: string, invalid: EagleLibrary['invalid']): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    invalid.push({ path, reason: 'JSON 解析失败' })
    return null
  }
}

/** Eagle 文件夹既可能是嵌套 children，也可能是扁平 parent 指针，两种都收 */
export function flattenEagleFolders(raw: unknown): EagleFolder[] {
  const out: EagleFolder[] = []
  const seen = new Set<string>()
  const add = (node: Record<string, unknown>, parentId: string | null): void => {
    const id = asString(node.id)
    const name = asString(node.name)
    if (!id || !name || seen.has(id)) return
    seen.add(id)
    const folder: EagleFolder = { id, name, parentId }
    const description = asString(node.description)
    const color = asString(node.color)
    if (description) folder.description = description
    if (color) folder.color = color
    out.push(folder)
    for (const child of Array.isArray(node.children) ? node.children : []) {
      if (child && typeof child === 'object') add(child as Record<string, unknown>, id)
    }
  }
  if (!Array.isArray(raw)) return out
  for (const node of raw) {
    if (!node || typeof node !== 'object') continue
    const n = node as Record<string, unknown>
    // 扁平 parent 指针：父节点可能排在后头，先按声明父级收，父级不存在当根
    const parent = asString(n.parent) ?? asString(n.parentId) ?? null
    add(n, parent)
  }
  return out
}

/** 目标必须落在 base 目录内（防止 metadata 里的 name/ext 带 ../ 逃出 .info 目录） */
function isInsideDir(base: string, target: string): boolean {
  return isInsideOrEqual(target, base)
}

function findAssetFile(infoDir: string, name: string, ext: string): Promise<string | null> {
  return (async () => {
    const candidates = [
      join(infoDir, ext ? `${name}.${ext}` : name),
      join(infoDir, `${name}${ext ? `.${ext}` : ''}`)
    ].filter((c) => isInsideDir(infoDir, c))
    for (const c of candidates) {
      try {
        const st = await fsp.stat(c)
        if (st.isFile()) return c
      } catch {
        /* 继续找 */
      }
    }
    let entries: string[]
    try {
      entries = await fsp.readdir(infoDir)
    } catch {
      return null
    }
    const media = entries.filter((f) => !IGNORED_INFO_FILES.has(f.toLowerCase()))
    const want = ext.toLowerCase()
    const sameExt = media.find((f) => extname(f).slice(1).toLowerCase() === want)
    if (sameExt) return join(infoDir, sameExt)
    const first = media.find((f) => !f.startsWith('.'))
    return first ? join(infoDir, first) : null
  })()
}

async function locateLibraryRoot(root: string): Promise<string | null> {
  const direct = join(root, 'metadata.json')
  try {
    if ((await fsp.stat(direct)).isFile()) return root
  } catch {
    /* 继续 */
  }
  // 用户可能选中包含 `.library` 的父目录
  try {
    const entries = await fsp.readdir(root, { withFileTypes: true })
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const candidate = join(root, e.name)
      try {
        if ((await fsp.stat(join(candidate, 'metadata.json'))).isFile()) return candidate
      } catch {
        /* 继续 */
      }
    }
  } catch {
    return null
  }
  return null
}

/** 读一个 Eagle 库目录（已解包）。损坏条目进 invalid，不整体失败。 */
export async function readEagleLibraryDir(root: string): Promise<EagleLibrary> {
  const invalid: EagleLibrary['invalid'] = []
  const libRoot = await locateLibraryRoot(root)
  if (!libRoot) throw new Error('不是 Eagle 库：找不到 metadata.json')
  const metaPath = join(libRoot, 'metadata.json')
  const metaRaw = await fsp.readFile(metaPath, 'utf8')
  const meta = parseJson(metaRaw, metaPath, invalid) as Record<string, unknown> | null
  const folders = flattenEagleFolders(meta?.folders)
  const tags = asStringArray(meta?.tags)
  const imagesDir = join(libRoot, 'images')
  let dirs: string[] = []
  try {
    dirs = (await fsp.readdir(imagesDir, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && d.name.endsWith('.info'))
      .map((d) => join(imagesDir, d.name))
  } catch {
    invalid.push({ path: imagesDir, reason: '缺少 images 目录' })
  }

  const items: EagleItem[] = []
  for (const infoDir of dirs) {
    const itemMetaPath = join(infoDir, 'metadata.json')
    let raw: string
    try {
      raw = await fsp.readFile(itemMetaPath, 'utf8')
    } catch {
      invalid.push({ path: infoDir, reason: '缺少 metadata.json' })
      continue
    }
    const data = parseJson(raw, itemMetaPath, invalid) as Record<string, unknown> | null
    if (!data) continue
    if (data.isDeleted === true) continue
    const id =
      asString(data.id) ??
      infoDir
        .split(sep)
        .pop()!
        .replace(/\.info$/, '')
    const name = asString(data.name) ?? id
    const ext = (asString(data.ext) ?? '').replace(/^\./, '')
    const assetPath = await findAssetFile(infoDir, name, ext)
    if (!assetPath) {
      invalid.push({ path: infoDir, reason: '找不到原图文件' })
      continue
    }
    const item: EagleItem = {
      id,
      name,
      ext: ext || extname(assetPath).slice(1),
      assetPath,
      tags: asStringArray(data.tags),
      folderIds: asStringArray(data.folders).length
        ? asStringArray(data.folders)
        : asString(data.folder)
          ? [asString(data.folder)!]
          : [],
      rating: Math.max(
        0,
        Math.min(5, Math.round(asNumber(data.star) ?? asNumber(data.rating) ?? 0))
      )
    }
    const url = asString(data.url)
    const description = asString(data.description)
    const annotation = asString(data.annotation)
    const width = asNumber(data.width)
    const height = asNumber(data.height)
    const btime = asNumber(data.btime) ?? asNumber(data.creationTime)
    const mtime = asNumber(data.mtime) ?? asNumber(data.modificationTime)
    if (url) item.sourceUrl = url
    if (description) item.description = description
    if (annotation) item.annotation = annotation
    if (width) item.width = width
    if (height) item.height = height
    if (btime) item.btime = btime
    if (mtime) item.mtime = mtime
    const anns = Array.isArray(data.leafAnnotations) ? data.leafAnnotations : []
    const cleanAnns: EagleAnnotation[] = []
    for (const a of anns) {
      if (!a || typeof a !== 'object') continue
      const body = asString((a as Record<string, unknown>).body)
      if (!body) continue
      const rectRaw = (a as Record<string, unknown>).rect as Record<string, unknown> | undefined
      const ann: EagleAnnotation = { body }
      if (
        rectRaw &&
        typeof rectRaw.x === 'number' &&
        typeof rectRaw.y === 'number' &&
        typeof rectRaw.w === 'number' &&
        typeof rectRaw.h === 'number'
      ) {
        ann.rect = { x: rectRaw.x, y: rectRaw.y, w: rectRaw.w, h: rectRaw.h }
      }
      const atMs = asNumber((a as Record<string, unknown>).atMs)
      if (atMs !== undefined) ann.atMs = atMs
      cleanAnns.push(ann)
    }
    if (cleanAnns.length) item.annotations = cleanAnns
    items.push(item)
  }
  return { root: libRoot, folders, tags, items, invalid }
}

/** 解包 .eaglepack 到临时目录；条目名做穿越防护。 */
export async function extractEaglePack(zipPath: string): Promise<{
  dir: string
  cleanup: () => Promise<void>
}> {
  const dir = await fsp.mkdtemp(join(tmpdir(), 'leaf-eagle-'))
  try {
    await new Promise<void>((resolvePromise, reject) => {
      yauzl.open(zipPath, { lazyEntries: true }, (err, zip) => {
        if (err || !zip) return reject(err ?? new Error('无法打开 eaglepack'))
        zip.readEntry()
        zip.on('entry', (entry: yauzl.Entry) => {
          const rel = entry.fileName.replace(/\\/g, '/')
          const dest = resolve(dir, rel)
          if (dest !== dir && !dest.startsWith(dir + sep)) {
            zip.close()
            return reject(new Error(`eaglepack 含非法路径：${entry.fileName}`))
          }
          if (/\/$/.test(rel)) {
            void fsp
              .mkdir(dest, { recursive: true })
              .then(() => zip.readEntry())
              .catch(reject)
            return
          }
          void fsp
            .mkdir(dirname(dest), { recursive: true })
            .then(
              () =>
                new Promise<void>((res, rej) => {
                  zip.openReadStream(entry, (e, stream) => {
                    if (e || !stream) return rej(e ?? new Error('读取 zip 条目失败'))
                    const out = createWriteStream(dest)
                    stream.pipe(out)
                    out.on('close', () => res())
                    out.on('error', rej)
                    stream.on('error', rej)
                  })
                })
            )
            .then(() => zip.readEntry())
            .catch(reject)
        })
        zip.on('end', () => resolvePromise())
        zip.on('error', reject)
      })
    })
  } catch (err) {
    // 解包中途失败（非法路径/坏条目/IO 错误）：清掉已写出的半成品临时目录
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
    throw err
  }
  return {
    dir,
    cleanup: async () => {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export async function readEaglePack(zipPath: string): Promise<EagleLibrary> {
  const { dir, cleanup } = await extractEaglePack(zipPath)
  try {
    const lib = await readEagleLibraryDir(dir)
    return { ...lib, cleanup }
  } catch (err) {
    await cleanup()
    throw err
  }
}

/** 按目录路径定位 Eagle 库或 eaglepack。扩展名决定走 zip 还是目录。 */
export async function readEagleLibrary(path: string): Promise<EagleLibrary> {
  if (path.toLowerCase().endsWith('.eaglepack')) return readEaglePack(path)
  return readEagleLibraryDir(path)
}

/** 把 Eagle 文件夹树在 Leaf 里建出来，返回 Eagle folderId → Leaf folderId */
async function ensureFolders(
  lib: EagleLibrary,
  deps: EagleImportDeps,
  mountParentId: string | null
): Promise<{
  map: Map<string, string>
  created: number
}> {
  const map = new Map<string, string>()
  let created = 0
  const byId = new Map(lib.folders.map((f) => [f.id, f]))
  const visit = (id: string, seen: Set<string>): string | null => {
    const existing = map.get(id)
    if (existing) return existing
    if (seen.has(id)) return null
    seen.add(id)
    const folder = byId.get(id)
    if (!folder) return null
    const parentLeaf = folder.parentId ? visit(folder.parentId, seen) : mountParentId
    const found = deps.findFolder(parentLeaf, folder.name)
    const leafId = found ?? deps.createFolder(parentLeaf, folder.name)
    if (!found) created += 1
    map.set(id, leafId)
    return leafId
  }
  for (const folder of lib.folders) visit(folder.id, new Set())
  return { map, created }
}

/** 导入（M-02）。冲突策略 update 只回填元数据，不移动已有素材的文件夹。 */
export async function importEagleLibrary(
  lib: EagleLibrary,
  deps: EagleImportDeps,
  opts: { conflict?: 'skip' | 'update'; limit?: number; parentId?: string | null } = {}
): Promise<EagleImportStats> {
  const conflict = opts.conflict ?? 'skip'
  const stats: EagleImportStats = {
    total: lib.items.length,
    imported: 0,
    updated: 0,
    skipped: 0,
    missing: 0,
    invalid: lib.invalid.length,
    foldersCreated: 0,
    tagsApplied: 0,
    annotations: 0
  }
  const { map, created } = await ensureFolders(lib, deps, opts.parentId ?? null)
  stats.foldersCreated = created

  const items = opts.limit ? lib.items.slice(0, opts.limit) : lib.items
  for (const item of items) {
    let exists = true
    try {
      await fsp.access(item.assetPath)
    } catch {
      exists = false
    }
    if (!exists) {
      stats.missing += 1
      continue
    }
    const description =
      [item.description, item.annotation].filter(Boolean).join('\n\n') || undefined
    let added: { photo: Photo; isNew: boolean }
    try {
      added = deps.addPhoto(item.assetPath, {
        width: item.width,
        height: item.height,
        createdAt: item.btime,
        modifiedAt: item.mtime,
        source: 'eagle',
        sourceUrl: item.sourceUrl,
        description
      })
    } catch (err) {
      // 单条复制/入库失败不阻断整库（坏包/权限/磁盘问题记入 invalid）
      lib.invalid.push({
        path: item.assetPath,
        reason: err instanceof Error ? err.message : String(err)
      })
      stats.invalid += 1
      continue
    }
    const { photo, isNew } = added
    if (!isNew && conflict === 'skip') {
      stats.skipped += 1
      continue
    }
    if (isNew) stats.imported += 1
    else stats.updated += 1
    if (item.tags.length) {
      deps.setTags(photo.id, item.tags)
      stats.tagsApplied += item.tags.length
    }
    if (item.rating > 0) deps.setRating(photo.id, item.rating)
    if (isNew && item.folderIds.length) {
      const leafFolder = map.get(item.folderIds[0]!)
      if (leafFolder) deps.assignFolder(leafFolder, photo.id)
    }
    if (isNew && item.annotations?.length) {
      for (const ann of item.annotations) {
        deps.addAnnotation(photo.id, ann)
        stats.annotations += 1
      }
    }
  }
  return stats
}

// ── M-01：eaglepack 写盘（store-only zip，避免再引一个压缩依赖） ─────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
})()

function crcUpdate(crc: number, buf: Buffer): number {
  let c = crc
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
  return c >>> 0
}

function dosDateTime(d = new Date()): { time: number; date: number } {
  const time =
    ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | (d.getSeconds() >> 1)
  const date =
    (((d.getFullYear() - 1980) & 0x7f) << 9) |
    (((d.getMonth() + 1) & 0xf) << 5) |
    (d.getDate() & 0x1f)
  return { time, date }
}

interface CentralEntry {
  name: Buffer
  crc: number
  size: number
  offset: number
  time: number
  date: number
}

class StoreZipWriter {
  private fd!: Awaited<ReturnType<typeof fsp.open>>
  private offset = 0
  private readonly central: CentralEntry[] = []
  private readonly dos = dosDateTime()

  async open(filePath: string): Promise<void> {
    this.fd = await fsp.open(filePath, 'w')
  }

  private async write(buf: Buffer): Promise<void> {
    await this.fd.write(buf, 0, buf.length, this.offset)
    this.offset += buf.length
  }

  async addBuffer(name: string, data: Buffer): Promise<void> {
    const nameBuf = Buffer.from(name, 'utf8')
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x0800, 6)
    header.writeUInt16LE(0, 8)
    header.writeUInt16LE(this.dos.time, 10)
    header.writeUInt16LE(this.dos.date, 12)
    const crc = crcUpdate(0xffffffff, data) ^ 0xffffffff
    header.writeUInt32LE(crc >>> 0, 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(nameBuf.length, 26)
    header.writeUInt16LE(0, 28)
    const offset = this.offset
    await this.write(header)
    await this.write(nameBuf)
    await this.write(data)
    this.central.push({
      name: nameBuf,
      crc: crc >>> 0,
      size: data.length,
      offset,
      time: this.dos.time,
      date: this.dos.date
    })
  }

  async addFile(name: string, filePath: string): Promise<void> {
    const nameBuf = Buffer.from(name, 'utf8')
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x0800, 6)
    header.writeUInt16LE(0, 8)
    header.writeUInt16LE(this.dos.time, 10)
    header.writeUInt16LE(this.dos.date, 12)
    const offset = this.offset
    await this.write(header)
    await this.write(nameBuf)
    const dataStart = this.offset
    let crc = 0xffffffff
    let size = 0
    const stream = createReadStream(filePath)
    for await (const chunk of stream) {
      const buf = chunk as Buffer
      crc = crcUpdate(crc, buf)
      await this.fd.write(buf, 0, buf.length, this.offset)
      this.offset += buf.length
      size += buf.length
    }
    const finalCrc = (crc ^ 0xffffffff) >>> 0
    const patch = Buffer.alloc(12)
    patch.writeUInt32LE(finalCrc, 0)
    patch.writeUInt32LE(size, 4)
    patch.writeUInt32LE(size, 8)
    await this.fd.write(patch, 0, 12, offset + 14)
    this.central.push({
      name: nameBuf,
      crc: finalCrc,
      size,
      offset,
      time: this.dos.time,
      date: this.dos.date
    })
    // 空文件没有 dataStart 写入，不影响后续偏移
    void dataStart
  }

  async finish(): Promise<void> {
    const cdStart = this.offset
    for (const e of this.central) {
      const h = Buffer.alloc(46)
      h.writeUInt32LE(0x02014b50, 0)
      h.writeUInt16LE(20, 4)
      h.writeUInt16LE(20, 6)
      h.writeUInt16LE(0x0800, 8)
      h.writeUInt16LE(0, 10)
      h.writeUInt16LE(e.time, 12)
      h.writeUInt16LE(e.date, 14)
      h.writeUInt32LE(e.crc, 16)
      h.writeUInt32LE(e.size, 20)
      h.writeUInt32LE(e.size, 24)
      h.writeUInt16LE(e.name.length, 28)
      h.writeUInt16LE(0, 30)
      h.writeUInt16LE(0, 32)
      h.writeUInt16LE(0, 34)
      h.writeUInt16LE(0, 36)
      h.writeUInt32LE(0, 38)
      h.writeUInt32LE(e.offset, 42)
      await this.write(h)
      await this.write(e.name)
    }
    const cdSize = this.offset - cdStart
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(0, 4)
    eocd.writeUInt16LE(0, 6)
    eocd.writeUInt16LE(this.central.length, 8)
    eocd.writeUInt16LE(this.central.length, 10)
    eocd.writeUInt32LE(cdSize, 12)
    eocd.writeUInt32LE(cdStart, 16)
    eocd.writeUInt16LE(0, 20)
    await this.write(eocd)
    await this.fd.close()
  }
}

export interface EagleExportOptions {
  outPath: string
  includeOriginals?: boolean
  /** 只导出这些素材；不传 = 全库 */
  photos?: Photo[]
  folders?: PhotoFolder[]
}

export interface EagleExportStats {
  photos: number
  filesWritten: number
  bytes: number
  skippedMissing: number
}

function leafFoldersToEagle(folders: PhotoFolder[]): Array<Record<string, unknown>> {
  const byParent = new Map<string | null, PhotoFolder[]>()
  for (const f of folders) {
    const list = byParent.get(f.parentId) ?? []
    list.push(f)
    byParent.set(f.parentId, list)
  }
  const build = (parentId: string | null): Array<Record<string, unknown>> =>
    (byParent.get(parentId) ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      description: f.description ?? '',
      children: build(f.id)
    }))
  return build(null)
}

function safeBaseName(name: string): string {
  // eslint-disable-next-line no-control-regex -- 文件名清洗要剔除控制字符本身
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'asset'
}

/** 导出（M-01）。缺原图的条目跳过并计数，不生成断链包。 */
export async function exportEaglePack(
  photos: Photo[],
  folders: PhotoFolder[],
  opts: EagleExportOptions
): Promise<EagleExportStats> {
  const includeOriginals = opts.includeOriginals !== false
  const zip = new StoreZipWriter()
  await zip.open(opts.outPath)
  let bytes = 0
  const rootMeta = {
    folders: leafFoldersToEagle(folders),
    smartFolders: [],
    tagsGroups: [],
    tags: [...new Set(photos.flatMap((p) => p.tags ?? []))].sort(),
    modificationTime: Date.now(),
    applicationVersion: 'leaf-export',
    leafExportVersion: 1
  }
  const rootBuf = Buffer.from(JSON.stringify(rootMeta, null, 2), 'utf8')
  await zip.addBuffer('metadata.json', rootBuf)
  bytes += rootBuf.length
  let written = 0
  let skippedMissing = 0
  for (const photo of photos) {
    let size = 0
    try {
      size = (await fsp.stat(photo.filePath)).size
    } catch {
      skippedMissing += 1
      continue
    }
    const meta = {
      id: photo.id,
      name: photo.fileName.replace(/\.[^.]+$/, ''),
      ext: extname(photo.fileName).slice(1),
      size,
      width: photo.width,
      height: photo.height,
      btime: photo.fsCreatedAt ?? photo.takenAt,
      mtime: photo.fsModifiedAt ?? photo.modifiedAt,
      tags: photo.tags ?? [],
      folders: photo.folderId ? [photo.folderId] : [],
      star: photo.rating ?? 0,
      url: photo.sourceUrl ?? '',
      description: photo.description ?? '',
      annotation: '',
      isDeleted: false,
      leafAnnotations: (photo as Photo & { annotations?: PhotoAnnotation[] }).annotations ?? []
    }
    const metaBuf = Buffer.from(JSON.stringify(meta, null, 2), 'utf8')
    await zip.addBuffer(`images/${photo.id}.info/metadata.json`, metaBuf)
    bytes += metaBuf.length
    if (includeOriginals) {
      const ext = extname(photo.fileName).slice(1)
      const assetName = `${safeBaseName(meta.name)}${ext ? `.${ext}` : ''}`
      await zip.addFile(`images/${photo.id}.info/${assetName}`, photo.filePath)
      bytes += size
    }
    written += 1
  }
  await zip.finish()
  return { photos: written, filesWritten: written, bytes, skippedMissing }
}

/** 测试/诊断：检查 eaglepack 是否可被本模块重新读出（不解包到库） */
export async function inspectEaglePack(path: string): Promise<{
  folders: number
  items: number
  invalid: number
}> {
  const lib = await readEaglePack(path)
  try {
    return { folders: lib.folders.length, items: lib.items.length, invalid: lib.invalid.length }
  } finally {
    await lib.cleanup?.()
  }
}

/** 目录大小（导出报告用；不跟随符号链接） */
export async function directoryBytes(root: string): Promise<number> {
  let total = 0
  const walk = async (dir: string): Promise<void> => {
    let entries: import('fs').Dirent[]
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) await walk(p)
      else if (e.isFile()) {
        try {
          total += (await fsp.stat(p)).size
        } catch {
          /* 忽略 */
        }
      }
    }
  }
  await walk(root)
  return total
}
