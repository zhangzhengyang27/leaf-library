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

const CROP_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertSafePhotoId(photoId: string): void {
  if (!CROP_ID_RE.test(photoId)) throw new Error('素材 id 不合法')
}

export function cropSidecarPath(photoId: string): string {
  assertSafePhotoId(photoId)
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
  // 预览缩略图会按 EXIF 摆正；裁切坐标也必须基于摆正后的画面，否则手机竖拍会裁错边。
  const orientation = meta.orientation ?? 1
  const swap = orientation >= 5 && orientation <= 8
  const sourceWidth = swap ? (meta.height ?? 0) : (meta.width ?? 0)
  const sourceHeight = swap ? (meta.width ?? 0) : (meta.height ?? 0)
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
      .rotate() // 与缩略图管线一致：先按 EXIF 摆正，再按摆正后的像素坐标 extract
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
  const sidecarPath = cropSidecarPath(photo.id)
  const sidecarTmp = `${sidecarPath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  try {
    writeFileSync(sidecarTmp, JSON.stringify(sidecar, null, 2), 'utf8')
    renameSync(sidecarTmp, sidecarPath)
  } catch (err) {
    rmSync(sidecarTmp, { force: true })
    throw err
  }
  return { rect, sourceWidth, sourceHeight }
}

export function clearCropSidecar(photoId: string): void {
  rmSync(cropSidecarPath(photoId), { force: true })
}

export async function clearCropThumbnail(photoId: string): Promise<void> {
  // 先清 custom 再删 sidecar：custom 清理失败时保留参数，避免出现「有封面但无记录」
  await getThumbnailService().clearCustom(photoId)
  clearCropSidecar(photoId)
}
