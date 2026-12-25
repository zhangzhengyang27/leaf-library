import type { BrowserWindow } from 'electron'
import {
  batchClassify,
  batchMeta,
  batchMetaField,
  batchVisionMeta,
  cancelBatch,
  clearApiKey,
  getBatchState,
  getConfig,
  getDescriptionPolicy,
  getAiTagPolicy,
  getLastAiBatchUndo,
  getTextProviderConfig,
  getTextProviderRegistry,
  pauseBatch,
  previewAiMeta,
  resumeBatch,
  setApiKey,
  setAutoVisionOnImport,
  setDescriptionPolicy,
  setAiTagPolicy,
  setTextProviderConfig,
  setVisionConfig,
  suggestMeta,
  suggestRenamePattern,
  suggestTagStructure,
  testConnection,
  testVisionConnection,
  undoLastAiBatch
} from '../services/DeepSeekService'
import { probeLocalModels, pullOllamaModel } from '../services/LocalModelService'
import {
  clearAiUsage,
  getAiBudget,
  getAiLocalOnly,
  getAiPricing,
  getAiUsageSummary,
  setAiBudget,
  setAiLocalOnly,
  setAiPricing
} from '../services/AiUsageService'
import { registerHandlers } from './utils'

/**
 * DeepSeek 文本模型（D-017）与视觉打标（M3 看图工作流）。
 *
 * 只暴露 photoId 与 Key 的写入：Key 明文不回渲染层，正文与图片都由主进程按 id 反查
 * （视觉请求的图片 base64 只来自库内缩略图），渲染层无从指定路径。
 */
export function registerDeepSeekIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  const sendBatchProgress = (p: { done: number; total: number; phase: string }): void => {
    getMainWindow()?.webContents.send('ai:batch', p)
  }

  registerHandlers({
    'ai:config': () => getConfig(),

    'ai:textConfig': () => getTextProviderConfig(),

    // E-02：Provider registry（DeepSeek/OpenAI/Ollama/LM Studio），各自端点/模型/Key 状态
    'ai:providers': () => getTextProviderRegistry(),

    'ai:setTextConfig': (_e, cfg: unknown) =>
      setTextProviderConfig(
        cfg && typeof cfg === 'object'
          ? (cfg as {
              provider?: unknown
              endpoint?: unknown
              localEndpoint?: unknown
              model?: unknown
              localModel?: unknown
              fallback?: unknown
              priceInput?: unknown
              priceOutput?: unknown
            })
          : {}
      ),

    'ai:setKey': (_e, key: unknown, provider: unknown) =>
      setApiKey(typeof key === 'string' ? key : '', provider),

    'ai:clearKey': (_e, provider: unknown) => clearApiKey(provider),

    'ai:test': () => testConnection(),

    'ai:setVisionConfig': (_e, cfg: unknown) =>
      setVisionConfig(
        cfg && typeof cfg === 'object'
          ? (cfg as { model?: unknown; endpoint?: unknown; enabled?: unknown })
          : {}
      ),
    'ai:testVision': () => testVisionConnection(),

    // E-09：入库自动视觉打标（按库偏好；渲染层只在显式开关后置 true）
    'ai:setAutoVision': (_e, enabled: unknown) => setAutoVisionOnImport(enabled === true),

    // E-05：调用用量/成本（按库统计，最近 1000 条）
    'ai:usage': () => getAiUsageSummary(),
    'ai:pricing': () => getAiPricing(),
    'ai:setPricing': (_e, pricing: unknown) =>
      setAiPricing(
        pricing && typeof pricing === 'object'
          ? (pricing as { inputPerMillion?: number; outputPerMillion?: number })
          : {}
      ),
    'ai:clearUsage': () => clearAiUsage(),
    'ai:budget': () => getAiBudget(),
    'ai:setBudget': (_e, value: unknown) => setAiBudget(typeof value === 'number' ? value : NaN),
    'ai:localOnly': () => getAiLocalOnly(),
    'ai:setLocalOnly': (_e, enabled: unknown) => setAiLocalOnly(enabled === true),
    'ai:probeLocalModels': () => probeLocalModels(),
    'ai:pullLocalModel': (_e, model: unknown) =>
      pullOllamaModel(typeof model === 'string' ? model : undefined),

    'ai:getDescriptionPolicy': () => getDescriptionPolicy(),

    'ai:setDescriptionPolicy': (_e, policy: unknown) => setDescriptionPolicy(policy),

    // E-11：AI 标签归一化/同义/黑名单/置信度策略（按库保存）
    'ai:getTagPolicy': () => getAiTagPolicy(),

    'ai:setTagPolicy': (_e, policy: unknown) => setAiTagPolicy(policy),

    'ai:batchMeta': async (_e, ids: unknown) => {
      const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
      return batchMeta(list, sendBatchProgress)
    },

    // E-06：动作宏把 AI 摘要拆成「只写描述 / 只加标签 / 按内容归类」三个独立步骤
    'ai:batchField': async (_e, ids: unknown, field: unknown) => {
      const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
      return batchMetaField(list, field === 'tags' ? 'tags' : 'description', sendBatchProgress)
    },
    'ai:batchClassify': async (_e, ids: unknown) => {
      const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
      return batchClassify(list, sendBatchProgress)
    },

    // E-07：执行前预览 10 条差异；结果缓存给同批 batch 调用复用
    'ai:previewMeta': async (_e, ids: unknown, mode: unknown) => {
      const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
      return previewAiMeta(list, mode === 'vision' ? 'vision' : 'text')
    },
    'ai:batchUndoInfo': () => getLastAiBatchUndo(),
    'ai:undoBatchMeta': () => undoLastAiBatch(),

    'ai:batchVision': async (_e, ids: unknown) => {
      const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
      return batchVisionMeta(list, sendBatchProgress)
    },

    // E-08：批量任务暂停/继续/取消；状态供标题栏进度 chip 切换按钮
    'ai:batchState': () => getBatchState(),
    'ai:pauseBatch': () => pauseBatch(),
    'ai:resumeBatch': () => resumeBatch(),
    'ai:cancelBatch': () => cancelBatch(),

    'ai:tagStructure': () => suggestTagStructure(),

    'ai:renamePattern': async (_e, instruction: unknown, samples: unknown) =>
      suggestRenamePattern(
        typeof instruction === 'string' ? instruction : '',
        Array.isArray(samples) ? samples.filter((x): x is string => typeof x === 'string') : []
      ),

    'ai:suggestMeta': async (_e, photoId: unknown) =>
      typeof photoId === 'string' && photoId
        ? suggestMeta(photoId)
        : { ok: false, error: 'photoId 无效' }
  })
}
