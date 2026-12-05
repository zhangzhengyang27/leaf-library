/**
 * E-10：单素材分析阶段的重试/忽略入口。
 *
 * 只做编排，不复制各阶段逻辑：缩略图回到入库队列，OCR/docText 回到各自
 * 串行队列，向量直接跑一次，视觉走强制打标。失败原因由各阶段自己写。
 */
import type { AnalysisStage } from '@shared/analysis'
import { photoRepository } from '../db/repos/PhotoRepository'
import { getAssetProcessingRef } from './assetProcessingRef'
import { ocrService } from './OcrService'
import { docTextService } from './DocTextService'
import { clipEmbeddings } from './ClipEmbeddingService'
import { autoTagPhotoOnImport, isVisionConfigured } from './DeepSeekService'

export function ignoreAnalysisStage(
  photoId: string,
  stage: AnalysisStage
): { ok: boolean; error?: string } {
  if (!photoRepository.getPhotoById(photoId)) return { ok: false, error: '素材不存在' }
  photoRepository.setAnalysisStage(photoId, stage, 'ignored')
  return { ok: true }
}

export async function retryAnalysisStage(
  photoId: string,
  stage: AnalysisStage
): Promise<{ ok: boolean; error?: string }> {
  const photo = photoRepository.getPhotoById(photoId)
  if (!photo) return { ok: false, error: '素材不存在' }
  switch (stage) {
    case 'thumb': {
      photoRepository.setThumbStatus(photoId, 0)
      getAssetProcessingRef()?.enqueue(photoId)
      return { ok: true }
    }
    case 'ocr': {
      if (!ocrService.isEnabled()) return { ok: false, error: 'OCR 未开启（设置 › 内容识别）' }
      photoRepository.setAnalysisStage(photoId, 'ocr', 'pending')
      ocrService.enqueue(photoId)
      return { ok: true }
    }
    case 'doc': {
      if (!docTextService.isEnabled()) {
        return { ok: false, error: '文档正文抽取未开启（设置 › 内容识别）' }
      }
      photoRepository.setAnalysisStage(photoId, 'doc', 'pending')
      docTextService.enqueue(photoId)
      return { ok: true }
    }
    case 'vector': {
      if (!clipEmbeddings.isReady()) return { ok: false, error: '向量模型未就绪' }
      photoRepository.setAnalysisStage(photoId, 'vector', 'running')
      try {
        const ok = await clipEmbeddings.indexOne(photoId, photo.filePath)
        photoRepository.setAnalysisStage(
          photoId,
          'vector',
          ok ? 'done' : 'failed',
          ok ? undefined : '向量模型未产出有效结果'
        )
        return ok ? { ok: true } : { ok: false, error: '向量模型未产出有效结果' }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        photoRepository.setAnalysisStage(photoId, 'vector', 'failed', message)
        return { ok: false, error: message }
      }
    }
    case 'vision': {
      if (!isVisionConfigured()) {
        return { ok: false, error: '未配置视觉模型（设置 › AI 助手 › 视觉打标）' }
      }
      photoRepository.setAnalysisStage(photoId, 'vision', 'pending')
      const r = await autoTagPhotoOnImport(photoId, { force: true })
      return r.ok ? { ok: true } : { ok: false, error: r.error ?? '视觉打标失败' }
    }
  }
}
