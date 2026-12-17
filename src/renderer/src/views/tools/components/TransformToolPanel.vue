<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@composables/useToast'
import { isEditableImageFile } from '@shared/assetTypes'
import UBadge from '@components/ui/UBadge.vue'
import UButton from '@components/ui/UButton.vue'
import { useDialogs } from '../../photos/composables/useDialogs'
import { usePhotoData } from '../../photos/composables/usePhotoData'
import { usePhotoSelection } from '../../photos/composables/usePhotoSelection'

type TransformKey =
  'rotate-left' | 'rotate-right' | 'rotate-180' | 'flip-horizontal' | 'flip-vertical'

interface TransformAction {
  key: TransformKey
  label: string
  description: string
}

const ACTIONS: TransformAction[] = [
  { key: 'rotate-left', label: '向左旋转 90°', description: '逆时针旋转 90 度' },
  { key: 'rotate-right', label: '向右旋转 90°', description: '顺时针旋转 90 度' },
  { key: 'rotate-180', label: '旋转 180°', description: '倒转 180 度' },
  { key: 'flip-horizontal', label: '水平翻转', description: '左右镜像' },
  { key: 'flip-vertical', label: '垂直翻转', description: '上下镜像' }
]

const router = useRouter()
const toast = useToast()
const data = usePhotoData()
const { selectedIds } = usePhotoSelection()
const { requestConfirm } = useDialogs()

const processing = ref(false)
const progress = ref(0)

const selectedCount = computed(() => selectedIds.value.length)
const selectedPhotos = computed(() =>
  selectedIds.value.length > 0 ? data.byIds(selectedIds.value) : []
)
const editablePhotos = computed(() =>
  selectedPhotos.value.filter((photo) => isEditableImageFile(photo.fileName))
)
const skippedCount = computed(() => selectedCount.value - editablePhotos.value.length)

onMounted(() => {
  if (data.allPhotos.value.length === 0) void data.loadPhotos()
})

function goLibrary(): void {
  void router.push('/photos')
}

async function execute(key: TransformKey, photos: typeof editablePhotos.value): Promise<void> {
  processing.value = true
  progress.value = 0
  let succeeded = 0
  const failures: string[] = []
  try {
    for (const photo of photos) {
      try {
        const result =
          key === 'rotate-left'
            ? await window.api.edit.rotate(photo.id, 270)
            : key === 'rotate-right'
              ? await window.api.edit.rotate(photo.id, 90)
              : key === 'rotate-180'
                ? await window.api.edit.rotate(photo.id, 180)
                : key === 'flip-horizontal'
                  ? await window.api.edit.flip(photo.id, 'horizontal')
                  : await window.api.edit.flip(photo.id, 'vertical')
        if (result.ok) succeeded += 1
        else failures.push(`${photo.fileName}：${result.error ?? '编辑失败'}`)
      } catch (error) {
        failures.push(`${photo.fileName}：${(error as Error).message}`)
      } finally {
        progress.value += 1
      }
    }
    await data.loadPhotos()
    if (succeeded > 0) {
      toast.success(`已处理 ${succeeded} 张图片`, {
        description: '库内副本已更新，缩略图与派生数据正在重算'
      })
    }
    if (failures.length > 0) {
      toast.warning(`${failures.length} 张图片未处理`, {
        description: failures.slice(0, 3).join('；')
      })
    }
  } finally {
    processing.value = false
    progress.value = 0
  }
}

function runAction(action: TransformAction): void {
  const photos = editablePhotos.value
  if (photos.length === 0 || processing.value) return
  const skipped = skippedCount.value > 0 ? `，${skippedCount.value} 张非支持格式将跳过` : ''
  requestConfirm(
    `批量${action.label}`,
    `将对选中的 ${photos.length} 张图片执行「${action.label}」${skipped}。\n\n修改的是库内副本，操作不可撤销；原图若在库外会先收进库内再处理。继续？`,
    action.label,
    async () => execute(action.key, photos)
  )
}
</script>

<template>
  <div class="app-scroll h-full min-h-0 overflow-y-auto bg-surface-0 p-5">
    <section class="max-w-2xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">批量旋转与翻转</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        对素材库当前选中的图片批量旋转或镜像。HEIC / RAW / PSD 等不支持无损写回的格式会自动跳过。
      </p>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UBadge :variant="selectedCount > 0 ? 'brand' : 'neutral'">
          已选 {{ selectedCount }} 项
        </UBadge>
        <UBadge v-if="skippedCount > 0" variant="warning">{{ skippedCount }} 项将跳过</UBadge>
        <UButton size="sm" variant="ghost" @click="goLibrary">去素材库选择</UButton>
      </div>

      <div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <UButton
          v-for="action in ACTIONS"
          :key="action.key"
          variant="secondary"
          :disabled="editablePhotos.length === 0 || processing"
          :title="action.description"
          @click="runAction(action)"
        >
          {{ action.label }}
        </UButton>
      </div>

      <p v-if="processing" class="mt-3 text-[11px] text-fg-secondary">
        正在处理 {{ progress }} / {{ editablePhotos.length }} 张…
      </p>
      <p v-else-if="selectedCount === 0" class="mt-3 text-[11px] leading-5 text-fg-muted">
        该工具作用于素材库中当前选中的素材。先前往素材库（⌘1）选中图片，再回到工具箱执行。
      </p>
      <p v-else-if="editablePhotos.length === 0" class="mt-3 text-[11px] leading-5 text-fg-muted">
        当前选中的素材都不支持就地旋转 / 翻转；可先用「格式转换」转成 JPG / PNG / WebP 再处理。
      </p>
      <p v-else class="mt-3 text-[11px] leading-5 text-fg-tertiary">
        将处理 {{ editablePhotos.length }} 张图片；每张执行前会确认作用范围。
      </p>
    </section>
  </div>
</template>
