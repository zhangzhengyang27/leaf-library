// @vitest-environment node
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaToolRequest } from '@shared/mediaTools'

const mocks = vi.hoisted(() => ({
  dir: '',
  addPhoto: vi.fn(),
  enqueue: vi.fn(),
  cleanImageMetadata: vi.fn(),
  stripMediaMetadata: vi.fn()
}))

vi.mock('../../modules/libraryRegistry', () => ({
  activeSubdir: () => mocks.dir
}))
vi.mock('../../db/repos', () => ({
  photoRepository: { addPhoto: (...args: unknown[]) => mocks.addPhoto(...args) }
}))
vi.mock('../../ipc/utils', () => ({
  sanitizeIpcMessage: (error: unknown) =>
    error instanceof Error ? error.message.replaceAll(mocks.dir, '~') : String(error)
}))
vi.mock('../MediaToolService', () => ({
  cleanImageMetadata: (...args: unknown[]) => mocks.cleanImageMetadata(...args),
  stripMediaMetadata: (...args: unknown[]) => mocks.stripMediaMetadata(...args),
  compressImage: vi.fn(),
  resizeImage: vi.fn(),
  compressVideo: vi.fn(),
  transcodeAudio: vi.fn(),
  extractAudioFromVideo: vi.fn(),
  extractVideoFrame: vi.fn(),
  convertVideoToGif: vi.fn(),
  isMediaToolCancelled: (error: unknown) => {
    const err = error as { name?: string } | null
    return !!err && (err.name === 'AbortError' || err.name === 'MediaToolCancelledError')
  }
}))

import { executeMediaToolRequest } from '../MediaToolBatchRunner'
import type { PhotoDataStore } from '../../stores/PhotoDataStore'

const photos = new Map<string, Record<string, unknown>>()
const photoStore = {
  getPhotoById: (id: string) => photos.get(id) ?? null
} as unknown as PhotoDataStore
const deps = { photoStore, getAssetProcessing: () => ({ enqueue: mocks.enqueue }) as never }

function makePhoto(id: string, fileName: string, kind: string): void {
  const filePath = join(mocks.dir, fileName)
  writeFileSync(filePath, 'source')
  photos.set(id, { id, fileName, kind, filePath, fileSize: 100 })
}

beforeEach(() => {
  mocks.dir = mkdtempSync(join(tmpdir(), 'leaf-media-batch-'))
  mocks.addPhoto
    .mockReset()
    .mockImplementation((outPath: string, meta: Record<string, unknown>) => ({
      id: 'created-id',
      fileName: outPath.split(/[\\/]/).pop(),
      ...meta
    }))
  mocks.enqueue.mockReset()
  mocks.cleanImageMetadata.mockReset()
  mocks.stripMediaMetadata.mockReset()
  photos.clear()
})

afterEach(() => {
  rmSync(mocks.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

describe('MediaToolBatchRunner', () => {
  it('按可处理范围跳过不匹配素材、记录输出路径并隔离单条失败', async () => {
    makePhoto('p1', 'photo.jpg', 'image')
    makePhoto('p2', 'note.txt', 'document')
    makePhoto('p3', 'audio.mp3', 'audio')
    mocks.cleanImageMetadata.mockImplementation(async (_input: string, output: string) => {
      writeFileSync(output, 'out')
      return { width: 100, height: 80, bytes: 40, mode: 'sharp' }
    })
    mocks.stripMediaMetadata.mockRejectedValue(new Error('ffmpeg exploded'))

    const progress: Array<{ completed: number; currentFile?: string }> = []
    const request: MediaToolRequest = { tool: 'privacy-clean', ids: ['p1', 'p2', 'p3', 'missing'] }
    const result = await executeMediaToolRequest(request, deps, {
      onProgress: (p) => progress.push({ completed: p.completed, currentFile: p.currentFile })
    })

    expect(result.ok).toBe(false)
    expect(result.skipped).toBe(1)
    expect(result.processed).toHaveLength(1)
    expect(result.processed[0]).toMatchObject({
      sourceId: 'p1',
      outputName: 'photo-clean.jpg',
      beforeBytes: 100,
      afterBytes: 40
    })
    expect(result.processed[0].outputPath.startsWith(mocks.dir)).toBe(true)
    expect(existsSync(result.processed[0].outputPath)).toBe(true)
    expect(result.failed).toEqual([
      { sourceId: 'p3', fileName: 'audio.mp3', reason: 'ffmpeg exploded' },
      { sourceId: 'missing', fileName: '', reason: '素材不存在' }
    ])
    expect(mocks.addPhoto).toHaveBeenCalledTimes(1)
    expect(mocks.enqueue).toHaveBeenCalledWith('created-id')
    // 进度最终完成数 = 处理 1 + 跳过 1 + 失败 2
    expect(progress.some((p) => p.currentFile === 'photo.jpg')).toBe(true)
    expect(progress[progress.length - 1]?.completed).toBe(4)
  })

  it('取消运行中任务：清理当前半成品、不写入素材库、不继续后续素材', async () => {
    makePhoto('p1', 'a.jpg', 'image')
    makePhoto('p2', 'b.jpg', 'image')
    const started: Array<() => void> = []
    mocks.cleanImageMetadata.mockImplementation(
      (_input: string, output: string, signal?: AbortSignal) => {
        writeFileSync(output, 'partial')
        return new Promise((_resolve, reject) => {
          const fail = (): void => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            reject(error)
          }
          if (signal?.aborted) fail()
          else signal?.addEventListener('abort', fail, { once: true })
          started.push(fail)
        })
      }
    )

    const controller = new AbortController()
    const request: MediaToolRequest = { tool: 'privacy-clean', ids: ['p1', 'p2'] }
    const promise = executeMediaToolRequest(request, deps, { signal: controller.signal })
    // 等待进入第一个素材处理
    await Promise.resolve()
    await Promise.resolve()
    expect(mocks.cleanImageMetadata).toHaveBeenCalledTimes(1)
    controller.abort()
    const result = await promise

    expect(result).toMatchObject({ ok: false, cancelled: true, skipped: 0 })
    expect(result.processed).toEqual([])
    expect(result.failed).toEqual([])
    expect(mocks.addPhoto).not.toHaveBeenCalled()
    expect(mocks.cleanImageMetadata).toHaveBeenCalledTimes(1)
    // 当前输出半成品已被清理
    expect(existsSync(join(mocks.dir, 'a-clean.jpg'))).toBe(false)
  })
})
