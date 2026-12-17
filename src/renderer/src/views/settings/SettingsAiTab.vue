<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import USwitch from '@components/ui/USwitch.vue'
import UButton from '@components/ui/UButton.vue'
import UBadge from '@components/ui/UBadge.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  aiCfg,
  ocrStatus,
  toggleOcr,
  OCR_LANGUAGE_OPTIONS,
  toggleOcrLanguage,
  changeOcrMinConfidence,
  ocrBusy,
  runOcrAll,
  docTextStatus,
  toggleDocText,
  docTextBusy,
  runDocTextAll,
  vecStatus,
  vecMb,
  vecBusy,
  downloadVectorModel,
  startIndex,
  clearVectors,
  removeVectorModel,
  cancelIndex,
  loadVectorStatus,
  textProvider,
  onSelectTextProvider,
  textEndpointInput,
  textModelInput,
  textPriceIn,
  textPriceOut,
  textProviderBusy,
  onSaveTextProvider,
  aiKeyInput,
  aiBusy,
  onSaveAiKey,
  onClearAiKey,
  onTestAi,
  aiTest,
  descPolicy,
  descPolicyBusy,
  onSaveDescPolicy,
  tagBlacklistText,
  tagSynonymsText,
  tagMinConfidence,
  tagMaxPerPhoto,
  tagPolicyBusy,
  onSaveTagPolicy,
  visionEnabledInput,
  autoVisionInput,
  visionModelInput,
  visionEndpointInput,
  visionBusy,
  onSaveVision,
  onTestVision,
  visionTest,
  aiUsage,
  aiLocalOnly,
  onToggleLocalOnly,
  onUseDeepSeekText,
  textFallback,
  onToggleTextFallback,
  probingLocalModels,
  onProbeLocalModels,
  localModels,
  pullingLocalModel,
  onPullLocalModel,
  onUseLocalText,
  probedLocalModels,
  aiBudget,
  usageBusy,
  onSaveAiBudget,
  priceIn,
  priceOut,
  onSaveAiPricing,
  loadAiUsage,
  onClearAiUsage
} = toRefs(props.ctx)
</script>

<template>
  <!-- E-01/E-03：一页看清三条任务链各自走哪个模型 -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">任务路由</h3>
    <div class="mt-2 grid gap-1.5 text-[11px] text-fg-tertiary sm:grid-cols-3">
      <div class="rounded-md bg-surface-0 px-2 py-1.5">
        <span class="text-fg-secondary">文本</span>
        <span class="ml-1">
          {{ aiCfg?.text.label ?? 'DeepSeek' }} ·
          {{ aiCfg?.text.model ?? 'deepseek-chat' }}
        </span>
      </div>
      <div class="rounded-md bg-surface-0 px-2 py-1.5">
        <span class="text-fg-secondary">视觉</span>
        <span class="ml-1">
          {{ aiCfg?.vision.enabled ? aiCfg.vision.model || '未填模型' : '未启用' }}
        </span>
      </div>
      <div class="rounded-md bg-surface-0 px-2 py-1.5">
        <span class="text-fg-secondary">嵌入</span>
        <span class="ml-1">本地 CLIP · 512 维</span>
      </div>
    </div>
    <p class="mt-2 text-[10px] leading-4 text-fg-muted">
      三条链各自独立：切换文本模型不会影响视觉打标与向量索引；视觉端点留空时走 DeepSeek 主端点。
    </p>
  </section>
  <!-- F12：文字识别（OCR） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">文字识别（OCR）</h3>
      <USwitch
        size="sm"
        :model-value="ocrStatus?.enabled ?? false"
        aria-label="文字识别"
        @update:model-value="toggleOcr"
      />
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      开启后自动识别图片中的文字（首次使用需下载语言包），识别完成后可直接按图片内文字搜索，检查器中可查看与复制。语言包越多、首次下载越久。
    </p>
    <div v-if="ocrStatus?.enabled" class="mt-3">
      <div class="mb-1 text-[10px] text-fg-muted">识别语言</div>
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="lang in OCR_LANGUAGE_OPTIONS"
          :key="lang.id"
          type="button"
          class="rounded-full border px-2 py-0.5 text-[10px] transition"
          :class="
            ocrStatus.languages.includes(lang.id)
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line-subtle text-fg-secondary hover:border-line'
          "
          :aria-pressed="ocrStatus.languages.includes(lang.id)"
          @click="toggleOcrLanguage(lang.id)"
        >
          {{ lang.label }}
        </button>
      </div>
      <label class="mt-2 flex items-center gap-2 text-[10px] text-fg-muted">
        低置信提示阈值
        <select
          class="rounded border border-line-subtle bg-surface-1 px-1.5 py-0.5 text-[10px] text-fg-secondary"
          :value="ocrStatus.minConfidence"
          @change="changeOcrMinConfidence"
        >
          <option :value="0">不提示</option>
          <option :value="40">40%</option>
          <option :value="60">60%</option>
          <option :value="80">80%</option>
        </select>
        <span>低于阈值时检查器标“建议核对”</span>
      </label>
    </div>
    <div
      v-if="ocrStatus?.enabled"
      class="mt-3 flex items-center gap-2 text-[11px] text-fg-secondary"
    >
      <span>待识别 {{ ocrStatus.pendingTotal }} 张</span>
      <UButton size="sm" variant="secondary" :loading="ocrBusy" @click="runOcrAll">
        识别全部缺失
      </UButton>
    </div>
  </section>
  <!-- 文档正文抽取：与 OCR 同一套队列语义（后台低优先级、缺失可批量补） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">文档正文抽取</h3>
      <USwitch
        size="sm"
        :model-value="docTextStatus?.enabled ?? false"
        aria-label="文档正文抽取"
        @update:model-value="toggleDocText"
      />
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      开启后自动抽取 docx / xlsx / pptx / odf / rtf / epub / pdf 以及 txt / md / csv
      等文本类素材的正文，抽取后可直接按文档内容搜索（旧版 .doc / .xls / .ppt
      不支持，需要外部转换器）。
    </p>
    <div
      v-if="docTextStatus?.enabled"
      class="mt-3 flex items-center gap-2 text-[11px] text-fg-secondary"
    >
      <span>待抽取 {{ docTextStatus.pendingTotal }} 个</span>
      <UButton size="sm" variant="secondary" :loading="docTextBusy" @click="runDocTextAll">
        抽取全部缺失
      </UButton>
    </div>
  </section>

  <!-- G1：图文向量档（中文文搜图 + 找相似第二档） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">图文向量检索（中文文搜图 + 视觉相似）</h3>
      <UBadge v-if="vecStatus?.ready" variant="success">
        模型就绪 · 已索引 {{ vecStatus.indexed }}
      </UBadge>
      <UBadge v-else-if="vecStatus?.installed" variant="warning">模型未通过自检</UBadge>
      <UBadge v-else variant="neutral">未下载模型</UBadge>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      在素材本机跑一个中文图文模型（Chinese-CLIP ViT-B/16，约
      {{ vecMb(vecStatus?.approxBytes ?? 0) }}
      MB，首次需要联网下载；推理全程本地，不上传任何图片）。建好索引后多出两档：
    </p>
    <ul class="mt-1 space-y-0.5 text-[11px] leading-5 text-fg-tertiary">
      <li>
        · 搜索框开
        <span class="text-fg-secondary">AI 语义</span>
        就能用中文按画面内容搜图（「红色日落的海边」），可与文件夹/标签/维度筛选组合
      </li>
      <li>
        · 「找相似」在 pHash 之外多一档：pHash 只认近乎同一张的图，
        这一档认改过一版、换过封面、构图相似的那类
      </li>
    </ul>
    <p class="mt-1 text-[11px] leading-5 text-fg-tertiary">
      实测口径（48 张真图池）：中文查询 top-1 命中 18/18；「池子里确实没有」的查询最高分 低于阈值
      {{ (vecStatus?.minScore?.text ?? 0.4).toFixed(2) }}
      时宁可返回空结果，也不给一张不相干的图充数。
    </p>

    <div class="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-fg-secondary">
      <template v-if="!vecStatus">
        <span>读不到向量服务状态（主进程未就绪？）</span>
      </template>
      <template v-else>
        <button
          v-if="!vecStatus.ready"
          type="button"
          class="rounded bg-brand-500 px-2 py-1 text-[11px] text-white disabled:opacity-50"
          :disabled="vecBusy === 'download'"
          @click="downloadVectorModel"
        >
          {{ vecBusy === 'download' ? '下载中…' : '下载模型' }}
        </button>
        <template v-else>
          <UButton
            size="sm"
            variant="secondary"
            :loading="vecBusy === 'index'"
            :disabled="vecStatus.pending === 0"
            @click="startIndex(false)"
          >
            补齐缺失（{{ vecStatus.pending }}）
          </UButton>
          <UButton size="sm" variant="ghost" @click="startIndex(true)">全量重建</UButton>
          <UButton size="sm" variant="ghost" @click="clearVectors"> 清空向量 </UButton>
          <UButton size="sm" variant="ghost" @click="removeVectorModel"> 删除模型 </UButton>
        </template>
        <UButton v-if="vecBusy === 'index'" size="sm" variant="ghost" @click="cancelIndex">
          取消
        </UButton>
        <span v-if="vecStatus.progress">
          进度 {{ vecStatus.progress.done }}/{{ vecStatus.progress.total }}
          <template v-if="vecStatus.progress.failed > 0">
            · 失败 {{ vecStatus.progress.failed }}
          </template>
        </span>
        <span v-else>模型文件 {{ vecMb(vecStatus.bytesOnDisk) }} MB</span>
        <button
          type="button"
          class="text-[11px] text-fg-muted underline disabled:opacity-0"
          :disabled="!vecStatus.lastError"
          :title="vecStatus.lastError ?? ''"
          @click="loadVectorStatus"
        >
          {{ vecStatus.lastError ? `上次失败：${vecStatus.lastError}` : '' }}
        </button>
      </template>
    </div>
  </section>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">文本模型（Provider registry）</h3>
      <UBadge v-if="aiCfg?.text.keyConfigured" variant="success">
        已配置 {{ aiCfg.text.keyHint }}
      </UBadge>
      <UBadge v-else variant="neutral">未配置</UBadge>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      只处理文字：给「有正文或 OCR 文字」的素材生成摘要与标签建议，结果由你确认后写入。 DeepSeek /
      OpenAI 走云端 Key，Ollama / LM Studio 走本机端点；Key
      经系统密钥环加密存本机，界面拿不到明文。每个 provider 单独保存端点、模型、单价与 Key。
    </p>
    <div class="mt-3 flex flex-wrap gap-1.5">
      <button
        v-for="p in aiCfg?.textProviders ?? []"
        :key="p.provider"
        type="button"
        class="rounded-md border px-2 py-1 text-[11px] transition-colors"
        :class="
          textProvider === p.provider
            ? 'border-brand-500 bg-brand-500/10 text-brand-600'
            : 'border-line-default bg-surface-0 text-fg-secondary hover:border-brand-300'
        "
        @click="onSelectTextProvider(p.provider)"
      >
        {{ p.label }}
        <span v-if="p.keyConfigured && p.requiresKey" class="ml-0.5">✓</span>
      </button>
    </div>
    <div class="mt-3 grid gap-2 md:grid-cols-2">
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">端点（OpenAI 兼容）</span>
        <input
          v-model="textEndpointInput"
          type="text"
          autocomplete="off"
          class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">模型名</span>
        <input
          v-model="textModelInput"
          type="text"
          autocomplete="off"
          class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">输入价 ¥/百万 token</span>
        <input
          v-model.number="textPriceIn"
          type="number"
          min="0"
          step="0.01"
          class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">输出价 ¥/百万 token</span>
        <input
          v-model.number="textPriceOut"
          type="number"
          min="0"
          step="0.01"
          class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
    </div>
    <div class="mt-2 flex items-center gap-2">
      <UButton size="sm" :loading="textProviderBusy" @click="onSaveTextProvider"
        >保存 provider 配置</UButton
      >
      <span class="text-[10px] text-fg-tertiary">
        {{ aiCfg?.text.requiresKey ? '云端 Key 与端点可分别配置' : '本地 provider 不需要 API Key' }}
      </span>
    </div>
    <div v-if="aiCfg?.text.requiresKey" class="mt-3 flex items-center gap-2">
      <input
        v-model="aiKeyInput"
        type="password"
        :placeholder="`${aiCfg?.text.label ?? 'Provider'} API Key`"
        autocomplete="off"
        class="h-8 min-w-0 flex-1 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
      />
      <UButton size="sm" :loading="aiBusy" :disabled="!aiKeyInput.trim()" @click="onSaveAiKey"
        >保存 Key</UButton
      >
      <UButton v-if="aiCfg?.text.keyConfigured" size="sm" variant="ghost" @click="onClearAiKey"
        >清除</UButton
      >
    </div>
    <div class="mt-2 flex items-center gap-2">
      <UButton
        size="sm"
        variant="secondary"
        :loading="aiBusy"
        :disabled="!aiCfg?.configured"
        @click="onTestAi"
        >测试连接</UButton
      >
      <span v-if="aiTest" class="min-w-0 flex-1 truncate text-[11px] text-fg-tertiary">
        {{ aiTest }}
      </span>
    </div>
  </section>

  <!-- E-12：AI 生成描述写入策略 -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">AI 描述写入策略</h3>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      控制「AI 摘要与标签」生成的描述如何落库；标签始终按同名复用追加，不受此设置影响。
    </p>
    <div class="mt-3 flex items-center gap-2">
      <select
        v-model="descPolicy"
        :disabled="descPolicyBusy"
        class="h-8 min-w-0 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        @change="onSaveDescPolicy"
      >
        <option value="empty-only">仅空描述时填入（默认）</option>
        <option value="overwrite">覆盖已有描述</option>
        <option value="append">追加到已有描述后</option>
        <option value="keep">保留描述，不写入</option>
      </select>
    </div>
  </section>

  <!-- E-11：AI 标签归一化/同义/黑名单 -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">AI 标签净化</h3>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      模型返回的标签会先做 NFC/空白归一化、大小写去重，再按下面的黑名单、同义词、
      置信度与每张上限筛选后写入；只影响新生成的标签，不改已有标签。
    </p>
    <div class="mt-3 grid gap-3 md:grid-cols-2">
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">黑名单（每行/逗号分隔）</span>
        <textarea
          v-model="tagBlacklistText"
          rows="3"
          placeholder="logo&#10;水印&#10;无关"
          class="w-full rounded-md border border-line-default bg-surface-0 px-2 py-1.5 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">
          同义词（一行一条「旧名=保留名」）
        </span>
        <textarea
          v-model="tagSynonymsText"
          rows="3"
          placeholder="猫咪=猫&#10;cat=猫"
          class="w-full rounded-md border border-line-default bg-surface-0 px-2 py-1.5 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
    </div>
    <div class="mt-3 flex flex-wrap items-end gap-4">
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">最低置信度（0–1）</span>
        <input
          v-model.number="tagMinConfidence"
          type="number"
          min="0"
          max="1"
          step="0.05"
          class="h-8 w-28 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11px] text-fg-secondary">每张最多标签数</span>
        <input
          v-model.number="tagMaxPerPhoto"
          type="number"
          min="1"
          max="20"
          step="1"
          class="h-8 w-24 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
        />
      </label>
      <button
        type="button"
        class="h-8 rounded-md bg-brand-500 px-3 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
        :disabled="tagPolicyBusy"
        @click="onSaveTagPolicy"
      >
        {{ tagPolicyBusy ? '保存中…' : '保存标签策略' }}
      </button>
    </div>
    <p class="mt-2 text-[10px] leading-4 text-fg-tertiary">
      模型未返回置信度时按 1 处理；旧模型返回字符串数组仍兼容。置信度过滤只在模型
      返回对象标签时生效。
    </p>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">视觉打标</h3>
      <UBadge v-if="aiCfg?.vision.configured" variant="success">已配置</UBadge>
      <UBadge v-else variant="neutral">未配置</UBadge>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      让模型看图生成摘要与标签（右键「AI 摘要与标签」）。DeepSeek 4.1
      起官方模型支持视觉，默认模型名已填好，沿用上方同一把 API Key 开箱即用；用托管平台（如
      SiliconFlow 跑开源 VL 权重）时改模型名/ 端点即可。图片只以库内缩略图出库（重编码 ≤768px /
      200KB），原图不出库。
    </p>
    <div class="mt-3 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
      <span class="text-xs text-fg-secondary">启用</span>
      <div class="flex items-center gap-2">
        <USwitch v-model="visionEnabledInput" />
        <span class="text-[11px] text-fg-tertiary">开启后位图素材出现看图打标入口</span>
      </div>
    </div>
    <div class="mt-1 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
      <span class="text-xs text-fg-secondary">入库自动</span>
      <div class="flex items-center gap-2">
        <USwitch v-model="autoVisionInput" :disabled="!visionEnabledInput" />
        <span class="text-[11px] text-fg-tertiary">
          新导入的位图完成后自动打标；每张 1 次视觉调用，按模型实际 token 计费
        </span>
      </div>
    </div>
    <p class="col-start-2 text-[11px] leading-relaxed text-fg-tertiary">
      默认关闭，开启前建议先用小批量手动试跑；关闭视觉档会同时关闭自动打标。
    </p>
    <div class="mt-1 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
      <span class="text-xs text-fg-secondary">模型名</span>
      <input
        v-model="visionModelInput"
        type="text"
        placeholder="默认 deepseek-4.1（留空 = 未配置视觉）"
        autocomplete="off"
        class="h-8 min-w-0 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
      />
    </div>
    <div class="mt-1 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
      <span class="text-xs text-fg-secondary">端点</span>
      <input
        v-model="visionEndpointInput"
        type="text"
        placeholder="留空用 DeepSeek 主端点；托管平台填 base URL（如 https://api.siliconflow.cn/v1）"
        autocomplete="off"
        class="h-8 min-w-0 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
      />
    </div>
    <p class="col-start-2 text-[11px] leading-relaxed text-fg-tertiary">
      非 localhost 端点必须使用 HTTPS；http 仅允许 127.0.0.1 / localhost / [::1]（本机 Ollama、LM
      Studio 等）。
    </p>
    <div class="mt-2 flex items-center gap-2">
      <UButton size="sm" :loading="visionBusy" @click="onSaveVision">保存</UButton>
      <UButton
        size="sm"
        variant="secondary"
        :loading="visionBusy"
        :disabled="!aiCfg?.vision.configured"
        @click="onTestVision"
        >测试连接</UButton
      >
      <span v-if="visionTest" class="min-w-0 flex-1 truncate text-[11px] text-fg-tertiary">
        {{ visionTest }}
      </span>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">调用统计</h3>
      <UBadge variant="neutral">{{ aiUsage?.calls ?? 0 }} 次</UBadge>
      <UBadge v-if="aiUsage?.failures" variant="warning"> 失败 {{ aiUsage.failures }} </UBadge>
      <UBadge v-if="aiUsage?.budgetExceeded" variant="warning">预算已用完</UBadge>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      按库记录最近 1,000 次文本/视觉调用（只记 token、耗时、成功与否，不记正文和路径）。
      填入模型单价后估算金额；单价因厂商/模型而异，请以账单为准。
    </p>
    <div class="mt-3 grid grid-cols-4 gap-2 text-center">
      <div class="rounded-md bg-surface-0 px-2 py-2">
        <div class="text-sm font-medium text-fg-primary">
          {{ aiUsage?.promptTokens ?? 0 }}
        </div>
        <div class="text-[10px] text-fg-tertiary">输入 token</div>
      </div>
      <div class="rounded-md bg-surface-0 px-2 py-2">
        <div class="text-sm font-medium text-fg-primary">
          {{ aiUsage?.completionTokens ?? 0 }}
        </div>
        <div class="text-[10px] text-fg-tertiary">输出 token</div>
      </div>
      <div class="rounded-md bg-surface-0 px-2 py-2">
        <div class="text-sm font-medium text-fg-primary">{{ aiUsage?.avgLatencyMs ?? 0 }}ms</div>
        <div class="text-[10px] text-fg-tertiary">平均延迟</div>
      </div>
      <div class="rounded-md bg-surface-0 px-2 py-2">
        <div class="text-sm font-medium text-fg-primary">
          ¥{{ (aiUsage?.estimatedCost ?? 0).toFixed(4) }}
        </div>
        <div class="text-[10px] text-fg-tertiary">估算成本</div>
      </div>
    </div>
    <div class="mt-2 grid grid-cols-2 gap-2">
      <div
        class="flex items-center justify-between rounded-md bg-surface-0 px-2 py-1.5 text-[11px]"
      >
        <span class="text-fg-secondary">文本任务</span>
        <span class="text-fg-tertiary">
          {{ aiUsage?.byTask?.text.calls ?? 0 }} 次 · ¥{{
            (aiUsage?.byTask?.text.estimatedCost ?? 0).toFixed(4)
          }}
        </span>
      </div>
      <div
        class="flex items-center justify-between rounded-md bg-surface-0 px-2 py-1.5 text-[11px]"
      >
        <span class="text-fg-secondary">视觉任务</span>
        <span class="text-fg-tertiary">
          {{ aiUsage?.byTask?.vision.calls ?? 0 }} 次 · ¥{{
            (aiUsage?.byTask?.vision.estimatedCost ?? 0).toFixed(4)
          }}
        </span>
      </div>
    </div>
    <div v-if="aiUsage?.byModel?.length" class="mt-2 flex flex-wrap gap-1.5">
      <span
        v-for="m in aiUsage.byModel"
        :key="m.model"
        class="rounded bg-surface-0 px-2 py-0.5 text-[10px] text-fg-tertiary"
      >
        {{ m.model }} · {{ m.calls }} 次 · ¥{{ m.estimatedCost.toFixed(4) }}
      </span>
    </div>
    <div class="mt-3 flex items-center justify-between gap-3 rounded-md bg-surface-0 px-3 py-2">
      <div>
        <div class="text-[11px] font-medium text-fg-primary">仅本地处理</div>
        <div class="text-[10px] text-fg-tertiary">
          开启后停用所有远程文本/视觉请求；OCR、向量索引等本机能力不受影响
        </div>
      </div>
      <USwitch v-model="aiLocalOnly" @update:model-value="onToggleLocalOnly" />
    </div>
    <div class="mt-3 rounded-md bg-surface-0 px-3 py-2">
      <div class="flex items-center justify-between gap-2">
        <div>
          <div class="text-[11px] font-medium text-fg-primary">本地模型检测</div>
          <div class="text-[10px] text-fg-tertiary">
            探测 Ollama / LM Studio / llama.cpp；可填入视觉 endpoint，或把文本任务切到本地
          </div>
          <div class="mt-1 text-[10px] text-fg-tertiary">
            当前文本模型：{{ aiCfg?.text.label ?? 'DeepSeek' }} ·
            {{ aiCfg?.text.model ?? 'deepseek-chat' }}
            <button
              v-if="aiCfg?.text.kind === 'local'"
              type="button"
              class="ml-1 text-brand-600 hover:underline"
              @click="onUseDeepSeekText"
            >
              切回 DeepSeek
            </button>
          </div>
          <label
            v-if="textProvider !== 'deepseek'"
            class="mt-1 flex items-center gap-1.5 text-[10px] text-fg-tertiary"
          >
            <input
              type="checkbox"
              :checked="textFallback"
              @change="onToggleTextFallback(($event.target as HTMLInputElement).checked)"
            />
            本地失败时回退 DeepSeek（会产生远程费用）
          </label>
        </div>
        <UButton size="sm" :loading="probingLocalModels" @click="onProbeLocalModels">
          检测
        </UButton>
      </div>
      <div v-if="localModels.some((p) => p.available)" class="mt-2 space-y-1">
        <div
          v-for="p in localModels.filter((x) => x.available)"
          :key="p.id"
          class="flex items-center justify-between gap-2 rounded bg-surface-1 px-2 py-1 text-[10px]"
        >
          <span class="text-fg-secondary">
            {{ p.name }} ·
            {{ p.models.length ? p.models.slice(0, 3).join('、') : '无模型' }}
          </span>
          <span class="flex shrink-0 items-center gap-2">
            <button
              v-if="p.id === 'ollama'"
              type="button"
              class="text-brand-600 hover:underline disabled:opacity-50"
              :disabled="pullingLocalModel"
              @click="onPullLocalModel"
            >
              {{ pullingLocalModel ? '拉取中…' : '拉取推荐模型' }}
            </button>
            <button
              type="button"
              class="text-brand-600 hover:underline"
              @click="visionEndpointInput = p.endpoint"
            >
              填入视觉 endpoint
            </button>
            <button
              v-if="p.models.length"
              type="button"
              class="text-brand-600 hover:underline"
              @click="onUseLocalText(p)"
            >
              设为文本模型
            </button>
          </span>
        </div>
      </div>
      <div
        v-else-if="probedLocalModels && !probingLocalModels"
        class="mt-2 text-[10px] text-fg-tertiary"
      >
        未检测到本地服务；启动后再点“检测”。
      </div>
    </div>
    <p class="mt-2 text-[10px] leading-4 text-fg-tertiary">
      数据去向：文本与视觉请求只发往你在本页配置的 endpoint；向量索引在本地 CLIP
      模型完成，不上传图片。
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-fg-tertiary">
      <span>预算上限 ¥</span>
      <input
        v-model.number="aiBudget"
        type="number"
        min="0"
        step="1"
        class="h-7 w-24 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
      />
      <UButton size="sm" :loading="usageBusy" @click="onSaveAiBudget">保存预算</UButton>
      <span>0 = 不限额；达到上限后 AI 调用会被拦下</span>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-fg-tertiary">
      <span>输入价 ¥/百万 token</span>
      <input
        v-model.number="priceIn"
        type="number"
        min="0"
        step="0.01"
        class="h-7 w-20 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
      />
      <span>输出价 ¥/百万 token</span>
      <input
        v-model.number="priceOut"
        type="number"
        min="0"
        step="0.01"
        class="h-7 w-20 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
      />
      <UButton size="sm" :loading="usageBusy" @click="onSaveAiPricing">保存单价</UButton>
      <UButton size="sm" variant="secondary" :loading="usageBusy" @click="loadAiUsage"
        >刷新</UButton
      >
      <UButton size="sm" variant="secondary" :loading="usageBusy" @click="onClearAiUsage"
        >清空记录</UButton
      >
    </div>
    <div v-if="aiUsage?.recent.length" class="mt-3 flex flex-col gap-1">
      <div
        v-for="e in aiUsage.recent.slice(0, 8)"
        :key="e.at"
        class="flex items-center gap-2 rounded-md bg-surface-0 px-2 py-1 text-[11px]"
      >
        <span class="w-12 shrink-0 text-fg-tertiary">
          {{ e.task === 'vision' ? '视觉' : '文本' }}
        </span>
        <span class="min-w-0 flex-1 truncate text-fg-secondary">{{ e.model }}</span>
        <span class="shrink-0 text-fg-tertiary">{{ e.prompt }}/{{ e.completion }} tok</span>
        <span class="w-14 shrink-0 text-right text-fg-tertiary">{{ e.durationMs }}ms</span>
        <span :class="e.ok ? 'text-success-600' : 'text-danger-600'">
          {{ e.ok ? '成功' : '失败' }}
        </span>
      </div>
    </div>
    <p v-else class="mt-3 text-[11px] text-fg-tertiary">还没有调用记录。</p>
  </section>
</template>
