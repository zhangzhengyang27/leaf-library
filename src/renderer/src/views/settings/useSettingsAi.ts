import { ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import { confirmDialog } from '@views/photos/composables/useDialogs'

export function useSettingsAi(_ctx: SettingsCtx): SettingsCtx {
  // ── AI 助手（DeepSeek 文本模型，D-017）──

  const aiCfg = ref<Awaited<ReturnType<typeof window.api.ai.config>> | null>(null)
  const aiKeyInput = ref('')
  const aiBusy = ref(false)
  const aiTest = ref('')
  // 视觉打标（M3）：与文本档共用 ai.config 一次拉回
  const visionModelInput = ref('')
  const visionEndpointInput = ref('')
  const visionEnabledInput = ref(false)
  /** E-09：入库自动视觉打标（按库 opt-in） */
  const autoVisionInput = ref(false)
  const visionBusy = ref(false)
  const visionTest = ref('')
  /** E-12：AI 描述写入策略 */
  const descPolicy = ref<'empty-only' | 'overwrite' | 'append' | 'keep'>('empty-only')
  const descPolicyBusy = ref(false)
  /** E-11：AI 标签去污策略 */
  const tagBlacklistText = ref('')
  const tagSynonymsText = ref('')
  const tagMinConfidence = ref(0.55)
  const tagMaxPerPhoto = ref(6)
  const tagPolicyBusy = ref(false)
  /** E-05：AI 用量/成本 */
  const aiUsage = ref<Awaited<ReturnType<typeof window.api.ai.usage>> | null>(null)
  const priceIn = ref(0)
  const priceOut = ref(0)
  const aiBudget = ref(0)
  const aiLocalOnly = ref(false)
  const localModels = ref<
    Array<{
      id: string
      name: string
      endpoint: string
      available: boolean
      models: string[]
      error?: string
    }>
  >([])
  const probingLocalModels = ref(false)
  const probedLocalModels = ref(false)
  const pullingLocalModel = ref(false)
  type AiTextProviderId = 'deepseek' | 'openai' | 'ollama' | 'lmstudio'
  const textProvider = ref<AiTextProviderId>('deepseek')
  const localTextModel = ref('qwen2.5:3b')
  const textFallback = ref(false)
  /** E-02：当前 provider 的端点/模型/单价（切换 provider 时从 registry 回填） */
  const textEndpointInput = ref('')
  const textModelInput = ref('')
  const textPriceIn = ref(0)
  const textPriceOut = ref(0)
  const textProviderBusy = ref(false)
  const usageBusy = ref(false)

  async function loadDescPolicy(): Promise<void> {
    try {
      descPolicy.value = await window.api.ai.getDescriptionPolicy()
    } catch {
      descPolicy.value = 'empty-only'
    }
  }

  async function onSaveDescPolicy(): Promise<void> {
    descPolicyBusy.value = true
    const r = await window.api.ai.setDescriptionPolicy(descPolicy.value)
    if (r.ok) useToast().success('描述写入策略已保存')
    else useToast().error('保存失败', { description: r.error })
    descPolicyBusy.value = false
  }

  /** E-11：AI 标签策略回填（同义词一行一条「旧名=保留名」） */
  async function loadTagPolicy(): Promise<void> {
    try {
      const p = await window.api.ai.getTagPolicy()
      tagBlacklistText.value = p.blacklist.join('\n')
      tagSynonymsText.value = Object.entries(p.synonyms)
        .map(([from, to]) => `${from}=${to}`)
        .join('\n')
      tagMinConfidence.value = p.minConfidence
      tagMaxPerPhoto.value = p.maxPerPhoto
    } catch {
      tagBlacklistText.value = ''
      tagSynonymsText.value = ''
      tagMinConfidence.value = 0.55
      tagMaxPerPhoto.value = 6
    }
  }

  async function onSaveTagPolicy(): Promise<void> {
    const blacklist = tagBlacklistText.value
      .split(/[\n,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    const synonyms: Record<string, string> = {}
    for (const line of tagSynonymsText.value.split('\n')) {
      const [from, to] = line.split(/[=＝]/)
      if (from?.trim() && to?.trim()) synonyms[from.trim()] = to.trim()
    }
    tagPolicyBusy.value = true
    const r = await window.api.ai.setTagPolicy({
      blacklist,
      synonyms,
      minConfidence: Number(tagMinConfidence.value),
      maxPerPhoto: Number(tagMaxPerPhoto.value)
    })
    if (r.ok) useToast().success('AI 标签策略已保存')
    else useToast().error('保存失败', { description: r.error })
    tagPolicyBusy.value = false
  }

  async function loadAiConfig(): Promise<void> {
    try {
      aiCfg.value = await window.api.ai.config()
      // 视觉档（M3）与文本档同源回填：每次进设置页都以主进程配置为准
      visionModelInput.value = aiCfg.value.vision.model
      visionEndpointInput.value = aiCfg.value.vision.endpoint
      visionEnabledInput.value = aiCfg.value.vision.enabled
      autoVisionInput.value = aiCfg.value.autoVisionOnImport
      textProvider.value = aiCfg.value.text.provider
      localTextModel.value =
        aiCfg.value.text.kind === 'local' ? aiCfg.value.text.model : 'qwen2.5:3b'
      textFallback.value = aiCfg.value.text.fallback
      textEndpointInput.value = aiCfg.value.text.endpoint
      textModelInput.value = aiCfg.value.text.model
      textPriceIn.value = aiCfg.value.text.pricing.inputPerMillion
      textPriceOut.value = aiCfg.value.text.pricing.outputPerMillion
      aiLocalOnly.value = await window.api.ai.localOnly()
      await loadAiUsage()
    } catch {
      aiCfg.value = null
    }
  }

  async function loadAiUsage(): Promise<void> {
    try {
      aiUsage.value = await window.api.ai.usage()
      priceIn.value = aiUsage.value.pricing.inputPerMillion
      priceOut.value = aiUsage.value.pricing.outputPerMillion
      aiBudget.value = aiUsage.value.budgetCny
    } catch {
      aiUsage.value = null
    }
  }

  async function onSaveAiPricing(): Promise<void> {
    usageBusy.value = true
    const r = await window.api.ai.setPricing({
      inputPerMillion: Number(priceIn.value) || 0,
      outputPerMillion: Number(priceOut.value) || 0
    })
    if (r.ok) {
      useToast().success('单价已保存，成本为估算值')
      await loadAiUsage()
    } else {
      useToast().error('保存失败', { description: r.error })
    }
    usageBusy.value = false
  }

  async function onSaveAiBudget(): Promise<void> {
    usageBusy.value = true
    const r = await window.api.ai.setBudget(Number(aiBudget.value) || 0)
    if (r.ok) {
      useToast().success(aiBudget.value > 0 ? '预算上限已保存' : '已取消预算上限')
      await loadAiUsage()
    } else {
      useToast().error('保存失败', { description: r.error })
    }
    usageBusy.value = false
  }

  async function onToggleLocalOnly(): Promise<void> {
    const r = await window.api.ai.setLocalOnly(aiLocalOnly.value)
    if (r.ok) {
      useToast().success(
        aiLocalOnly.value ? '已开启仅本地处理，远程 AI 调用停用' : '已允许远程 AI 调用'
      )
    }
  }

  async function onProbeLocalModels(): Promise<void> {
    probingLocalModels.value = true
    try {
      localModels.value = await window.api.ai.probeLocalModels()
      probedLocalModels.value = true
      const available = localModels.value.filter((p) => p.available)
      if (available.length) {
        useToast().success(`检测到 ${available.length} 个本地服务`)
      } else {
        useToast().info('未检测到本地模型服务', {
          description: '启动 Ollama / LM Studio / llama.cpp 后再试'
        })
      }
    } finally {
      probingLocalModels.value = false
    }
  }

  /**
   * E-04：Ollama 推荐模型一键拉取。下载体积通常 1–2GB，先确认；
   * 请求期间按钮 loading，完成后重探测刷新模型列表。
   */
  async function onPullLocalModel(): Promise<void> {
    if (
      !(await confirmDialog(
        '拉取本地模型',
        '将从 Ollama 拉取 qwen2.5:3b（约 2GB，取决于网络）。下载期间可继续使用应用，完成后会自动刷新列表。继续？',
        '开始拉取'
      ))
    )
      return
    pullingLocalModel.value = true
    try {
      const r = await window.api.ai.pullLocalModel()
      if (r.ok) {
        useToast().success(`模型已就绪：${r.model}`)
        await onProbeLocalModels()
      } else {
        useToast().error('拉取模型失败', { description: r.error })
      }
    } finally {
      pullingLocalModel.value = false
    }
  }

  async function onUseLocalText(p: { endpoint: string; models: string[] }): Promise<void> {
    const model = p.models[0] || localTextModel.value || 'qwen2.5:3b'
    const r = await window.api.ai.setTextConfig({
      provider: 'ollama',
      endpoint: p.endpoint,
      model,
      fallback: textFallback.value
    })
    if (r.ok) {
      textProvider.value = 'ollama'
      localTextModel.value = model
      await loadAiConfig()
      useToast().success(`文本任务已切到本地：${model}`, {
        description: '远程 Key 不再用于文本；视觉仍按视觉档配置'
      })
    } else {
      useToast().error('切换本地文本失败', { description: r.error })
    }
  }

  /** E-02：从 registry 切 provider；端点/模型/单价按该 provider 上次保存值回填 */
  async function onSelectTextProvider(id: AiTextProviderId): Promise<void> {
    const p = aiCfg.value?.textProviders.find((x) => x.provider === id)
    const r = await window.api.ai.setTextConfig({
      provider: id,
      endpoint: p?.endpoint,
      model: p?.model,
      priceInput: p?.pricing.inputPerMillion,
      priceOutput: p?.pricing.outputPerMillion,
      fallback: textFallback.value
    })
    if (r.ok) {
      await loadAiConfig()
      useToast().success(`文本任务已切到 ${p?.label ?? id}`)
    } else {
      useToast().error('切换 provider 失败', { description: r.error })
    }
  }

  /** E-02：保存当前 provider 的端点、模型与单价 */
  async function onSaveTextProvider(): Promise<void> {
    textProviderBusy.value = true
    const r = await window.api.ai.setTextConfig({
      provider: textProvider.value,
      endpoint: textEndpointInput.value,
      model: textModelInput.value,
      priceInput: textPriceIn.value,
      priceOutput: textPriceOut.value,
      fallback: textFallback.value
    })
    if (r.ok) {
      await loadAiConfig()
      useToast().success('文本 provider 配置已保存')
    } else {
      useToast().error('保存失败', { description: r.error })
    }
    textProviderBusy.value = false
  }

  async function onUseDeepSeekText(): Promise<void> {
    const r = await window.api.ai.setTextConfig({ provider: 'deepseek' })
    if (r.ok) {
      textProvider.value = 'deepseek'
      await loadAiConfig()
      useToast().success('文本任务已切回 DeepSeek')
    } else {
      useToast().error('切换失败', { description: r.error })
    }
  }

  async function onToggleTextFallback(on: boolean): Promise<void> {
    const r = await window.api.ai.setTextConfig({
      provider: textProvider.value,
      endpoint: textEndpointInput.value,
      model: textModelInput.value,
      fallback: on
    })
    if (r.ok) {
      textFallback.value = on
    } else {
      useToast().error('保存回退设置失败', { description: r.error })
    }
  }

  async function onClearAiUsage(): Promise<void> {
    usageBusy.value = true
    await window.api.ai.clearUsage()
    await loadAiUsage()
    usageBusy.value = false
    useToast().success('AI 用量记录已清空')
  }

  async function onSaveAiKey(): Promise<void> {
    aiBusy.value = true
    aiTest.value = ''
    const r = await window.api.ai.setKey(aiKeyInput.value, textProvider.value)
    if (r.ok) {
      aiKeyInput.value = ''
      useToast().success('已保存 API Key', { description: '经系统密钥环加密存本机' })
      await loadAiConfig()
    } else {
      useToast().error('保存失败', { description: r.error })
    }
    aiBusy.value = false
  }

  async function onTestAi(): Promise<void> {
    aiBusy.value = true
    const r = await window.api.ai.test()
    aiTest.value = r.ok ? `模型回复：${r.text.trim().slice(0, 40)}` : `失败：${r.error}`
    aiBusy.value = false
  }

  async function onClearAiKey(): Promise<void> {
    const r = await window.api.ai.clearKey(textProvider.value)
    if (r.ok) {
      aiTest.value = ''
      useToast().success('已清除 API Key')
      await loadAiConfig()
    } else {
      useToast().error('清除失败', { description: r.error })
    }
  }

  // ── AI 助手 · 视觉打标（M3 看图工作流：OpenAI 兼容端点 + DeepSeek 预设）──

  async function onSaveVision(): Promise<void> {
    visionBusy.value = true
    visionTest.value = ''
    const r = await window.api.ai.setVisionConfig({
      model: visionModelInput.value,
      endpoint: visionEndpointInput.value,
      enabled: visionEnabledInput.value
    })
    if (r.ok) {
      // E-09：自动打标依赖视觉档，与配置一起保存；关掉视觉档时强制关自动打标
      await window.api.ai.setAutoVision(visionEnabledInput.value && autoVisionInput.value)
      autoVisionInput.value = visionEnabledInput.value && autoVisionInput.value
      useToast().success('已保存视觉打标配置', {
        description: '图片只以库内缩略图出库（≤768px / 200KB），原图不出库'
      })
      await loadAiConfig()
    } else {
      useToast().error('保存失败', { description: r.error })
    }
    visionBusy.value = false
  }

  async function onTestVision(): Promise<void> {
    visionBusy.value = true
    const r = await window.api.ai.testVision()
    visionTest.value = r.ok ? `视觉模型回复：${r.text.trim().slice(0, 40)}` : `失败：${r.error}`
    visionBusy.value = false
  }
  return {
    aiCfg,
    aiKeyInput,
    aiBusy,
    aiTest,
    visionModelInput,
    visionEndpointInput,
    visionEnabledInput,
    autoVisionInput,
    visionBusy,
    visionTest,
    descPolicy,
    descPolicyBusy,
    tagBlacklistText,
    tagSynonymsText,
    tagMinConfidence,
    tagMaxPerPhoto,
    tagPolicyBusy,
    aiUsage,
    priceIn,
    priceOut,
    aiBudget,
    aiLocalOnly,
    localModels,
    probingLocalModels,
    probedLocalModels,
    pullingLocalModel,
    textProvider,
    localTextModel,
    textFallback,
    textEndpointInput,
    textModelInput,
    textPriceIn,
    textPriceOut,
    textProviderBusy,
    usageBusy,
    loadDescPolicy,
    onSaveDescPolicy,
    loadTagPolicy,
    onSaveTagPolicy,
    loadAiConfig,
    loadAiUsage,
    onSaveAiPricing,
    onSaveAiBudget,
    onToggleLocalOnly,
    onProbeLocalModels,
    onPullLocalModel,
    onUseLocalText,
    onSelectTextProvider,
    onSaveTextProvider,
    onUseDeepSeekText,
    onToggleTextFallback,
    onClearAiUsage,
    onSaveAiKey,
    onTestAi,
    onClearAiKey,
    onSaveVision,
    onTestVision
  }
}
