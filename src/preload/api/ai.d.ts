import type {
  DescriptionPolicy,
  AiTextProviderId,
  AiTextProviderConfig,
  AiTextProviderRegistryItem
} from '../types'
import type { AiTagPolicy } from '@shared/aiTags'

export interface AiAPI {
  presenter: {
    open: (state: {
      photoId: string
      title: string
      index: number
      total: number
      imageUrl: string
      nextTitle?: string
      playing?: boolean
      intervalMs?: number
    }) => Promise<{ ok: boolean; displayCount: number; fullscreen: boolean }>
    update: (state: {
      photoId: string
      title: string
      index: number
      total: number
      imageUrl: string
      nextTitle?: string
      playing?: boolean
      intervalMs?: number
    }) => Promise<{ ok: boolean }>
    getState: () => Promise<{
      photoId: string
      title: string
      index: number
      total: number
      imageUrl: string
      nextTitle: string
      playing: boolean
      intervalMs: number
      updatedAt: number
    } | null>
    close: () => Promise<{ ok: boolean }>
    command: (cmd: 'prev' | 'next' | 'toggle' | 'close') => void
    onState: (
      cb: (state: {
        photoId: string
        title: string
        index: number
        total: number
        imageUrl: string
        nextTitle: string
        playing: boolean
        intervalMs: number
        updatedAt: number
      }) => void
    ) => () => void
    onCommand: (cb: (cmd: 'prev' | 'next' | 'toggle' | 'close') => void) => () => void
    onClosed: (cb: () => void) => () => void
  }
  /** G-08：统一任务注册表（导入/索引/备份/合并） */
  tasks: {
    list: () => Promise<
      Array<{
        id: string
        kind: 'import' | 'index' | 'backup' | 'merge' | 'export'
        title: string
        status: 'running' | 'paused' | 'done' | 'failed' | 'cancelled'
        current: number
        total: number
        detail: string
        startedAt: number
        updatedAt: number
        speedPerSec: number
        etaSec: number | null
        failedItems: string[]
        pausable: boolean
        cancellable: boolean
        error: string
      }>
    >
    cancel: (id: string) => Promise<boolean>
    setPaused: (id: string, paused: boolean) => Promise<boolean>
  }
  // DeepSeek 文本模型（D-017）+ 视觉打标（M3 看图工作流）
  ai: {
    config: () => Promise<{
      configured: boolean
      deepseekKeyConfigured: boolean
      model: string
      hint: string
      /** E-04/E-02：文本任务 provider 与端点/模型 */
      text: AiTextProviderConfig
      /** E-02：全部 provider 的当前配置（Key 只回末 4 位） */
      textProviders: AiTextProviderRegistryItem[]
      vision: {
        /** 视觉模型名（OpenAI 兼容端点，如 DeepSeek-VL2 托管档）；空 = 未配置 */
        model: string
        /** 端点覆盖；空 = 用 DeepSeek 主端点 */
        endpoint: string
        enabled: boolean
        /** 模型名 + 开关 + 主 Key 齐备（能力入口据此出现/缺席） */
        configured: boolean
      }
      /** E-09：入库自动视觉打标（按库 opt-in，默认关） */
      autoVisionOnImport: boolean
    }>
    textConfig: () => Promise<AiTextProviderConfig>
    /** E-02：Provider registry（DeepSeek/OpenAI/Ollama/LM Studio） */
    providers: () => Promise<AiTextProviderRegistryItem[]>
    setTextConfig: (cfg: {
      provider?: AiTextProviderId
      endpoint?: string
      localEndpoint?: string
      model?: string
      localModel?: string
      fallback?: boolean
      priceInput?: number
      priceOutput?: number
    }) => Promise<{ ok: true } | { ok: false; error: string }>
    setKey: (
      key: string,
      provider?: AiTextProviderId
    ) => Promise<{ ok: true } | { ok: false; error: string }>
    clearKey: (provider?: AiTextProviderId) => Promise<{ ok: true } | { ok: false; error: string }>
    test: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>
    setAutoVision: (enabled: boolean) => Promise<{ ok: true }>
    /** E-05：AI 调用用量/成本统计（按库） */
    usage: () => Promise<{
      calls: number
      failures: number
      promptTokens: number
      completionTokens: number
      avgLatencyMs: number
      pricing: { inputPerMillion: number; outputPerMillion: number }
      estimatedCost: number
      budgetCny: number
      budgetExceeded: boolean
      byTask: Record<
        'text' | 'vision',
        {
          calls: number
          failures: number
          promptTokens: number
          completionTokens: number
          estimatedCost: number
        }
      >
      byModel: Array<{
        model: string
        calls: number
        failures: number
        promptTokens: number
        completionTokens: number
        estimatedCost: number
      }>
      recent: Array<{
        at: number
        task: 'text' | 'vision'
        model: string
        prompt: number
        completion: number
        durationMs: number
        ok: boolean
        error?: string
      }>
    }>
    pricing: () => Promise<{ inputPerMillion: number; outputPerMillion: number }>
    setPricing: (pricing: {
      inputPerMillion: number
      outputPerMillion: number
    }) => Promise<{ ok: true } | { ok: false; error: string }>
    clearUsage: () => Promise<{ ok: true }>
    /** E-05：成本预算（元）；0 = 不限额 */
    budget: () => Promise<number>
    setBudget: (value: number) => Promise<{ ok: true } | { ok: false; error: string }>
    /** E-21：仅本地处理开关（开启后远程 AI 全部停用） */
    localOnly: () => Promise<boolean>
    setLocalOnly: (enabled: boolean) => Promise<{ ok: true }>
    /** E-04：探测 Ollama / LM Studio / llama.cpp 的 /v1 兼容端点 */
    probeLocalModels: () => Promise<
      Array<{
        id: 'ollama' | 'lmstudio' | 'llamacpp'
        name: string
        endpoint: string
        available: boolean
        models: string[]
        error?: string
      }>
    >
    /** E-04：一键拉取 Ollama 推荐模型（默认 qwen2.5:3b） */
    pullLocalModel: (
      model?: string
    ) => Promise<{ ok: boolean; model: string; status?: string; error?: string }>
    setVisionConfig: (cfg: {
      model: string
      endpoint: string
      enabled: boolean
    }) => Promise<{ ok: true } | { ok: false; error: string }>
    testVision: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>
    /** E-12：AI 描述写入策略（默认 empty-only） */
    getDescriptionPolicy: () => Promise<DescriptionPolicy>
    setDescriptionPolicy: (
      policy: DescriptionPolicy
    ) => Promise<{ ok: true } | { ok: false; error: string }>
    /** E-11：AI 标签去污策略（归一化/同义/黑名单/置信度/上限） */
    getTagPolicy: () => Promise<AiTagPolicy>
    setTagPolicy: (policy: AiTagPolicy) => Promise<{ ok: true } | { ok: false; error: string }>
    batchMeta: (ids: string[]) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    /** E-06：只写描述或只加标签（动作宏步骤拆分） */
    batchField: (
      ids: string[],
      field: 'description' | 'tags'
    ) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    /** E-06：按内容归入现有文件夹（模型只返回文件夹名） */
    batchClassify: (ids: string[]) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    batchVision: (ids: string[]) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    /** E-07：执行前预览最多 10 条「描述/标签」差异（已付过的模型调用会被同批复用） */
    previewMeta: (
      ids: string[],
      mode?: 'text' | 'vision'
    ) => Promise<{
      items: Array<{
        id: string
        fileName: string
        descriptionBefore: string
        descriptionAfter: string
        tagsBefore: string[]
        tagsAfter: string[]
        error?: string
      }>
      sampled: number
      total: number
    }>
    batchUndoInfo: () => Promise<{
      available: boolean
      at: number
      count: number
      label: string
    }>
    undoBatchMeta: () => Promise<{ ok: boolean; restored: number; error?: string }>
    batchState: () => Promise<{
      running: boolean
      paused: boolean
      cancelled: boolean
      done: number
      total: number
    }>
    pauseBatch: () => Promise<{ ok: boolean; error?: string }>
    resumeBatch: () => Promise<{ ok: boolean; error?: string }>
    cancelBatch: () => Promise<{ ok: boolean; error?: string }>
    onBatch: (callback: (p: { done: number; total: number; phase: string }) => void) => () => void
    tagStructure: () => Promise<
      | {
          ok: true
          suggestions: Array<{
            kind: 'merge' | 'parent' | 'rename'
            from: string
            to: string
            reason: string
          }>
        }
      | { ok: false; error: string }
    >
    renamePattern: (
      instruction: string,
      samples: string[]
    ) => Promise<{ ok: true; pattern: string } | { ok: false; error: string }>
    suggestMeta: (photoId: string) => Promise<{
      ok: boolean
      error?: string
      description?: string
      tags?: string[]
    }>
  }

  // 图片管理相关 API
}
