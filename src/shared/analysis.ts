/**
 * E-10：素材分析流水线的 per-asset 状态。
 *
 * 存在 photo_photos.analysis_status（JSON），而不是给每个阶段加一列：
 * 阶段会继续增加（未来还有视频镜头/字幕等），一次迁移收口；查询失败项走
 * `json_extract`/LIKE，量级只在库体检里扫，不进列表热路径。
 */
export type AnalysisStage = 'thumb' | 'ocr' | 'doc' | 'vector' | 'vision'
export type AnalysisState = 'pending' | 'running' | 'done' | 'failed' | 'ignored'

export interface AnalysisStageStatus {
  state: AnalysisState
  /** 失败原因（截断 500 字）；成功/忽略时为空 */
  error?: string
  /** 最近一次状态变更时间（毫秒） */
  at: number
}

export type AnalysisStatusMap = Partial<Record<AnalysisStage, AnalysisStageStatus>>

export const ANALYSIS_STAGE_LABELS: Record<AnalysisStage, string> = {
  thumb: '缩略图',
  ocr: '图片文字 OCR',
  doc: '文档正文',
  vector: '向量索引',
  vision: '视觉打标'
}

export const ANALYSIS_STAGES: AnalysisStage[] = ['thumb', 'ocr', 'doc', 'vector', 'vision']

export function parseAnalysisStatus(raw: unknown): AnalysisStatusMap {
  if (typeof raw !== 'string' || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const out: AnalysisStatusMap = {}
    for (const stage of ANALYSIS_STAGES) {
      const v = (parsed as Record<string, unknown>)[stage]
      if (!v || typeof v !== 'object') continue
      const item = v as Partial<AnalysisStageStatus>
      if (
        item.state !== 'pending' &&
        item.state !== 'running' &&
        item.state !== 'done' &&
        item.state !== 'failed' &&
        item.state !== 'ignored'
      ) {
        continue
      }
      out[stage] = {
        state: item.state,
        error: typeof item.error === 'string' ? item.error.slice(0, 500) : undefined,
        at: typeof item.at === 'number' ? item.at : 0
      }
    }
    return out
  } catch {
    return {}
  }
}
