<template>
  <NModal
    :show="true"
    preset="card"
    :bordered="false"
    :style="{ width: '400px' }"
    @update:show="
      (v: boolean) => {
        if (!v) $emit('close')
      }
    "
  >
    <template #header>
      <span class="flex items-center gap-2">
        <span>🔗</span>
        收藏网址
      </span>
    </template>

    <div class="space-y-3">
      <div class="flex gap-1 rounded-md bg-surface-0 p-0.5 text-xs">
        <button
          class="flex-1 rounded px-2 py-1"
          :class="tab === 'single' ? 'bg-surface-2 text-fg-primary' : 'text-fg-muted'"
          @click="tab = 'single'"
        >
          单个网址
        </button>
        <button
          class="flex-1 rounded px-2 py-1"
          :class="tab === 'batch' ? 'bg-surface-2 text-fg-primary' : 'text-fg-muted'"
          @click="tab = 'batch'"
        >
          批量收藏
        </button>
      </div>
      <template v-if="tab === 'single'">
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
            <img
              v-if="previewType === 'image'"
              :src="url"
              class="size-full object-contain"
              alt=""
            />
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
      </template>
      <template v-else>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">网址列表（每行一个，最多 50 条）</label>
          <textarea
            v-model="batchText"
            rows="7"
            class="w-full rounded-md border border-line-default bg-surface-1 px-3 py-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
            placeholder="https://www.pinterest.com/pin/…&#10;https://huaban.com/pins/…&#10;https://www.artstation.com/artwork/…"
          />
          <p class="mt-1 text-[10px] text-fg-muted">
            Pinterest / 花瓣 / ArtStation 的作品页可直接粘贴；也接受任意 http(s)
            页面。重复链接会自动去重，失败项可单独重试。
          </p>
        </div>
        <div v-if="batchRunning || batchTotal > 0" class="rounded-md bg-surface-0 p-2">
          <div class="flex items-center justify-between text-[11px] text-fg-secondary">
            <span>{{ batchDone }} / {{ batchTotal }}</span>
            <span v-if="batchCurrent" class="max-w-[60%] truncate text-fg-muted">{{
              batchCurrent
            }}</span>
          </div>
          <div class="mt-1 h-1.5 overflow-hidden rounded bg-surface-3">
            <div
              class="h-full bg-brand-500 transition-all"
              :style="{ width: batchTotal ? `${(batchDone / batchTotal) * 100}%` : '0%' }"
            />
          </div>
          <div v-if="batchFailures.length" class="mt-2 space-y-1">
            <p class="text-[10px] text-danger-600">{{ batchFailures.length }} 条失败：</p>
            <p
              v-for="f in batchFailures"
              :key="f.url"
              class="truncate text-[10px] text-fg-muted"
              :title="`${f.url} — ${f.error}`"
            >
              {{ f.url }} — {{ f.error }}
            </p>
          </div>
        </div>
      </template>
    </div>

    <template #footer>
      <NButton quaternary @click="$emit('close')">取消</NButton>
      <NButton
        v-if="tab === 'single'"
        type="primary"
        :disabled="!url.trim()"
        :loading="saving"
        @click="handleSave"
      >
        收藏
      </NButton>
      <template v-else>
        <NButton v-if="batchRunning" quaternary @click="cancelBatch">停止</NButton>
        <NButton v-if="batchFailures.length && !batchRunning" quaternary @click="retryFailed">
          重试失败 {{ batchFailures.length }} 条
        </NButton>
        <NButton
          type="primary"
          :disabled="!batchText.trim() || batchRunning"
          :loading="batchRunning"
          @click="startBatch"
        >
          开始收藏
        </NButton>
      </template>
    </template>
  </NModal>

  <!-- C-05：首次抓取前明确告知“会加载第三方页面并截图”，不静默联网 -->
  <Teleport to="body">
    <div
      v-if="noticeOpen"
      class="fixed inset-0 z-[1200] grid place-items-center bg-black/45 p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookmark-notice-title"
    >
      <div
        class="w-[440px] max-w-full rounded-xl border border-line-default bg-surface-1 p-5 shadow-2xl"
      >
        <h3 id="bookmark-notice-title" class="text-sm font-semibold text-fg-primary">收藏前说明</h3>
        <p class="mt-2 text-xs leading-relaxed text-fg-secondary">
          为生成书签封面，Leaf 会用独立无头会话加载该网页并截图。已禁第三方脚本、跨域 XHR
          与常见广告/追踪域，不会读取或上传你的本地素材；但目标站点仍会看到你的 IP。
        </p>
        <label class="mt-3 flex items-center gap-2 text-[11px] text-fg-muted">
          <input v-model="noticeRemember" type="checkbox" />
          以后不再提示
        </label>
        <div class="mt-4 flex justify-end gap-2">
          <NButton quaternary size="small" @click="noticeOpen = false">取消</NButton>
          <NButton type="primary" size="small" @click="continueSave">继续收藏</NButton>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { NButton, NModal } from 'naive-ui'
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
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
/** C-02：批量收藏 */
const tab = ref<'single' | 'batch'>('single')
const batchText = ref('')
const batchRunning = ref(false)
const batchDone = ref(0)
const batchTotal = ref(0)
const batchCurrent = ref('')
const batchFailures = ref<Array<{ url: string; error: string }>>([])
let batchUnsubscribe: (() => void) | null = null
const pendingBatch = ref(false)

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
  if (pendingBatch.value) {
    pendingBatch.value = false
    void runBatch()
    return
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

// —— C-02：批量收藏（逐条进度 + 停止 + 失败重试）——

function startBatch(): void {
  if (!batchText.value.trim() || batchRunning.value) return
  if (!noticeAcknowledged.value) {
    pendingBatch.value = true
    noticeOpen.value = true
    return
  }
  void runBatch()
}

async function runBatch(): Promise<void> {
  batchRunning.value = true
  batchDone.value = 0
  batchTotal.value = 0
  batchCurrent.value = ''
  batchFailures.value = []
  batchUnsubscribe?.()
  batchUnsubscribe = window.api.photos.onBookmarkBatchProgress((p) => {
    batchDone.value = p.done
    batchTotal.value = p.total
    batchCurrent.value = p.current ?? ''
    if (p.item && !p.item.ok) {
      batchFailures.value.push({ url: p.item.url, error: p.item.error ?? '收藏失败' })
    }
  })
  try {
    const r = await window.api.photos.addBookmarksBatch(batchText.value)
    batchDone.value = r.items.length
    batchTotal.value = r.items.length
    batchFailures.value = r.items
      .filter((it) => !it.ok)
      .map((it) => ({ url: it.url, error: it.error ?? '收藏失败' }))
    const ok = r.items.filter((it) => it.ok).length
    if (r.cancelled) {
      toast.info(
        `已停止：成功 ${ok} 条，未执行 ${r.items.filter((it) => it.error === '未执行').length} 条`
      )
    } else if (batchFailures.value.length) {
      toast.warning(`完成：成功 ${ok} 条，失败 ${batchFailures.value.length} 条`)
    } else {
      toast.success(`已收藏 ${ok} 个书签`)
    }
    if (ok > 0) emit('saved')
  } catch (error) {
    toast.error('批量收藏失败', { description: (error as Error).message })
  } finally {
    batchRunning.value = false
    batchCurrent.value = ''
    batchUnsubscribe?.()
    batchUnsubscribe = null
  }
}

async function cancelBatch(): Promise<void> {
  await window.api.photos.cancelBookmarkBatch()
}

function retryFailed(): void {
  batchText.value = batchFailures.value.map((f) => f.url).join('\n')
  void startBatch()
}

onBeforeUnmount(() => {
  batchUnsubscribe?.()
  batchUnsubscribe = null
})
</script>
