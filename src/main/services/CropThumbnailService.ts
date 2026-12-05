/**
 * F-12 · 非破坏裁切封面（crop sidecar）
 *
 * 自定义缩略图有两种来源：
 * 1. 任意图片整图作封面（已有 `chooseCustomThumbnail`）；
 * 2. 从原图框选一个区域作封面（本文件）。
 *
 * 裁切不改原图：只把归一化框 (x/y/w/h, 0–1) 写进 `<crops>/<photoId>.json`，
 * 并用 sharp 从原图重新裁出 1024×1024 `custom.jpg`。sidecar 让“裁切参数”可审计、
 * 可重放；恢复默认时一起删除。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { activeSubdir } from '../modules/libraryRegistry'
import { getThumbnailService } from './ThumbnailService'
import type { Photo } from '../db/repos/PhotoRepository'
import { normalizeCropRect, type CropRect } from '@shared/cropRect'

export interface CropSidecar {
  rect: CropRect
  sourceWidth: number
  sourceHeight: number
  updatedAt: number
}

export function cropSidecarPath(photoId: string): string {
  return join(activeSubdir('crops'), `${photoId}.json`)
}

export function readCropSidecar(photoId: string): CropSidecar | null {
  const path = cropSidecarPath(photoId)
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as CropSidecar
    return raw && raw.rect ? raw : null
  } catch {
    return null
  }
}

/** 应用裁切并生成 custom.jpg；返回实际裁切的像素尺寸供测试/提示 */
export async function applyCropThumbnail(
  photo: Photo,
  input: unknown
): Promise<{ rect: CropRect; sourceWidth: number; sourceHeight: number }> {
  if (photo.kind !== 'image') throw new Error('只支持图片素材')
  if (!existsSync(photo.filePath)) throw new Error('源文件不存在')
  if (/\.(pdf|ai)$/i.test(photo.fileName)) throw new Error('PDF/AI 不支持裁切封面')

  const rect = normalizeCropRect(input)
  const meta = await sharp(photo.filePath).metadata()
  const sourceWidth = meta.width ?? 0
  const sourceHeight = meta.height ?? 0
  if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error('无法读取原图尺寸')

  const left = Math.floor(rect.x * sourceWidth)
  const top = Math.floor(rect.y * sourceHeight)
  const width = Math.max(1, Math.min(Math.floor(rect.w * sourceWidth), sourceWidth - left))
  const height = Math.max(1, Math.min(Math.floor(rect.h * sourceHeight), sourceHeight - top))

  const out = getThumbnailService().customPathFor(photo.id)
  const dir = join(out, '..')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tmp = `${out}.crop-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  try {
    await sharp(photo.filePath)
      .extract({ left, top, width, height })
      .resize(1024, 1024, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 88 })
      .toFile(tmp)
    renameSync(tmp, out)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }

  const sidecarDir = activeSubdir('crops')
  if (!existsSync(sidecarDir)) mkdirSync(sidecarDir, { recursive: true })
  const sidecar: CropSidecar = {
    rect,
    sourceWidth,
    sourceHeight,
    updatedAt: Date.now()
  }
  writeFileSync(cropSidecarPath(photo.id), JSON.stringify(sidecar, null, 2), 'utf8')
  return { rect, sourceWidth, sourceHeight }
}

export function clearCropThumbnail(photoId: string): void {
  rmSync(cropSidecarPath(photoId), { force: true })
  getThumbnailService().clearCustom(photoId)
}
