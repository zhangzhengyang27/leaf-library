/**
 * Leaf · ThumbnailService
 *
 * 缩略图管线（借鉴 Immich 的分级缩略图思路）：
 *   thumb   256px  —— 网格用
 *   preview 1024px —— 预览/phash/主色用（对预览做感知哈希可保证跨格式确定性）
 *
 * 落盘 <userData>/thumbs/<photoId>/{256,1024}.jpg，由 thumb:// 协议按需读取，
 * 未命中缓存时现场生成。sharp 解不了的格式先经一次预转换（见 toReadable）：
 * HEIC 走系统 sips，exr/tga/dpx/sgi/jp2/dds 走自带 ffmpeg，jxl 走 libjxl wasm，
 * hdr 走 hdrify 色调映射。
 */

import { existsSync, mkdirSync, renameSync, rmSync } from 'fs'
import { promises as fsPromises } from 'fs'
import { join } from 'path'
import sharp from 'sharp'
import { convertHeicToPng, isHeicPath } from '../utils/imageConvert'
import { isFfmpegRasterizable, toSharpReadableViaFfmpeg } from '../utils/ffmpegRaster'
import {
  isHdrPath,
  isJxlPath,
  toSharpReadableViaHdr,
  toSharpReadableViaJxl
} from '../utils/extraImageDecode'
import { activeSubdir } from '../modules/libraryRegistry'
import { withImageDecode } from '../utils/decodeSemaphore'

export const THUMB_SIZES = [256, 1024] as const
export type ThumbSize = (typeof THUMB_SIZES)[number]

const JPEG_QUALITY: Record<ThumbSize, number> = { 256: 72, 1024: 80 }

/**
 * Windows 上缩略图可能正被 thumb:// 的 Chromium 读句柄占用，直接 rm 会 EPERM。
 * 先短暂重试；仍不行就改名到同目录 `.deleting-*`（thumb:// 只认固定文件名，
 * 改名即等于清掉），残留文件交给下次磁盘治理。
 */
async function removeThumbFile(path: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    try {
      await fsPromises.rm(path, { force: true })
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EBUSY') return
      if (i < 3) await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  try {
    await fsPromises.rename(path, `${path}.deleting-${Date.now()}`)
  } catch {
    /* 仍被占用：保留文件，至少不把整个恢复操作变成失败 */
  }
}

/** 在飞请求合并：thumb:// 协议与后台管线可能并发生成同一缩略图（审查 P2-24） */
const inflight = new Map<string, Promise<string>>()

export class ThumbnailService {
  constructor(private readonly rootDir: string) {
    mkdirSync(this.rootDir, { recursive: true })
  }

  private dirFor(photoId: string): string {
    const dir = join(this.rootDir, photoId)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    return dir
  }

  /** A-05：健康报告要扫缓存根目录（只读，不建目录） */
  get rootPath(): string {
    return this.rootDir
  }

  /**
   * A-05：缩略图缓存占用与孤儿目录统计。
   * 孤儿 = 目录名已不在 photo_photos（含回收站）里，通常是崩溃/历史删除留下的。
   * 只读扫描，不删除；清理动作留给后续显式入口。
   */
  async cacheStats(validIds: Set<string>): Promise<{
    bytes: number
    files: number
    orphanBytes: number
    orphanDirs: number
  }> {
    let bytes = 0
    let files = 0
    let orphanBytes = 0
    let orphanDirs = 0
    let dirs: import('fs').Dirent[] = []
    try {
      dirs = await fsPromises.readdir(this.rootDir, { withFileTypes: true })
    } catch {
      return { bytes: 0, files: 0, orphanBytes: 0, orphanDirs: 0 }
    }
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const dirPath = join(this.rootDir, d.name)
      let dirBytes = 0
      try {
        const names = await fsPromises.readdir(dirPath)
        for (const name of names) {
          try {
            const st = await fsPromises.stat(join(dirPath, name))
            if (st.isFile()) {
              dirBytes += st.size
              files += 1
            }
          } catch {
            /* 扫描期间被清理：忽略 */
          }
        }
      } catch {
        continue
      }
      bytes += dirBytes
      if (!validIds.has(d.name)) {
        orphanBytes += dirBytes
        orphanDirs += 1
      }
    }
    return { bytes, files, orphanBytes, orphanDirs }
  }

  pathFor(photoId: string, size: ThumbSize): string {
    return join(this.rootDir, photoId, `${size}.jpg`)
  }

  /** F-12：用户指定的自定义缩略图（不随原图重生成覆盖；恢复默认时删掉） */
  customPathFor(photoId: string): string {
    return join(this.rootDir, photoId, 'custom.jpg')
  }

  hasCustom(photoId: string): boolean {
    return existsSync(this.customPathFor(photoId))
  }

  /** F-12：从任意图片生成 1024px 自定义缩略图；原子替换，避免读到半张图 */
  async setCustom(photoId: string, sourcePath: string): Promise<string> {
    const out = this.customPathFor(photoId)
    const dir = join(out, '..')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const tmp = `${out}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
    try {
      await withImageDecode(async () => {
        await sharp(sourcePath)
          .rotate()
          .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 88, mozjpeg: true })
          .toFile(tmp)
      })
      renameSync(tmp, out)
      return out
    } finally {
      rmSync(tmp, { force: true })
    }
  }

  /** F-12：恢复默认缩略图——删自定义与两档缓存，下次 thumb:// 按原图重生成（异步重试，不阻塞主线程） */
  async clearCustom(photoId: string): Promise<void> {
    await Promise.all([
      removeThumbFile(this.customPathFor(photoId)),
      ...THUMB_SIZES.map((size) => removeThumbFile(this.pathFor(photoId, size)))
    ])
  }

  /**
   * H-06：缓存治理。先删孤儿目录，再按 maxBytes 做 LRU（按文件 mtime 从旧到新）。
   * 缩略图可重建，所以这里删文件是安全动作；不碰原图。
   * maxBytes 省略时只清孤儿。返回删除量，供 UI 反馈。
   */
  async prune(
    validIds: Set<string>,
    maxBytes?: number
  ): Promise<{
    removedOrphanDirs: number
    removedFiles: number
    freedBytes: number
    totalBytes: number
  }> {
    let removedOrphanDirs = 0
    let removedFiles = 0
    let freedBytes = 0
    let totalBytes = 0
    const valid: Array<{ path: string; size: number; mtimeMs: number }> = []

    let dirs: import('fs').Dirent[] = []
    try {
      dirs = await fsPromises.readdir(this.rootDir, { withFileTypes: true })
    } catch {
      return { removedOrphanDirs, removedFiles, freedBytes, totalBytes }
    }

    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const dirPath = join(this.rootDir, d.name)
      if (!validIds.has(d.name)) {
        let bytes = 0
        try {
          const names = await fsPromises.readdir(dirPath)
          for (const name of names) {
            try {
              const st = await fsPromises.stat(join(dirPath, name))
              if (st.isFile()) bytes += st.size
            } catch {
              /* ignore */
            }
          }
        } catch {
          /* ignore */
        }
        try {
          rmSync(dirPath, { recursive: true, force: true })
          removedOrphanDirs += 1
          freedBytes += bytes
        } catch {
          /* 正在被读取/占用：下次再清 */
        }
        continue
      }
      try {
        const names = await fsPromises.readdir(dirPath)
        for (const name of names) {
          try {
            const st = await fsPromises.stat(join(dirPath, name))
            if (!st.isFile()) continue
            // F-12：自定义缩略图是用户资产，不参与 LRU（恢复默认前一直保留）
            if (name === 'custom.jpg') {
              totalBytes += st.size
              continue
            }
            valid.push({ path: join(dirPath, name), size: st.size, mtimeMs: st.mtimeMs })
            totalBytes += st.size
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* ignore */
      }
    }

    if (maxBytes && maxBytes > 0 && totalBytes > maxBytes) {
      valid.sort((a, b) => a.mtimeMs - b.mtimeMs)
      const target = Math.floor(maxBytes * 0.8)
      for (const f of valid) {
        if (totalBytes <= target) break
        try {
          rmSync(f.path, { force: true })
          removedFiles += 1
          freedBytes += f.size
          totalBytes -= f.size
        } catch {
          /* ignore */
        }
      }
    }

    return { removedOrphanDirs, removedFiles, freedBytes, totalBytes }
  }

  has(photoId: string, size: ThumbSize): boolean {
    return existsSync(this.customPathFor(photoId)) || existsSync(this.pathFor(photoId, size))
  }

  getCachedPath(photoId: string, size: ThumbSize): string | null {
    // F-12：自定义缩略图优先，两档尺寸共用同一张 1024px 图（渲染层按需缩放）
    const custom = this.customPathFor(photoId)
    if (existsSync(custom)) return custom
    const p = this.pathFor(photoId, size)
    return existsSync(p) ? p : null
  }

  /** 生成指定尺寸缩略图（HEIC 自动转 PNG 后处理，临时文件即用即删）。返回生成文件路径。 */
  async generate(photoId: string, filePath: string, size: ThumbSize): Promise<string> {
    const custom = this.customPathFor(photoId)
    if (existsSync(custom)) return custom
    const outPath = this.pathFor(photoId, size)
    if (existsSync(outPath)) return outPath
    // 并发去重：两个管线同时为同一 photoId+size 生成时复用同一 Promise，
    // 避免两个 toFile 交叉写同一目标
    const pending = inflight.get(outPath)
    if (pending) return pending
    const task = this.generateInner(photoId, filePath, size, outPath).finally(() =>
      inflight.delete(outPath)
    )
    inflight.set(outPath, task)
    return task
  }

  private async generateInner(
    photoId: string,
    filePath: string,
    size: ThumbSize,
    outPath: string
  ): Promise<string> {
    this.dirFor(photoId)
    const { path: readable, cleanup } = await this.toReadable(filePath)
    try {
      await this.rasterize(readable, outPath, size)
    } finally {
      cleanup() // 临时 PNG 即用即删，不留在系统 tmpdir
    }
    return outPath
  }

  /**
   * 把 sharp 解不了的源格式转成 sharp 可读的临时文件。
   * - HEIC：预编译 libvips 的 heif 只登记了 .avif，缺 libde265 → 走系统 sips
   * - exr/tga/dpx/sgi/jp2：libvips 无 MagickCore/OpenEXR/OpenJPEG → 走自带 ffmpeg
   * - 其余：原样返回，cleanup 为空操作
   */
  private needsPreconvert(filePath: string): boolean {
    return (
      isHeicPath(filePath) ||
      isFfmpegRasterizable(filePath) ||
      isJxlPath(filePath) ||
      isHdrPath(filePath)
    )
  }

  private async toReadable(filePath: string): Promise<{ path: string; cleanup: () => void }> {
    if (isHeicPath(filePath)) {
      const tmp = await convertHeicToPng(filePath)
      return { path: tmp, cleanup: () => rmSync(tmp, { force: true }) }
    }
    if (isFfmpegRasterizable(filePath)) {
      return toSharpReadableViaFfmpeg(filePath)
    }
    if (isJxlPath(filePath)) {
      return toSharpReadableViaJxl(filePath)
    }
    if (isHdrPath(filePath)) {
      return toSharpReadableViaHdr(filePath)
    }
    return { path: filePath, cleanup: () => {} }
  }

  /**
   * 确保两级缩略图都存在（处理管线调用）。
   * 需要预转换的格式只做一次转换，两级共用（审查修复：避免重复转换 + 临时文件泄漏）。
   */
  async ensure(photoId: string, filePath: string): Promise<{ thumb: string; preview: string }> {
    if (!this.needsPreconvert(filePath)) {
      const thumb = await this.generate(photoId, filePath, 256)
      const preview = await this.generate(photoId, filePath, 1024)
      return { thumb, preview }
    }

    const thumbPath = this.pathFor(photoId, 256)
    const previewPath = this.pathFor(photoId, 1024)
    const needThumb = !existsSync(thumbPath)
    const needPreview = !existsSync(previewPath)
    if (needThumb || needPreview) {
      this.dirFor(photoId)
      const { path: readable, cleanup } = await this.toReadable(filePath)
      try {
        if (needThumb) await this.rasterize(readable, thumbPath, 256)
        if (needPreview) await this.rasterize(readable, previewPath, 1024)
      } finally {
        cleanup()
      }
    }
    return { thumb: thumbPath, preview: previewPath }
  }

  /** 供外部（视频抽帧等）复用的栅格化入口 */
  async rasterize(source: string, outPath: string, size: ThumbSize): Promise<void> {
    const outDir = join(outPath, '..')
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
    // 原子替换（审查 P2-24）：直写目标时 thumb:// 并发读/并发写会留下永久损坏的缓存
    const tmpPath = `${outPath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
    try {
      await withImageDecode(async () => {
        await sharp(source)
          .rotate() // 按 EXIF 方向摆正
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: JPEG_QUALITY[size], mozjpeg: true })
          .toFile(tmpPath)
      })
      renameSync(tmpPath, outPath)
    } catch (err) {
      rmSync(tmpPath, { force: true })
      console.error(`[ThumbnailService] rasterize failed: ${source} @${size}`, err)
      throw err
    }
  }

  /** 清理某张图的缩略图目录（硬删除时调用） */
  remove(photoId: string): void {
    rmSync(join(this.rootDir, photoId), { recursive: true, force: true })
  }
}

let singleton: ThumbnailService | null = null

export function getThumbnailService(): ThumbnailService {
  if (!singleton) {
    singleton = new ThumbnailService(activeSubdir('thumbs'))
  }
  return singleton
}
