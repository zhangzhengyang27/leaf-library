<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import UBadge from '@components/ui/UBadge.vue'
import UButton from '@components/ui/UButton.vue'
import {
  IMAGE_COMPRESS_PRESETS,
  exiftoolSourceLabel,
  isCleanableImageFile,
  isCompressibleImageFile,
  type ImageCompressFormat,
  type ImageCompressOptions,
  type ImageCompressPreset,
  type ImageCompressPresetId,
  type ImageResizeMode,
  type MediaToolRequest
} from '@shared/mediaTools'
import type { Photo } from '@renderer/types/photo'
import { useMediaToolCapabilities, useMediaToolRun, useMediaToolSelection } from '../useMediaTools'
import MediaToolProgressPanel from './MediaToolProgressPanel.vue'
import MediaToolResultSummary from './MediaToolResultSummary.vue'

type ImageToolKind = 'image-compress' | 'image-resize' | 'privacy-clean'

const props = defineProps<{ kind: ImageToolKind }>()
const router = useRouter()

const META: Record<
  ImageToolKind,
  { title: string; description: string; actionLabel: string; emptyHint: string }
> = {
  'image-compress': {
    title: '图片压缩',
    description:
      '基于 Sharp（libvips）重新编码选中图片：可保持原格式或转 WebP / AVIF / JPG，调节质量与最长边，并自动剥离 EXIF 等元数据。',
    actionLabel: '压缩并生成副本',
    emptyHint: '仅支持 JPG / PNG / WebP / AVIF 位图；其它类型会跳过。'
  },
  'image-resize': {
    title: '图片尺寸调整',
    description:
      '按最长边或缩放百分比批量调整选中图片尺寸，保持原格式与宽高比；默认不放大，适合生成网页/移动端尺寸素材。',
    actionLabel: '调整尺寸并生成副本',
    emptyHint: '仅支持 JPG / PNG / WebP / AVIF 位图；其它类型会跳过。'
  },
  'privacy-clean': {
    title: '隐私与元数据清理',
    description:
      '图片优先用 ExifTool 无损剥离 EXIF / GPS / XMP / IPTC（未安装或方向非 1 时回退 Sharp 重编码并烘焙方向）；视频与音频走 FFmpeg 流拷贝丢弃容器元数据与章节，不重编码。原文件保持不动。',
    actionLabel: '清理并生成副本',
    emptyHint: '支持 JPG / PNG / WebP / AVIF / TIFF 图片，以及视频、音频文件。'
  }
}

function isEligible(photo: Photo): boolean {
  if (props.kind === 'privacy-clean') {
    return (
      (photo.kind === 'image' && isCleanableImageFile(photo.fileName)) ||
      photo.kind === 'video' ||
      photo.kind === 'audio'
    )
  }
  return photo.kind === 'image' && isCompressibleImageFile(photo.fileName)
}

const { selectedCount, eligiblePhotos, skippedCount } = useMediaToolSelection(isEligible)
const { activeJob, latestJob, running, stats, execute, cancel } = useMediaToolRun(props.kind)
const { capabilities } = useMediaToolCapabilities()

const meta = computed(() => META[props.kind])
const eligibleIds = computed(() => eligiblePhotos.value.map((photo) => photo.id))

// 图片压缩参数
const compressFormat = ref<ImageCompressFormat>('keep')
const quality = ref(82)
const maxEdge = ref<number | null>(null)
const maxEdgeValue = computed(() =>
  typeof maxEdge.value === 'number' && maxEdge.value > 0 ? Math.round(maxEdge.value) : undefined
)

const activeImagePreset = computed<ImageCompressPresetId | null>(() => {
  const match = IMAGE_COMPRESS_PRESETS.find(
    (preset) =>
      preset.options.format === compressFormat.value &&
      preset.options.quality === quality.value &&
      (preset.options.maxEdge ?? undefined) === maxEdgeValue.value
  )
  return match?.id ?? null
})
const activeImagePresetInfo = computed(
  () => IMAGE_COMPRESS_PRESETS.find((preset) => preset.id === activeImagePreset.value) ?? null
)

function applyImagePreset(preset: ImageCompressPreset): void {
  compressFormat.value = preset.options.format
  quality.value = preset.options.quality
  maxEdge.value = preset.options.maxEdge ?? null
}

// 尺寸调整参数
const resizeMode = ref<ImageResizeMode>('max-edge')
const resizeValue = ref(1920)
const allowUpscale = ref(false)

// 输入校验（与主进程 zod 口径一致，非法时禁用执行并给出提示）
const qualityInvalid = computed(
  () => typeof quality.value !== 'number' || !Number.isFinite(quality.value)
)
const maxEdgeInvalid = computed(
  () =>
    typeof maxEdge.value === 'number' &&
    (!Number.isFinite(maxEdge.value) || maxEdge.value < 16 || maxEdge.value > 20000)
)
const resizeValueInvalid = computed(() => {
  if (typeof resizeValue.value !== 'number' || !Number.isFinite(resizeValue.value)) return true
  if (resizeMode.value === 'max-edge') {
    return resizeValue.value < 16 || resizeValue.value > 20000
  }
  return resizeValue.value < 1 || resizeValue.value > 500
})
const optionsValid = computed(() => {
  if (props.kind === 'image-compress') return !qualityInvalid.value && !maxEdgeInvalid.value
  if (props.kind === 'image-resize') return !resizeValueInvalid.value
  return true
})
const canRun = computed(
  () => eligiblePhotos.value.length > 0 && !running.value && optionsValid.value
)

function goLibrary(): void {
  void router.push('/photos')
}

function goExifToolSettings(): void {
  void router.push({ path: '/settings', query: { tab: 'developer' } })
}

async function runTool(): Promise<void> {
  const ids = eligibleIds.value
  if (ids.length === 0 || !canRun.value) return
  if (props.kind === 'image-compress') {
    const options: ImageCompressOptions = {
      format: compressFormat.value,
      quality: quality.value,
      ...(maxEdgeValue.value !== undefined ? { maxEdge: maxEdgeValue.value } : {})
    }
    const request: MediaToolRequest = { tool: 'image-compress', ids, options }
    await execute(request)
  } else if (props.kind === 'image-resize') {
    const request: MediaToolRequest = {
      tool: 'image-resize',
      ids,
      options: {
        mode: resizeMode.value,
        value: resizeValue.value,
        allowUpscale: allowUpscale.value
      }
    }
    await execute(request)
  } else {
    await execute({ tool: 'privacy-clean', ids })
  }
}
</script>

<template>
  <div class="app-scroll h-full min-h-0 overflow-y-auto bg-surface-0 p-5">
    <section class="max-w-2xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">{{ meta.title }}</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">{{ meta.description }}</p>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UBadge :variant="selectedCount > 0 ? 'brand' : 'neutral'">
          已选 {{ selectedCount }} 项
        </UBadge>
        <UBadge v-if="eligiblePhotos.length > 0" variant="success">
          可处理 {{ eligiblePhotos.length }} 项
        </UBadge>
        <UBadge v-if="skippedCount > 0" variant="warning">{{ skippedCount }} 项将跳过</UBadge>
        <UButton size="sm" variant="ghost" @click="goLibrary">去素材库选择</UButton>
      </div>

      <!-- 图片压缩选项 -->
      <div v-if="kind === 'image-compress'" class="mt-5 space-y-4">
        <div>
          <div class="mb-1.5 flex items-center justify-between">
            <p class="text-xs text-fg-secondary">预设</p>
            <span class="text-[10px] text-fg-muted">{{
              activeImagePreset ? '已选预设' : '自定义参数'
            }}</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="preset in IMAGE_COMPRESS_PRESETS"
              :key="preset.id"
              type="button"
              class="rounded-md border px-3 py-1 text-xs transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
              :class="
                activeImagePreset === preset.id
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              :aria-pressed="activeImagePreset === preset.id"
              :title="preset.summary"
              :data-testid="`image-preset-${preset.id}`"
              @click="applyImagePreset(preset)"
            >
              {{ preset.label }}
            </button>
          </div>
          <p class="mt-1 text-[10px] text-fg-muted">
            {{
              activeImagePresetInfo ? activeImagePresetInfo.summary : '手动调整下方参数即为自定义'
            }}
          </p>
        </div>

        <div>
          <p class="mb-1.5 text-xs text-fg-secondary">目标格式</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="item in [
                ['keep', '保持原格式'],
                ['webp', 'WebP'],
                ['avif', 'AVIF'],
                ['jpg', 'JPG']
              ] as Array<[ImageCompressFormat, string]>"
              :key="item[0]"
              type="button"
              class="rounded-md border px-3 py-1 text-xs transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
              :class="
                compressFormat === item[0]
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              :aria-pressed="compressFormat === item[0]"
              @click="compressFormat = item[0]"
            >
              {{ item[1] }}
            </button>
          </div>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <p class="text-xs text-fg-secondary">质量</p>
            <span class="text-xs text-fg-muted">{{ quality }}</span>
          </div>
          <input
            v-model.number="quality"
            type="range"
            min="1"
            max="100"
            aria-label="压缩质量"
            class="w-full accent-brand-500"
          />
          <p class="mt-1 text-[10px] text-fg-muted">
            保持原格式时 PNG 走无损压缩（忽略质量值），JPG / WebP / AVIF 使用该质量。
          </p>
        </div>

        <div>
          <label class="mb-1.5 block text-xs text-fg-secondary" for="image-compress-max-edge">
            限制最长边（px，留空 = 保持原尺寸，不放大）
          </label>
          <input
            id="image-compress-max-edge"
            v-model.number="maxEdge"
            type="number"
            min="16"
            max="20000"
            placeholder="例如 2560"
            class="h-8 w-44 rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
            :class="
              maxEdgeInvalid
                ? 'border-danger focus:border-danger'
                : 'border-line-default focus:border-brand-500'
            "
          />
          <p v-if="maxEdgeInvalid" class="mt-1 text-[10px] text-danger">
            最长边需在 16–20000 像素之间，或留空保持原尺寸。
          </p>
        </div>
      </div>

      <!-- 图片尺寸调整选项 -->
      <div v-else-if="kind === 'image-resize'" class="mt-5 space-y-4">
        <div>
          <p class="mb-1.5 text-xs text-fg-secondary">缩放方式</p>
          <div class="flex gap-1.5">
            <button
              v-for="item in [
                ['max-edge', '按最长边'],
                ['percent', '按百分比']
              ] as Array<[ImageResizeMode, string]>"
              :key="item[0]"
              type="button"
              class="rounded-md border px-3 py-1 text-xs transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
              :class="
                resizeMode === item[0]
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              :aria-pressed="resizeMode === item[0]"
              @click="resizeMode = item[0]"
            >
              {{ item[1] }}
            </button>
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-xs text-fg-secondary" for="image-resize-value">
            {{ resizeMode === 'max-edge' ? '最长边（像素）' : '缩放百分比（%）' }}
          </label>
          <input
            id="image-resize-value"
            v-model.number="resizeValue"
            type="number"
            :min="resizeMode === 'max-edge' ? 16 : 1"
            :max="resizeMode === 'max-edge' ? 20000 : 500"
            class="h-8 w-44 rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
            :class="
              resizeValueInvalid
                ? 'border-danger focus:border-danger'
                : 'border-line-default focus:border-brand-500'
            "
          />
          <p v-if="resizeValueInvalid" class="mt-1 text-[10px] text-danger">
            {{
              resizeMode === 'max-edge'
                ? '最长边需在 16–20000 像素之间。'
                : '缩放百分比需在 1–500 之间。'
            }}
          </p>
        </div>

        <label
          v-if="resizeMode === 'max-edge'"
          class="flex items-center gap-2 text-xs text-fg-secondary"
        >
          <input v-model="allowUpscale" type="checkbox" class="accent-brand-500" />
          允许放大比目标尺寸更小的图片
        </label>
      </div>

      <!-- 隐私清理说明 -->
      <div v-else class="mt-5 rounded-md border border-line-subtle bg-surface-1 p-3">
        <p class="text-[11px] leading-5 text-fg-secondary">
          处理项：图片（EXIF / GPS / XMP / IPTC / 内嵌缩略图）、视频（容器元数据 / GPS /
          章节）、音频（ID3 等标签）。产物会放到当前资源库 converted/ 并作为新素材入库。
        </p>
        <p
          v-if="capabilities"
          class="mt-2 text-[11px] leading-5"
          :class="capabilities.exiftoolAvailable ? 'text-success' : 'text-fg-tertiary'"
          data-testid="privacy-clean-capability"
        >
          {{
            capabilities.exiftoolAvailable
              ? `无损模式已启用：检测到 ExifTool（${exiftoolSourceLabel(capabilities.exiftoolSource)}），方向正常的图片直接无损剥离元数据（不重编码）。`
              : '未检测到 ExifTool：图片将走 Sharp 重编码清理并烘焙 EXIF 方向（JPEG/WebP 质量 95、AVIF 75）。可在设置中指定路径或一键探测以启用无损模式。'
          }}
        </p>
        <p v-else class="mt-2 text-[11px] leading-5 text-fg-muted">正在检测 ExifTool…</p>
        <p
          v-if="capabilities?.exiftoolPath"
          class="mt-1 truncate text-[11px] text-fg-muted"
          :title="capabilities.exiftoolPath"
        >
          {{ capabilities.exiftoolPath }}
        </p>
        <UButton
          v-if="capabilities"
          size="sm"
          variant="ghost"
          class="mt-2"
          data-testid="privacy-clean-configure-exiftool"
          @click="goExifToolSettings"
        >
          配置 ExifTool
        </UButton>
      </div>

      <div class="mt-5 flex flex-wrap items-center gap-2">
        <UButton variant="primary" :loading="running" :disabled="!canRun" @click="runTool">
          {{
            running
              ? activeJob?.state === 'queued'
                ? '排队中…'
                : activeJob?.cancelling
                  ? '正在取消…'
                  : '处理中…'
              : meta.actionLabel
          }}
        </UButton>
        <span v-if="activeJob" class="text-[11px] text-fg-tertiary">
          任务在后台队列中运行，切换工具页不会中断。
        </span>
      </div>

      <MediaToolProgressPanel :job="activeJob" @cancel="cancel" />

      <p v-if="selectedCount === 0" class="mt-3 text-[11px] leading-5 text-fg-muted">
        该工具作用于素材库中当前选中的素材。先前往素材库（⌘1）选中素材，再回到工具箱执行。{{
          meta.emptyHint
        }}
      </p>
      <p v-else-if="eligiblePhotos.length === 0" class="mt-3 text-[11px] leading-5 text-fg-muted">
        当前选中的素材都不在支持范围内：{{ meta.emptyHint }}
      </p>
      <p v-else class="mt-3 text-[11px] leading-5 text-fg-tertiary">
        将处理 {{ eligiblePhotos.length }} 项；产物作为新素材入库，原文件保持不动。
      </p>

      <!-- 最近一次执行摘要 -->
      <MediaToolResultSummary :stats="stats" :job="latestJob" show-size-saving />
    </section>
  </div>
</template>
