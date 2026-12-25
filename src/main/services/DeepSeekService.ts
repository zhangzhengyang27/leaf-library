/**
 * Leaf · DeepSeek 模型接入（D-017：文本；M3 看图工作流：视觉打标走 OpenAI 兼容端点）
 *
 * 两条硬约束决定了这里的一切形状：
 * 1. **文本链只有文本**。DeepSeek 当前官方 API 无视觉输入，文本能力入口按「素材有没有
 *    文字信号」判定（文档正文 doc_text / 图片 OCR ocr_text / 纯文本素材的文件内容），
 *    而不是按「是不是图片」——一张没有 OCR 文字的截图没有可交给它的东西，就不该出现按钮。
 *    （视觉链例外，见下：图片经缩略图出库，入口按「视觉模型已配置」判定。）
 * 2. **Key 不出主进程**。safeStorage 加密落 userData/deepseek.json（与 ClipServer 的
 *    token 同一口径），IPC 只回「是否已配置 + 末 4 位」，渲染层拿不到明文。
 *
 * 视觉打标（M3）：DeepSeek 官方 API 截至目前仍是纯文本（deepseek-chat/reasoner），
 * 视觉模型 DeepSeek-VL2 是开源权重、由 SiliconFlow 等 OpenAI 兼容平台托管。所以这里做成
 * **OpenAI 兼容通用视觉端点 + DeepSeek 预设**：视觉模型名 + 可选端点覆盖（空 = 用
 * DeepSeek 主端点），官方视觉档上线后用户在设置页改端点/模型名即可，不用改代码。
 * 图片输入只用**库内缩略图**（jpg 重编码封顶 768px / 200KB），原图绝不出库；
 * 入参一律收 photoId 而非文件路径：路径由 DB 反查，渲染层无从指到库外文件。
 *
 * 实现按职责拆在同目录：
 * - deepseekConfig / deepseekPolicies / deepseekParsing：配置、策略、响应解析
 * - deepseekClient：OpenAI 兼容传输、用量记账、连通性自检
 * - deepseekApply：描述写入/预览策略
 * - deepseekVision：视觉输入压缩与探针
 * - deepseekSuggest：文本/视觉建议、入库自动打标、重命名模板
 * - deepseekTagStructure：标签体系整理建议
 * - deepseekBatchState / deepseekBatch：批量运行态、预览缓存、撤销快照与批量循环
 *
 * 本文件保留原有对外导出面，调用方无需改动。
 */
export {
  VISION_DEFAULT_MODEL,
  getAutoVisionOnImport,
  setAutoVisionOnImport,
  getConfig,
  setApiKey,
  clearApiKey,
  isConfigured,
  isVisionConfigured,
  isAllowedVisionEndpoint,
  resolveVisionEndpoint,
  setVisionConfig,
  getTextProviderConfig,
  getTextProviderRegistry,
  setTextProviderConfig,
  type TextProviderConfig,
  type TextProviderRegistryItem,
  type VisionConfig
} from './deepseekConfig'

export {
  getDescriptionPolicy,
  setDescriptionPolicy,
  getAiTagPolicy,
  setAiTagPolicy,
  type DescriptionPolicy
} from './deepseekPolicies'

export { parseSuggest } from './deepseekParsing'

export { testConnection, type ChatResult, type ChatUsage } from './deepseekClient'

export {
  VISION_MAX_EDGE,
  VISION_MAX_BYTES,
  VISION_PROBE_PNG_BASE64,
  toVisionJpeg,
  testVisionConnection
} from './deepseekVision'

export {
  autoTagPhotoOnImport,
  suggestMeta,
  suggestRenamePattern,
  suggestVisionMeta,
  type SuggestMeta
} from './deepseekSuggest'

export {
  suggestTagStructure,
  type TagSuggestion,
  type TagSuggestionResult
} from './deepseekTagStructure'

export {
  cancelBatch,
  getBatchState,
  getLastAiBatchUndo,
  pauseBatch,
  previewAiMeta,
  resumeBatch,
  undoLastAiBatch,
  type AiBatchUndoInfo,
  type AiMetaPreview,
  type AiMetaPreviewItem,
  type BatchRuntimeState
} from './deepseekBatchState'

export {
  batchClassify,
  batchMeta,
  batchMetaField,
  batchVisionMeta,
  type BatchMetaProgress,
  type BatchMetaResult
} from './deepseekBatch'
