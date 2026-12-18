<template>
  <NModal
    v-if="dialog.open.value"
    :show="true"
    preset="card"
    :bordered="false"
    :style="{ width: '400px' }"
    @update:show="
      (v: boolean) => {
        if (!v) dialog.close()
      }
    "
  >
    <template #header>
      <span class="flex items-center gap-2">
        <AppIcon icon="context-menu/ic-export" />
        导出 {{ dialog.ids.value.length }} 项
      </span>
    </template>

    <div class="space-y-4">
      <div>
        <p class="mb-1.5 text-xs text-fg-muted">导出预设</p>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            v-for="p in PRESETS"
            :key="p.value"
            type="button"
            class="rounded-lg border px-2 py-2 text-left transition-colors"
            :class="
              preset === p.value
                ? 'border-brand-500 bg-brand-500/10'
                : 'border-line-subtle bg-surface-1 hover:border-brand-400'
            "
            @click="preset = p.value"
          >
            <span class="block text-xs font-medium text-fg-primary">{{ p.label }}</span>
            <span class="mt-0.5 block text-[10px] leading-4 text-fg-tertiary">{{ p.hint }}</span>
          </button>
        </div>
      </div>

      <div
        v-if="preset === 'gallery'"
        class="space-y-3 rounded-lg border border-line-subtle bg-surface-hover/40 p-3"
      >
        <p class="text-xs font-medium text-fg-primary">分享页保护（可选）</p>

        <div>
          <label class="mb-1 block text-[11px] text-fg-muted" for="share-password">访问密码</label>
          <div class="flex gap-2">
            <input
              id="share-password"
              v-model="sharePassword"
              :type="sharePasswordVisible ? 'text' : 'password'"
              maxlength="128"
              autocomplete="new-password"
              placeholder="留空则不设密码"
              class="h-8 min-w-0 flex-1 rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
            />
            <button
              type="button"
              class="rounded-md border border-line-default px-2 text-[11px] text-fg-secondary hover:bg-surface-hover"
              @click="sharePasswordVisible = !sharePasswordVisible"
            >
              {{ sharePasswordVisible ? '隐藏' : '显示' }}
            </button>
          </div>
          <p v-if="passwordError" class="mt-1 text-[10px] text-danger">密码至少 4 位，或留空。</p>
        </div>

        <div>
          <label class="mb-1 block text-[11px] text-fg-muted" for="share-expiry">有效期</label>
          <select
            id="share-expiry"
            v-model="shareExpiryDays"
            class="h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
          >
            <option value="never">永不过期</option>
            <option value="7">7 天</option>
            <option value="30">30 天</option>
            <option value="90">90 天</option>
          </select>
        </div>

        <div>
          <label class="mb-1 block text-[11px] text-fg-muted" for="share-watermark">图片水印</label>
          <input
            id="share-watermark"
            v-model="shareWatermark"
            maxlength="80"
            placeholder="如：客户预览 · 请勿外传"
            class="h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
          />
        </div>

        <p class="text-[10px] leading-4 text-fg-tertiary">
          密码、有效期和水印只限制分享页展示，图片文件本身未加密；需要真正的访问控制请用服务端。
        </p>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <p class="mb-1.5 text-xs text-fg-muted">目录结构</p>
          <select
            v-model="layout"
            class="h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
          >
            <option value="flat">平铺（全部放同一目录）</option>
            <option value="folder">按素材文件夹分目录</option>
          </select>
        </div>
        <div>
          <p class="mb-1.5 text-xs text-fg-muted">文件名</p>
          <select
            v-model="nameMode"
            class="h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
          >
            <option value="original">原文件名</option>
            <option value="sequence">序号_原文件名</option>
            <option value="prefix-folder">文件夹_原文件名</option>
          </select>
        </div>
      </div>

      <p class="rounded-md bg-surface-hover px-3 py-2 text-[11px] leading-5 text-fg-tertiary">
        <template v-if="preset === 'delivery'">
          交付包会额外写入 <code>manifest.csv</code> 与 <code>manifest.json</code>
          （文件名、尺寸、标签、评分、备注、拍摄时间），客户拿到即可对账。
        </template>
        <template v-else-if="preset === 'gallery'">
          生成静态
          <code>index.html</code>
          画廊：图片用相对路径，整个目录压缩后即可发给客户；可设访问密码、有效期与水印。
          它们只限制页面展示，不加密图片文件；查看者评论留在本机浏览器，可导出 JSON 归档。
        </template>
        <template v-else-if="preset === 'web'">
          图片统一转为 WebP（最长边 2048、质量 82）；视频、文档、GIF/SVG 原样拷贝。
        </template>
        <template v-else>
          原文件按字节拷贝，不转码；目标目录有同名文件时自动追加序号，不覆盖。
        </template>
      </p>
    </div>

    <template #footer>
      <NButton quaternary :disabled="busy" @click="dialog.close()">取消</NButton>
      <NButton
        type="primary"
        :loading="busy"
        :disabled="preset === 'gallery' && passwordError"
        @click="submit"
      >
        导出 {{ dialog.ids.value.length }} 项
      </NButton>
    </template>
  </NModal>
</template>

<script setup lang="ts">
import { NButton, NModal } from 'naive-ui'
import { computed, ref, watch } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import { useExportPreset } from '../composables/useExportPreset'
import { usePhotoActions } from '../composables/usePhotoActions'

type Preset = 'original' | 'web' | 'delivery' | 'gallery'
const PRESETS: Array<{ value: Preset; label: string; hint: string }> = [
  { value: 'original', label: '原图', hint: '不转码，保真' },
  { value: 'web', label: 'Web 压缩', hint: 'WebP 2048 / 82' },
  { value: 'delivery', label: '交付包', hint: '原图 + 清单' },
  { value: 'gallery', label: '分享画廊', hint: 'index.html 预览' }
]

const dialog = useExportPreset()
const actions = usePhotoActions()
const preset = ref<Preset>('original')
const layout = ref<'flat' | 'folder'>('flat')
const nameMode = ref<'original' | 'sequence' | 'prefix-folder'>('original')
const sharePassword = ref('')
const sharePasswordVisible = ref(false)
const shareExpiryDays = ref<'never' | '7' | '30' | '90'>('never')
const shareWatermark = ref('')
const passwordError = computed(
  () => sharePassword.value.trim().length > 0 && sharePassword.value.trim().length < 4
)
const busy = ref(false)

watch(
  () => dialog.open.value,
  (open) => {
    if (open) return
    sharePassword.value = ''
    sharePasswordVisible.value = false
    shareExpiryDays.value = 'never'
    shareWatermark.value = ''
  }
)

async function submit(): Promise<void> {
  if (busy.value) return
  if (preset.value === 'gallery' && passwordError.value) return
  busy.value = true
  try {
    const share =
      preset.value === 'gallery'
        ? {
            password: sharePassword.value.trim() || undefined,
            expiresAt:
              shareExpiryDays.value === 'never'
                ? undefined
                : Date.now() + Number(shareExpiryDays.value) * 86_400_000,
            watermark: shareWatermark.value.trim() || undefined
          }
        : undefined
    await actions.exportNow([...dialog.ids.value], {
      preset: preset.value,
      layout: layout.value,
      nameMode: nameMode.value,
      share
    })
  } finally {
    busy.value = false
  }
}
</script>
