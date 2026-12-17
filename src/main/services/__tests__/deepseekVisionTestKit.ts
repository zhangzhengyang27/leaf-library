import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

export interface RepoPhoto {
  id: string
  kind: 'image' | 'video' | 'audio' | 'font' | 'text' | 'file' | 'bookmark'
  fileName: string
  filePath: string
  tags: string[]
  description?: string
  ocrText?: string
  docText?: string
  width?: number
  height?: number
  takenAt?: number
}

export function makePhoto(over: Partial<RepoPhoto> & { id: string }): RepoPhoto {
  return {
    kind: 'image',
    fileName: `${over.id}.jpg`,
    filePath: `/tmp/${over.id}.jpg`,
    tags: [],
    width: 4000,
    height: 3000,
    ...over
  }
}

export interface FetchLikeResponse {
  ok: boolean
  status: number
  json: () => Promise<unknown>
  text: () => Promise<string>
}

export function chatResponse(
  content: string,
  usage?: { prompt_tokens: number; completion_tokens: number }
): FetchLikeResponse {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }], usage }),
    text: async () => ''
  }
}

export const SUGGEST_JSON =
  '```json\n{"description":"一只橘猫趴在窗台","tags":["猫","橘猫","窗台"]}\n```'

export interface VisionImageFixtures {
  dir: string
  bigJpgPath: string
  smallJpgPath: string
}

/** 生成视觉测试夹具：高斯噪声大图（触发 200KB/768px 双闸降质量）与小图（断言不放大） */
export async function createVisionImageFixtures(): Promise<VisionImageFixtures> {
  const fixtureDir = mkdtempSync(join(tmpdir(), 'leaf-vision-fixtures-'))
  const bigJpgPath = join(fixtureDir, 'big.jpg')
  await sharp({
    create: {
      width: 2000,
      height: 1500,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
      noise: { type: 'gaussian', mean: 128, sigma: 30 }
    }
  })
    .jpeg({ quality: 95 })
    .toFile(bigJpgPath)
  const smallJpgPath = join(fixtureDir, 'small.jpg')
  await sharp({
    create: { width: 100, height: 80, channels: 3, background: { r: 200, g: 30, b: 40 } }
  })
    .jpeg()
    .toFile(smallJpgPath)
  return { dir: fixtureDir, bigJpgPath, smallJpgPath }
}

export function cleanupVisionImageFixtures(fixtureDir: string): void {
  rmSync(fixtureDir, { recursive: true, force: true })
}
