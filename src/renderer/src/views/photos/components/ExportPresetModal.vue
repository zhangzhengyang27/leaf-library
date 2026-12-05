<template>
  <UModal
    v-if="dialog.open.value"
    :model-value="true"
    size="sm"
    @update:model-value="dialog.close()"
  >
    <template #title>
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
          <code>index.html</code> 画廊：图片用相对路径、无脚本，整个目录压缩后即可发给客户；
          密码/过期/评论需要服务端，不在这一版。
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
      <UButton variant="ghost" :disabled="busy" @click="dialog.close()">取消</UButton>
      <UButton variant="primary" :loading="busy" @click="submit">
        导出 {{ dialog.ids.value.length }} 项
      </UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import UButton from '@components/ui/UButton.vue'
import UModal from '@components/ui/UModal.vue'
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
const busy = ref(false)

async function submit(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    await actions.exportNow([...dialog.ids.value], {
      preset: preset.value,
      layout: layout.value,
      nameMode: nameMode.value
    })
  } finally {
    busy.value = false
  }
}
</script>
