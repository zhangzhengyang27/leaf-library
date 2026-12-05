// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  setAnalysisStage: vi.fn(),
  getPhotoById: vi.fn(),
  setThumbStatus: vi.fn(),
  enqueueAsset: vi.fn(),
  ocrEnabled: vi.fn(() => true),
  ocrEnqueue: vi.fn(),
  docEnabled: vi.fn(() => true),
  docEnqueue: vi.fn(),
  clipReady: vi.fn(() => true),
  indexOne: vi.fn(async () => true),
  autoTag: vi.fn(async () => ({ ok: true })),
  visionConfigured: vi.fn(() => true)
}))

vi.mock('../../db/repos/PhotoRepository', () => ({
  photoRepository: {
    getPhotoById: mocks.getPhotoById,
    setAnalysisStage: mocks.setAnalysisStage,
    setThumbStatus: mocks.setThumbStatus
  }
}))
vi.mock('../assetProcessingRef', () => ({
  getAssetProcessingRef: () => ({ enqueue: mocks.enqueueAsset })
}))
vi.mock('../OcrService', () => ({
  ocrService: { isEnabled: mocks.ocrEnabled, enqueue: mocks.ocrEnqueue }
}))
vi.mock('../DocTextService', () => ({
  docTextService: { isEnabled: mocks.docEnabled, enqueue: mocks.docEnqueue }
}))
vi.mock('../ClipEmbeddingService', () => ({
  clipEmbeddings: { isReady: mocks.clipReady, indexOne: mocks.indexOne }
}))
vi.mock('../DeepSeekService', () => ({
  autoTagPhotoOnImport: mocks.autoTag,
  isVisionConfigured: mocks.visionConfigured
}))

import { ignoreAnalysisStage, retryAnalysisStage } from '../AnalysisService'

const photo = { id: 'p1', filePath: 'F:/lib/a.jpg' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getPhotoById.mockReturnValue(photo)
  mocks.ocrEnabled.mockReturnValue(true)
  mocks.docEnabled.mockReturnValue(true)
  mocks.clipReady.mockReturnValue(true)
  mocks.indexOne.mockResolvedValue(true)
  mocks.autoTag.mockResolvedValue({ ok: true })
  mocks.visionConfigured.mockReturnValue(true)
})

describe('E-10 · 分析阶段重试/忽略编排', () => {
  it('素材不存在时不写状态', () => {
    mocks.getPhotoById.mockReturnValue(undefined)
    expect(ignoreAnalysisStage('ghost', 'ocr')).toMatchObject({ ok: false })
    expect(mocks.setAnalysisStage).not.toHaveBeenCalled()
  })

  it('忽略写 ignored；缩略图重试回到入库队列', async () => {
    expect(ignoreAnalysisStage('p1', 'ocr')).toEqual({ ok: true })
    expect(mocks.setAnalysisStage).toHaveBeenCalledWith('p1', 'ocr', 'ignored')
    await expect(retryAnalysisStage('p1', 'thumb')).resolves.toEqual({ ok: true })
    expect(mocks.setThumbStatus).toHaveBeenCalledWith('p1', 0)
    expect(mocks.enqueueAsset).toHaveBeenCalledWith('p1')
  })

  it('OCR 未开启直接报错，不排队', async () => {
    mocks.ocrEnabled.mockReturnValue(false)
    await expect(retryAnalysisStage('p1', 'ocr')).resolves.toEqual({
      ok: false,
      error: 'OCR 未开启（设置 › 内容识别）'
    })
    expect(mocks.ocrEnqueue).not.toHaveBeenCalled()
  })

  it('OCR/文档重试先置 pending 再入队', async () => {
    await retryAnalysisStage('p1', 'ocr')
    expect(mocks.setAnalysisStage).toHaveBeenCalledWith('p1', 'ocr', 'pending')
    expect(mocks.ocrEnqueue).toHaveBeenCalledWith('p1')
    await retryAnalysisStage('p1', 'doc')
    expect(mocks.docEnqueue).toHaveBeenCalledWith('p1')
  })

  it('向量成功写 done，抛错写 failed 并回传原因', async () => {
    await retryAnalysisStage('p1', 'vector')
    expect(mocks.setAnalysisStage).toHaveBeenCalledWith('p1', 'vector', 'done', undefined)

    mocks.setAnalysisStage.mockClear()
    mocks.indexOne.mockRejectedValueOnce(new Error('onnx 崩了'))
    const r = await retryAnalysisStage('p1', 'vector')
    expect(r).toMatchObject({ ok: false, error: 'onnx 崩了' })
    expect(mocks.setAnalysisStage).toHaveBeenCalledWith('p1', 'vector', 'failed', 'onnx 崩了')
  })

  it('视觉重试强制绕过入库自动开关', async () => {
    await retryAnalysisStage('p1', 'vision')
    expect(mocks.autoTag).toHaveBeenCalledWith('p1', { force: true })
  })

  it('视觉未配置直接报错，不写 pending', async () => {
    mocks.visionConfigured.mockReturnValue(false)
    await expect(retryAnalysisStage('p1', 'vision')).resolves.toMatchObject({ ok: false })
    expect(mocks.setAnalysisStage).not.toHaveBeenCalled()
    expect(mocks.autoTag).not.toHaveBeenCalled()
  })
})
