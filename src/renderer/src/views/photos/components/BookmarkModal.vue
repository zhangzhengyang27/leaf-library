<template>
  <UModal :model-value="true" size="sm" @update:model-value="$emit('close')">
    <template #title>
      <span class="flex items-center gap-2">
        <span>🔗</span>
        收藏网址
      </span>
    </template>

    <div class="space-y-3">
      <div>
        <label class="mb-1 block text-xs text-fg-muted">URL</label>
        <input
          ref="urlInput"
          v-model="url"
          type="text"
          placeholder="https://example.com/article..."
          class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary focus:outline-none focus:border-brand-500"
          @keyup.enter="handleSave"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">标题（可选，默认抓取网页标题）</label>
        <input
          v-model="title"
          type="text"
          placeholder="留空自动抓取"
          class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary focus:outline-none focus:border-brand-500"
          @keyup.enter="handleSave"
        />
      </div>
      <!-- §2.A3 / §2.D7 书签内嵌预览 -->
      <div v-if="previewType !== 'none'">
        <label class="mb-1 block text-xs text-fg-muted">内嵌预览</label>
        <div
          class="aspect-video w-full overflow-hidden rounded-md border border-line-default bg-surface-hover"
        >
          <img v-if="previewType === 'image'" :src="url" class="size-full object-contain" alt="" />
          <video
            v-else-if="previewType === 'video'"
            :src="url"
            controls
            class="size-full object-contain"
          />
          <iframe
            v-else-if="previewLoaded"
            :src="url"
            class="size-full border-0"
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
          />
          <button
            v-else
            type="button"
            class="flex size-full flex-col items-center justify-center gap-1 text-xs text-fg-muted hover:bg-surface-pressed"
            @click="previewLoaded = true"
          >
            <span>加载网页预览</span>
            <span class="text-[10px]">会向该站点发起请求并暴露你的 IP</span>
          </button>
        </div>
      </div>
      <p class="text-xs text-fg-muted">
        收藏时会抓取网页标题并对页面截图存档；之后可在书签类型中筛选查看，预览页可一键打开原链接。
        抓取使用独立无头会话：禁第三方脚本/请求与常见追踪域，但站点仍会看到你的 IP。
      </p>
    </div>

    <template #footer>
      <UButton variant="ghost" @click="$emit('close')">取消</UButton>
      <UButton variant="primary" :disabled="!url.trim()" :loading="saving" @click="handleSave">
        收藏
      </UButton>
    </template>
  </UModal>

  <!-- C-05：首次抓取前明确告知“会加载第三方页面并截图”，不静默联网 -->
  <Teleport to="body">
    <div
      v-if="noticeOpen"
      class="fixed inset-0 z-[1200] grid place-items-center bg-black/45 p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookmark-notice-title"
    >
      <div class="w-[440px] max-w-full rounded-xl border border-line-default bg-surface-1 p-5 shadow-2xl">
        <h3 id="bookmark-notice-title" class="text-sm font-semibold text-fg-primary">
          收藏前说明
        </h3>
        <p class="mt-2 text-xs leading-relaxed text-fg-secondary">
          为生成书签封面，Leaf 会用独立无头会话加载该网页并截图。已禁第三方脚本、跨域
          XHR 与常见广告/追踪域，不会读取或上传你的本地素材；但目标站点仍会看到你的 IP。
        </p>
        <label class="mt-3 flex items-center gap-2 text-[11px] text-fg-muted">
          <input v-model="noticeRemember" type="checkbox" />
          以后不再提示
        </label>
        <div class="mt-4 flex justify-end gap-2">
          <UButton variant="ghost" size="sm" @click="noticeOpen = false">取消</UButton>
          <UButton variant="primary" size="sm" @click="continueSave">继续收藏</UButton>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import UButton from '@components/ui/UButton.vue'
import UModal from '@components/ui/UModal.vue'
import { useToast } from '@composables/useToast'

const emit = defineEmits<{
  close: []
  saved: []
}>()

const toast = useToast()
const url = ref('')
const title = ref('')
const saving = ref(false)
const urlInput = ref<HTMLInputElement | null>(null)
/** C-05：网页 iframe 不自动加载，用户点“加载网页预览”才向第三方站点发请求 */
const previewLoaded = ref(false)
/** C-05：首次抓取前的显式确认；记住后写 localStorage，不再反复打断 */
const NOTICE_KEY = 'leaf.bookmark-capture-notice'
const noticeOpen = ref(false)
const noticeRemember = ref(false)
const noticeAcknowledged = ref(false)

watch(url, () => {
  previewLoaded.value = false
})

onMounted(() => {
  urlInput.value?.focus()
  try {
    noticeAcknowledged.value = localStorage.getItem(NOTICE_KEY) === '1'
  } catch {
    noticeAcknowledged.value = false
  }
})

/** §2.A3 / §2.D7 书签内嵌预览：按扩展名判断媒体类型，否则尝试网页嵌入 */
const previewType = computed<'image' | 'video' | 'page' | 'none'>(() => {
  const u = url.value.trim().toLowerCase()
  if (!/^https?:\/\//.test(u)) return 'none'
  if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)(\?.*)?$/.test(u)) return 'image'
  if (/\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/.test(u)) return 'video'
  return 'page'
})

async function handleSave(): Promise<void> {
  const target = url.value.trim()
  if (!target) return
  if (!noticeAcknowledged.value) {
    noticeOpen.value = true
    return
  }
  await doSave(target)
}

function continueSave(): void {
  noticeOpen.value = false
  noticeAcknowledged.value = true
  if (noticeRemember.value) {
    try {
      localStorage.setItem(NOTICE_KEY, '1')
    } catch {
      // 隐私模式下 localStorage 不可写；本次会话仍然记住了确认
    }
  }
  const target = url.value.trim()
  if (target) void doSave(target)
}

async function doSave(target: string): Promise<void> {
  if (saving.value) return
  saving.value = true
  try {
    await window.api.photos.addBookmark(target, title.value.trim() || undefined)
    toast.success('书签已收藏', { description: '页面截图与缩略图正在后台生成' })
    emit('saved')
    emit('close')
  } catch (error) {
    toast.error('收藏失败', { description: (error as Error).message })
  } finally {
    saving.value = false
  }
}
</script>
