<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import UBadge from '@components/ui/UBadge.vue'
import UButton from '@components/ui/UButton.vue'
import BatchRenameModal from '../../photos/components/BatchRenameModal.vue'
import ConvertModal from '../../photos/components/ConvertModal.vue'
import ExportPresetModal from '../../photos/components/ExportPresetModal.vue'
import { useExportPreset } from '../../photos/composables/useExportPreset'
import { usePhotoData } from '../../photos/composables/usePhotoData'
import { usePhotoSelection } from '../../photos/composables/usePhotoSelection'

type ActionKind = 'batch-rename' | 'convert' | 'export'

const props = defineProps<{ kind: ActionKind }>()

const META: Record<ActionKind, { title: string; description: string; actionLabel: string }> = {
  'batch-rename': {
    title: '批量重命名已选素材',
    description:
      '按规则模板、序号或查找替换批量重命名，支持 19 种文件名 Token、正则替换与大小写转换，执行前可预览新文件名。',
    actionLabel: '打开重命名面板'
  },
  convert: {
    title: '批量转换已选图片',
    description:
      '把已选图片转换为 WebP / PNG / JPG / AVIF，可调整质量、最大宽度与命名方式；非图片或已是目标格式的素材会自动跳过。',
    actionLabel: '打开转换面板'
  },
  export: {
    title: '按预设导出已选素材',
    description:
      '选择原图、Web 压缩、交付包或分享画廊预设，支持平铺 / 按文件夹导出、命名规则，以及画廊访问密码、有效期与水印。',
    actionLabel: '打开导出面板'
  }
}

const router = useRouter()
const data = usePhotoData()
const { selectedIds } = usePhotoSelection()
const exportPreset = useExportPreset()

const modalOpen = ref(false)
const meta = computed(() => META[props.kind])
const selectedCount = computed(() => selectedIds.value.length)
const selectedPhotos = computed(() =>
  selectedIds.value.length > 0 ? data.byIds(selectedIds.value) : []
)

onMounted(() => {
  if (data.allPhotos.value.length === 0) void data.loadPhotos()
})

onBeforeUnmount(() => {
  if (props.kind === 'export') exportPreset.close()
})

function openAction(): void {
  if (selectedCount.value === 0) return
  if (props.kind === 'export') {
    exportPreset.present(selectedIds.value)
    return
  }
  modalOpen.value = true
}

function goLibrary(): void {
  void router.push('/photos')
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface-0">
    <div class="app-scroll min-h-0 flex-1 overflow-y-auto p-5">
      <section class="max-w-2xl rounded-lg border border-line-subtle bg-surface-2 p-5">
        <h3 class="text-sm font-medium text-fg-primary">{{ meta.title }}</h3>
        <p class="mt-2 text-xs leading-6 text-fg-secondary">{{ meta.description }}</p>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <UBadge :variant="selectedCount > 0 ? 'brand' : 'neutral'">
            已选 {{ selectedCount }} 项
          </UBadge>
          <UButton size="sm" variant="primary" :disabled="selectedCount === 0" @click="openAction">
            {{ meta.actionLabel }}
          </UButton>
          <UButton size="sm" variant="ghost" @click="goLibrary">去素材库选择</UButton>
        </div>

        <p v-if="selectedCount === 0" class="mt-3 text-[11px] leading-5 text-fg-muted">
          该工具作用于素材库中当前选中的素材。先前往素材库（⌘1）选中素材，再回到工具箱执行。
        </p>
        <p v-else class="mt-3 text-[11px] leading-5 text-fg-tertiary">
          已选素材与素材库的选择状态实时同步；需要调整时可回素材库重新选择。
        </p>
      </section>
    </div>

    <BatchRenameModal
      v-if="kind === 'batch-rename' && modalOpen"
      :photos="selectedPhotos"
      @close="modalOpen = false"
      @renamed="data.loadPhotos()"
    />
    <ConvertModal
      v-if="kind === 'convert' && modalOpen"
      :ids="selectedIds"
      @close="modalOpen = false"
    />
    <ExportPresetModal v-if="kind === 'export'" />
  </div>
</template>
