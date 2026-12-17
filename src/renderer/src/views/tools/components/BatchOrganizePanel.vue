<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import UBadge from '@components/ui/UBadge.vue'
import UButton from '@components/ui/UButton.vue'
import { usePhotoActions } from '../../photos/composables/usePhotoActions'
import { usePhotoData } from '../../photos/composables/usePhotoData'
import { usePhotoSelection } from '../../photos/composables/usePhotoSelection'

const router = useRouter()
const data = usePhotoData()
const actions = usePhotoActions()
const { selectedIds } = usePhotoSelection()

const tagInput = ref('')
const tagging = ref(false)

const selectedCount = computed(() => selectedIds.value.length)
const selectedPhotos = computed(() =>
  selectedIds.value.length > 0 ? data.byIds(selectedIds.value) : []
)
const allFavorite = computed(
  () => selectedPhotos.value.length > 0 && selectedPhotos.value.every((photo) => photo.isFavorite)
)

onMounted(() => {
  if (data.allPhotos.value.length === 0) void data.loadPhotos()
})

function goLibrary(): void {
  void router.push('/photos')
}

function setRating(rating: number): void {
  if (selectedCount.value === 0) return
  void actions.handleBatchUpdate(selectedIds.value, { rating })
}

function setFavorite(value: boolean): void {
  if (selectedCount.value === 0) return
  void actions.handleBatchUpdate(selectedIds.value, { isFavorite: value })
}

async function addTags(): Promise<void> {
  if (selectedCount.value === 0 || tagging.value) return
  const tags = [
    ...new Set(
      tagInput.value
        .split(/[\s,，、;；]+/u)
        .map((tag) => tag.trim())
        .filter(Boolean)
    )
  ]
  if (tags.length === 0) return
  tagging.value = true
  try {
    for (const tag of tags) {
      await actions.addTagToMany(selectedIds.value, tag)
    }
    tagInput.value = ''
  } finally {
    tagging.value = false
  }
}
</script>

<template>
  <div class="app-scroll h-full min-h-0 overflow-y-auto bg-surface-0 p-5">
    <section class="max-w-2xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">批量整理已选素材</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        对素材库当前选中的素材一次性设置评分、收藏状态或追加标签；操作会写入操作历史，可在操作记录中撤销可逆项。
      </p>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UBadge :variant="selectedCount > 0 ? 'brand' : 'neutral'">
          已选 {{ selectedCount }} 项
        </UBadge>
        <UButton size="sm" variant="ghost" @click="goLibrary">去素材库选择</UButton>
      </div>

      <div class="mt-5 space-y-4">
        <div>
          <p class="mb-2 text-xs font-medium text-fg-secondary">评分</p>
          <div class="flex flex-wrap items-center gap-1.5">
            <UButton
              v-for="rating in 5"
              :key="rating"
              size="sm"
              variant="secondary"
              :disabled="selectedCount === 0"
              :aria-label="`设为 ${rating} 星`"
              @click="setRating(rating)"
            >
              {{ rating }} 星
            </UButton>
            <UButton
              size="sm"
              variant="ghost"
              :disabled="selectedCount === 0"
              @click="setRating(0)"
            >
              清除评分
            </UButton>
          </div>
        </div>

        <div>
          <p class="mb-2 text-xs font-medium text-fg-secondary">收藏</p>
          <div class="flex flex-wrap items-center gap-1.5">
            <UButton
              size="sm"
              variant="secondary"
              :disabled="selectedCount === 0 || allFavorite"
              @click="setFavorite(true)"
            >
              设为收藏
            </UButton>
            <UButton
              size="sm"
              variant="ghost"
              :disabled="selectedCount === 0"
              @click="setFavorite(false)"
            >
              取消收藏
            </UButton>
          </div>
        </div>

        <div>
          <p class="mb-2 text-xs font-medium text-fg-secondary">添加标签</p>
          <div class="flex flex-wrap items-center gap-2">
            <input
              v-model="tagInput"
              type="text"
              aria-label="批量添加标签"
              placeholder="输入标签，多个用逗号或空格分隔"
              class="h-8 min-w-[220px] flex-1 rounded-md border border-line-default bg-surface-1 px-2.5 text-xs text-fg-primary placeholder:text-fg-muted focus:border-brand-500 focus:outline-none"
              :disabled="selectedCount === 0 || tagging"
              @keydown.enter.prevent="addTags"
            />
            <UButton
              size="sm"
              variant="primary"
              :loading="tagging"
              :disabled="selectedCount === 0 || !tagInput.trim()"
              @click="addTags"
            >
              添加标签
            </UButton>
          </div>
        </div>
      </div>

      <p v-if="selectedCount === 0" class="mt-4 text-[11px] leading-5 text-fg-muted">
        该工具作用于素材库中当前选中的素材。先前往素材库（⌘1）选中素材，再回到工具箱执行。
      </p>
      <p v-else class="mt-4 text-[11px] leading-5 text-fg-tertiary">
        选择状态与素材库实时同步；需要调整时可回素材库重新选择。
      </p>
    </section>
  </div>
</template>
