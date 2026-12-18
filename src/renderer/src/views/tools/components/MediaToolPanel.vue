<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import UBadge from '@components/ui/UBadge.vue'
import UButton from '@components/ui/UButton.vue'
import {
  EXTRACT_AUDIO_FORMATS,
  TRANSCODE_AUDIO_FORMATS,
  formatByteSize,
  parseMediaTimeToSeconds,
  type AudioFormat,
  type AudioTranscodeOptions,
  type VideoCompressCodec
} from '@shared/mediaTools'
import type { Photo } from '@renderer/types/photo'
import { useMediaToolRun, useMediaToolSelection } from '../useMediaTools'

type MediaToolKind =
  'video-compress' | 'audio-convert' | 'extract-audio' | 'extract-frame' | 'video-to-gif'

const props = defineProps<{ kind: MediaToolKind }>()
const router = useRouter()

const META: Record<
  MediaToolKind,
  { title: string; description: string; actionLabel: string; emptyHint: string }
> = {
  'video-compress': {
    title: '视频压缩',
    description:
      '用 FFmpeg 重编码选中视频：支持 H.264（MP4，兼容性最好）、H.265（MP4，体积更小）与 VP9（WebM，开源编码）。CRF 越大体积越小、画质越低。',
    actionLabel: '压缩并生成副本',
    emptyHint: '仅支持素材库中识别为视频的文件。'
  },
  'audio-convert': {
    title: '音频转码',
    description:
      '用 FFmpeg 将选中音频转为 MP3 / M4A(AAC) / FLAC / WAV / OGG(Opus)。有损格式可调码率，FLAC / WAV 为无损输出。',
    actionLabel: '转码并生成副本',
    emptyHint: '仅支持素材库中识别为音频的文件。'
  },
  'extract-audio': {
    title: '视频提取音频',
    description:
      '从选中视频中提取音轨并转码为 MP3 / M4A / WAV，产物作为新音频素材入库，原视频保持不动。',
    actionLabel: '提取音频',
    emptyHint: '仅支持素材库中识别为视频的文件。'
  },
  'extract-frame': {
    title: '视频截帧',
    description: '在指定时间点从选中视频截取一帧并输出为 PNG 或 JPG 图片，产物作为新图片素材入库。',
    actionLabel: '截取画面',
    emptyHint: '仅支持素材库中识别为视频的文件。'
  },
  'video-to-gif': {
    title: '视频转 GIF',
    description:
      '截取视频中的一段（最长 60 秒）并转换为 GIF 动图；建议先用较低帧率与较小宽度控制体积。',
    actionLabel: '生成 GIF',
    emptyHint: '仅支持素材库中识别为视频的文件。'
  }
}

function isEligible(photo: Photo): boolean {
  if (props.kind === 'audio-convert') return photo.kind === 'audio'
  return photo.kind === 'video'
}

const { selectedCount, eligiblePhotos, skippedCount } = useMediaToolSelection(isEligible)
const { running, stats, execute } = useMediaToolRun()

const meta = computed(() => META[props.kind])
const eligibleIds = computed(() => eligiblePhotos.value.map((photo) => photo.id))

// 视频压缩
const videoCodec = ref<VideoCompressCodec>('h264')
const crf = ref(23)
const maxHeight = ref<number | null>(null)
const maxHeightValue = computed(() =>
  typeof maxHeight.value === 'number' && maxHeight.value > 0 ? Math.round(maxHeight.value) : null
)
const maxHeightInvalid = computed(
  () =>
    typeof maxHeight.value === 'number' &&
    (!Number.isFinite(maxHeight.value) || maxHeight.value < 120 || maxHeight.value > 4320)
)

// 音频转码 / 提取
const audioFormat = ref<AudioFormat>('mp3')
const bitrateKbps = ref(192)
const isLosslessFormat = computed(() => audioFormat.value === 'flac' || audioFormat.value === 'wav')
const audioFormats = computed<AudioFormat[]>(() =>
  props.kind === 'audio-convert' ? TRANSCODE_AUDIO_FORMATS : EXTRACT_AUDIO_FORMATS
)
const bitrateInvalid = computed(
  () =>
    !isLosslessFormat.value &&
    (typeof bitrateKbps.value !== 'number' ||
      !Number.isFinite(bitrateKbps.value) ||
      bitrateKbps.value < 32 ||
      bitrateKbps.value > 512)
)
watch(
  () => props.kind,
  () => {
    if (!audioFormats.value.includes(audioFormat.value)) audioFormat.value = audioFormats.value[0]
  },
  { immediate: true }
)

// 视频截帧
const frameTimeInput = ref('0')
const frameFormat = ref<'png' | 'jpg'>('jpg')
const frameTimeSeconds = computed(() => parseMediaTimeToSeconds(frameTimeInput.value))
const frameTimeInvalid = computed(() => frameTimeSeconds.value === null)

// 视频转 GIF
const gifFps = ref(10)
const gifWidth = ref(480)
const gifStartInput = ref('0')
const gifDuration = ref(5)
const gifStartSeconds = computed(() => parseMediaTimeToSeconds(gifStartInput.value))
const gifStartInvalid = computed(() => gifStartSeconds.value === null)
const gifDurationInvalid = computed(
  () => !Number.isFinite(gifDuration.value) || gifDuration.value < 0.2 || gifDuration.value > 60
)
const gifWidthInvalid = computed(
  () =>
    typeof gifWidth.value !== 'number' ||
    !Number.isFinite(gifWidth.value) ||
    gifWidth.value < 120 ||
    gifWidth.value > 1280
)
const gifFpsInvalid = computed(
  () =>
    typeof gifFps.value !== 'number' ||
    !Number.isFinite(gifFps.value) ||
    gifFps.value < 1 ||
    gifFps.value > 30
)

const optionsValid = computed(() => {
  if (props.kind === 'video-compress') return !maxHeightInvalid.value
  if (props.kind === 'audio-convert' || props.kind === 'extract-audio') {
    return !bitrateInvalid.value
  }
  if (props.kind === 'extract-frame') return !frameTimeInvalid.value
  if (props.kind === 'video-to-gif') {
    return (
      !gifStartInvalid.value &&
      !gifDurationInvalid.value &&
      !gifWidthInvalid.value &&
      !gifFpsInvalid.value
    )
  }
  return true
})

const canRun = computed(
  () => eligiblePhotos.value.length > 0 && !running.value && optionsValid.value
)

function goLibrary(): void {
  void router.push('/photos')
}

function audioOptions(): AudioTranscodeOptions {
  return {
    format: audioFormat.value,
    bitrateKbps: isLosslessFormat.value ? undefined : bitrateKbps.value
  }
}

async function runTool(): Promise<void> {
  if (!canRun.value) return
  const ids = eligibleIds.value
  if (props.kind === 'video-compress') {
    await execute(() =>
      window.api.mediaTools.compressVideos(ids, {
        codec: videoCodec.value,
        crf: crf.value,
        maxHeight: maxHeightValue.value
      })
    )
  } else if (props.kind === 'audio-convert') {
    await execute(() => window.api.mediaTools.transcodeAudio(ids, audioOptions()))
  } else if (props.kind === 'extract-audio') {
    await execute(() => window.api.mediaTools.extractAudioFromVideos(ids, audioOptions()))
  } else if (props.kind === 'extract-frame') {
    const timeSeconds = frameTimeSeconds.value
    if (timeSeconds === null) return
    await execute(() =>
      window.api.mediaTools.extractVideoFrames(ids, { timeSeconds, format: frameFormat.value })
    )
  } else {
    const startSeconds = gifStartSeconds.value
    if (startSeconds === null) return
    await execute(() =>
      window.api.mediaTools.convertVideosToGif(ids, {
        fps: gifFps.value,
        width: gifWidth.value,
        startSeconds,
        durationSeconds: gifDuration.value
      })
    )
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

      <!-- 视频压缩选项 -->
      <div v-if="kind === 'video-compress'" class="mt-5 space-y-4">
        <div>
          <p class="mb-1.5 text-xs text-fg-secondary">视频编码</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="item in [
                ['h264', 'H.264 / MP4'],
                ['hevc', 'H.265 / MP4'],
                ['vp9', 'VP9 / WebM']
              ] as Array<[VideoCompressCodec, string]>"
              :key="item[0]"
              type="button"
              class="rounded-md border px-3 py-1 text-xs transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
              :class="
                videoCodec === item[0]
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              :aria-pressed="videoCodec === item[0]"
              @click="videoCodec = item[0]"
            >
              {{ item[1] }}
            </button>
          </div>
          <p class="mt-1 text-[10px] text-fg-muted">
            H.265 与 VP9 体积更小，但部分播放器/旧设备兼容性不如 H.264。
          </p>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <p class="text-xs text-fg-secondary">CRF 质量</p>
            <span class="text-xs text-fg-muted">{{ crf }}</span>
          </div>
          <input
            v-model.number="crf"
            type="range"
            min="18"
            max="32"
            aria-label="视频 CRF 质量"
            class="w-full accent-brand-500"
          />
          <p class="mt-1 text-[10px] text-fg-muted">
            18 = 高画质大体积，23 = 均衡，32 = 高压缩小体积。
          </p>
        </div>

        <div>
          <label class="mb-1.5 block text-xs text-fg-secondary" for="video-compress-max-height">
            最大高度（px，留空 = 保持原尺寸，不放大）
          </label>
          <input
            id="video-compress-max-height"
            v-model.number="maxHeight"
            type="number"
            min="120"
            max="4320"
            placeholder="例如 1080"
            class="h-8 w-44 rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
            :class="
              maxHeightInvalid
                ? 'border-danger focus:border-danger'
                : 'border-line-default focus:border-brand-500'
            "
          />
          <p v-if="maxHeightInvalid" class="mt-1 text-[10px] text-danger">
            最大高度需在 120–4320 像素之间，或留空保持原尺寸。
          </p>
        </div>
      </div>

      <!-- 音频转码 / 提取音频选项 -->
      <div v-else-if="kind === 'audio-convert' || kind === 'extract-audio'" class="mt-5 space-y-4">
        <div>
          <p class="mb-1.5 text-xs text-fg-secondary">输出格式</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="fmt in audioFormats"
              :key="fmt"
              type="button"
              class="rounded-md border px-3 py-1 text-xs uppercase transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
              :class="
                audioFormat === fmt
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              :aria-pressed="audioFormat === fmt"
              @click="audioFormat = fmt"
            >
              {{ fmt }}
            </button>
          </div>
        </div>

        <div v-if="!isLosslessFormat">
          <label class="mb-1.5 block text-xs text-fg-secondary" for="audio-bitrate">
            码率（kbps）
          </label>
          <input
            id="audio-bitrate"
            v-model.number="bitrateKbps"
            type="number"
            min="32"
            max="512"
            class="h-8 w-44 rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
            :class="
              bitrateInvalid
                ? 'border-danger focus:border-danger'
                : 'border-line-default focus:border-brand-500'
            "
          />
          <p v-if="bitrateInvalid" class="mt-1 text-[10px] text-danger">
            码率需在 32–512 kbps 之间。
          </p>
          <p class="mt-1 text-[10px] text-fg-muted">
            默认 192 kbps；FLAC / WAV 为无损输出，不使用码率。
          </p>
        </div>
        <p v-else class="text-[11px] text-fg-muted">当前选择无损格式，将保持原始采样率输出。</p>
      </div>

      <!-- 视频截帧选项 -->
      <div v-else-if="kind === 'extract-frame'" class="mt-5 space-y-4">
        <div>
          <label class="mb-1.5 block text-xs text-fg-secondary" for="frame-time-input">
            截取时间点（秒，或 mm:ss / hh:mm:ss）
          </label>
          <input
            id="frame-time-input"
            v-model="frameTimeInput"
            type="text"
            placeholder="例如 3、00:03 或 00:00:03"
            class="h-8 w-64 rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
            :class="
              frameTimeInvalid
                ? 'border-danger focus:border-danger'
                : 'border-line-default focus:border-brand-500'
            "
          />
          <p v-if="frameTimeInvalid" class="mt-1 text-[10px] text-danger">
            时间格式无效；请输入非负秒数，或 mm:ss / hh:mm:ss（秒部分需小于 60）。
          </p>
        </div>

        <div>
          <p class="mb-1.5 text-xs text-fg-secondary">输出图片格式</p>
          <div class="flex gap-1.5">
            <button
              v-for="fmt in ['jpg', 'png'] as const"
              :key="fmt"
              type="button"
              class="rounded-md border px-3 py-1 text-xs uppercase transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
              :class="
                frameFormat === fmt
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              :aria-pressed="frameFormat === fmt"
              @click="frameFormat = fmt"
            >
              {{ fmt }}
            </button>
          </div>
        </div>
      </div>

      <!-- 视频转 GIF 选项 -->
      <div v-else class="mt-5 space-y-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label class="mb-1.5 block text-xs text-fg-secondary" for="gif-start-input">
              起始时间（秒或 mm:ss）
            </label>
            <input
              id="gif-start-input"
              v-model="gifStartInput"
              type="text"
              class="h-8 w-full rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
              :class="
                gifStartInvalid
                  ? 'border-danger focus:border-danger'
                  : 'border-line-default focus:border-brand-500'
              "
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs text-fg-secondary" for="gif-duration">
              持续时长（秒，0.2–60）
            </label>
            <input
              id="gif-duration"
              v-model.number="gifDuration"
              type="number"
              min="0.2"
              max="60"
              step="0.5"
              class="h-8 w-full rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
              :class="
                gifDurationInvalid
                  ? 'border-danger focus:border-danger'
                  : 'border-line-default focus:border-brand-500'
              "
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs text-fg-secondary" for="gif-width">
              输出宽度（px，120–1280）
            </label>
            <input
              id="gif-width"
              v-model.number="gifWidth"
              type="number"
              min="120"
              max="1280"
              step="10"
              class="h-8 w-full rounded-md border bg-surface-1 px-2.5 text-xs text-fg-primary focus:outline-none"
              :class="
                gifWidthInvalid
                  ? 'border-danger focus:border-danger'
                  : 'border-line-default focus:border-brand-500'
              "
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs text-fg-secondary">帧率（fps，建议 ≤ 12）</label>
            <div class="flex items-center gap-2">
              <input
                v-model.number="gifFps"
                type="range"
                min="1"
                max="30"
                aria-label="GIF 帧率"
                class="w-full accent-brand-500"
              />
              <span class="w-6 text-right text-xs text-fg-muted">{{ gifFps }}</span>
            </div>
          </div>
        </div>
        <p
          v-if="gifStartInvalid || gifDurationInvalid || gifWidthInvalid || gifFpsInvalid"
          class="text-[10px] text-danger"
        >
          {{ gifStartInvalid ? '起始时间格式无效。' : '' }}
          {{ gifDurationInvalid ? '持续时长需在 0.2–60 秒之间。' : '' }}
          {{ gifWidthInvalid ? '输出宽度需在 120–1280 像素之间。' : '' }}
          {{ gifFpsInvalid ? '帧率需在 1–30 fps 之间。' : '' }}
        </p>
        <p class="text-[11px] leading-5 text-fg-muted">
          生成 GIF 需要全帧重新调色板编码，长片段速度较慢且体积较大；建议 5 秒以内、宽度 480 左右。
        </p>
      </div>

      <div class="mt-5 flex flex-wrap items-center gap-2">
        <UButton variant="primary" :loading="running" :disabled="!canRun" @click="runTool">
          {{ running ? '处理中…' : meta.actionLabel }}
        </UButton>
        <span v-if="running" class="text-[11px] text-fg-tertiary">
          音视频转码耗时取决于时长，请保持应用打开…
        </span>
      </div>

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
      <div
        v-if="stats"
        class="mt-4 rounded-md border border-line-subtle bg-surface-1 p-3 text-[11px] leading-5"
        data-testid="media-tool-result"
      >
        <p class="font-medium text-fg-primary">
          已生成 {{ stats.processedCount }} 个副本
          <span v-if="stats.skipped > 0" class="text-fg-tertiary">
            · 跳过 {{ stats.skipped }} 项</span
          >
          <span v-if="stats.failedCount > 0" class="text-warning">
            · 失败 {{ stats.failedCount }} 项</span
          >
        </p>
        <p v-if="stats.processedCount > 0" class="mt-1 text-fg-secondary">
          <template v-if="kind === 'video-compress' || kind === 'audio-convert'">
            原文件合计 {{ formatByteSize(stats.totalBefore) }} → 输出合计
            {{ formatByteSize(stats.totalAfter) }}
            <span v-if="stats.savedPercent > 0" class="text-success">
              （体积减少 {{ stats.savedPercent }}%）
            </span>
          </template>
          <template v-else> 输出文件合计 {{ formatByteSize(stats.totalAfter) }} </template>
        </p>
        <p v-if="stats.outputNames.length > 0" class="mt-1 text-fg-tertiary">
          产物：{{ stats.outputNames.join('、')
          }}<span v-if="stats.processedCount > stats.outputNames.length"> 等</span>
        </p>
        <ul v-if="stats.failedCount > 0" class="mt-1 space-y-0.5 text-warning">
          <li v-for="item in stats.failed.slice(0, 3)" :key="item.sourceId">
            {{ item.fileName || '素材' }}：{{ item.reason }}
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
