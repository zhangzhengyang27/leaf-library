/**
 * 视觉打标（M3 看图工作流）的图片输入与探针：
 * - 只用库内缩略图（≤768px、≤200KB 的 jpeg 重编码），原图绝不出库；
 * - 1×1 PNG 探针用于设置页「测试连接」。
 */
import sharp from 'sharp'
import { photoRepository } from '../db/repos/PhotoRepository'
import { getThumbnailService } from './ThumbnailService'
import { withImageDecode } from '../utils/decodeSemaphore'
import { postChat, type ChatResult } from './deepseekClient'
import {
  isLocalHttpEndpoint,
  isVisionConfigured,
  readVisionConfig,
  resolveVisionEndpoint
} from './deepseekConfig'

/** 视觉输入的缩略图重编码上限：768px 对识别「画面里有什么」足够，别为省 tokens 更小 */
export const VISION_MAX_EDGE = 768
/** 视觉输入的体积封顶：base64 会膨胀 4/3，200KB 原始字节 ≈ 270KB 请求体，可接受 */
export const VISION_MAX_BYTES = 200 * 1024
/** 视觉输入取库内 1024px 预览图做重编码源（256px 网格图太小，丢字） */
const VISION_SOURCE_SIZE = 1024

/**
 * 把一张库内缩略图压成视觉输入：≤768px、≤200KB 的 jpeg。
 *
 * 只收缩略图路径（1024px 预览图），绝不碰原图——视觉请求只需要
 * 「画面里有什么」级别的分辨率，原图出库既慢又越权。质量从 80 起步
 * 逐档降到位（768px 的 jpeg 在 q40 之前几乎总能进 200KB）。
 */
export async function toVisionJpeg(sourcePath: string): Promise<Buffer> {
  const encode = (quality: number): Promise<Buffer> =>
    withImageDecode(() =>
      sharp(sourcePath)
        .rotate()
        .resize(VISION_MAX_EDGE, VISION_MAX_EDGE, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer()
    )
  let buf = await encode(80)
  let quality = 80
  while (buf.length > VISION_MAX_BYTES && quality > 40) {
    quality -= 14
    buf = await encode(quality)
  }
  return buf
}

/**
 * 按 photoId 取视觉输入：库内 1024px 缩略图缓存，未命中现场生成（与 thumb:// 同语义）。
 * 返回 data URL——**路径只在这里、只在主进程出现**，渲染层/MCP 客户端只传 id。
 */
export async function visionImageOf(photoId: string): Promise<string> {
  const p = photoRepository.getPhotoById(photoId)
  if (!p) throw new Error('素材不存在（可能已被移除）')
  const thumbs = getThumbnailService()
  const cached = thumbs.getCachedPath(photoId, VISION_SOURCE_SIZE)
  const source = cached ?? (await thumbs.generate(photoId, p.filePath, VISION_SOURCE_SIZE))
  const jpeg = await toVisionJpeg(source)
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`
}

/**
 * 经典 1×1 透明 PNG：视觉档「测试连接」的探针图。
 * 单测里用 sharp 元数据验证过它确实是 1×1 PNG（断言见 DeepSeekService.vision.test.ts）。
 */
export const VISION_PROBE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

/** 视觉档连通性自检（设置页「测试连接」）：发一张 1×1 png，能回文本即通 */
export async function testVisionConnection(): Promise<ChatResult> {
  if (!isVisionConfigured()) {
    return { ok: false, error: '未配置视觉模型（设置 › AI 助手 › 视觉打标）' }
  }
  const v = readVisionConfig()
  const endpoint = resolveVisionEndpoint(v.endpoint)
  return postChat(
    endpoint,
    v.model,
    [
      {
        role: 'user',
        content: [
          { type: 'text', text: '只回复两个字：正常' },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${VISION_PROBE_PNG_BASE64}` }
          }
        ]
      }
    ],
    '视觉端点',
    { local: isLocalHttpEndpoint(endpoint) }
  )
}
