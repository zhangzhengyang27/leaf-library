<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { ClipboardEntry, ClipboardStats } from '@shared/frond/wire/workspace'

/**
 * 启动器内联页「剪贴板」：文本 / 富文本 / 图片历史统一列表。
 * - 复制：按条目类型回写剪贴板（文本保留 HTML/RTF flavor，图片写 PNG）
 * - 粘贴：主进程收起启动器后向前台应用注入 Ctrl/⌘+V（失败时内容仍保留在剪贴板）
 * - 图片：缩略图、离线 OCR（自动 + 手动重试）、二维码识别并复制内容
 */
const emit = defineEmits<{ openRoute: [route: string] }>()

const entries = ref<ClipboardEntry[]>([])
const stats = ref<ClipboardStats | null>(null)
const query = ref('')
const loading = ref(true)
const message = ref('')
const busyId = ref('')
const thumbs = ref<Record<string, string>>({})
const clearArmed = ref(false)

let loadSeq = 0
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let searchTimer: ReturnType<typeof setTimeout> | null = null

function clearRefreshTimer(): void {
  if (refreshTimer) {
    clearTimeout(refreshTimer)
    refreshTimer = null
  }
}

function collapsed(text: string | undefined, max = 80): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function titleOf(e: ClipboardEntry): string {
  if (e.kind === 'image') return `图片${e.width && e.height ? ` ${e.width}×${e.height}` : ''}`
  return collapsed(e.text, 60) || '（空白）'
}

function subtitleOf(e: ClipboardEntry): string {
  const parts = [new Date(e.createdAt).toLocaleString()]
  if (e.kind === 'image') {
    parts.push('图片')
  } else {
    parts.push(`${e.charCount} 字`)
    if (e.html || e.rtf) parts.push('富文本')
  }
  if (e.pinned) parts.push('已置顶')
  return parts.join(' · ')
}

function ocrLabel(e: ClipboardEntry): string {
  if (e.kind !== 'image') return ''
  if (e.ocrStatus === 'pending') return '文字识别中…'
  if (e.ocrStatus === 'failed') return '文字识别失败，可点击「重试识别」'
  if (e.ocrText) return `OCR：${collapsed(e.ocrText, 100)}`
  return '图中未识别到文字'
}

const summary = computed(() => {
  const s = stats.value
  if (!s || s.total === 0) return '暂无剪贴板历史'
  const imagePart = s.images ? ` · 图片 ${s.images} 张（OCR 完成 ${s.ocrDone ?? 0}）` : ''
  return `共 ${s.total} 条 · 置顶 ${s.pinned} 条${imagePart} · AES 加密存储`
})

async function loadThumbnails(list: ClipboardEntry[], seq: number): Promise<void> {
  const pending = list.filter((e) => e.kind === 'image' && e.filePath && !thumbs.value[e.id])
  await Promise.all(
    pending.map(async (e) => {
      try {
        const res = await window.api.frond.clipboard.thumbnail(e.id)
        if (res.ok && res.dataUrl && seq === loadSeq) {
          thumbs.value = { ...thumbs.value, [e.id]: res.dataUrl }
        }
      } catch {
        /* 缩略图失败不影响列表 */
      }
    })
  )
}

async function load(): Promise<void> {
  const seq = ++loadSeq
  clearRefreshTimer()
  try {
    const [list, st] = await Promise.all([
      window.api.frond.clipboard.list(query.value, 30),
      window.api.frond.clipboard.stats()
    ])
    if (seq !== loadSeq) return
    entries.value = list
    stats.value = st
    void loadThumbnails(list, seq)
    if (list.some((e) => e.kind === 'image' && e.ocrStatus === 'pending')) {
      refreshTimer = setTimeout(() => {
        refreshTimer = null
        if (seq === loadSeq) void load()
      }, 1500)
    }
  } catch (e) {
    if (seq === loadSeq) {
      message.value = `读取剪贴板历史失败：${e instanceof Error ? e.message : String(e)}`
    }
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function onQueryInput(): void {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchTimer = null
    void load()
  }, 150)
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

async function copyEntry(e: ClipboardEntry): Promise<void> {
  if (busyId.value) return
  busyId.value = e.id
  try {
    const ok = await window.api.frond.clipboard.copy(e.id)
    if (!ok) {
      message.value = '复制失败：条目不存在或图片文件已丢失'
    } else if (e.kind === 'image') {
      message.value = '已复制图片到剪贴板'
    } else if (e.html || e.rtf) {
      message.value = '已复制富文本（保留原格式）'
    } else {
      message.value = '已复制到剪贴板'
    }
  } catch (err) {
    message.value = `复制失败：${errorText(err)}`
  } finally {
    busyId.value = ''
  }
}

async function pasteEntry(e: ClipboardEntry): Promise<void> {
  if (busyId.value) return
  busyId.value = e.id
  try {
    const res = await window.api.frond.clipboard.pasteBack(e.id)
    message.value = res.ok ? '已粘贴到前台应用' : (res.error ?? '粘贴失败')
  } catch (err) {
    message.value = `粘贴失败：${errorText(err)}`
  } finally {
    busyId.value = ''
  }
}

async function runOcr(e: ClipboardEntry): Promise<void> {
  if (busyId.value) return
  busyId.value = e.id
  message.value = '正在识别图片文字…'
  try {
    const updated = await window.api.frond.clipboard.ocr(e.id)
    if (!updated) {
      message.value = '识别失败：条目不存在'
    } else if (updated.ocrStatus === 'done') {
      message.value = updated.ocrText
        ? `识别完成：${collapsed(updated.ocrText, 60)}`
        : '识别完成，图中没有文字'
    } else {
      message.value = '文字识别失败（可稍后重试）'
    }
    await load()
  } catch (err) {
    message.value = `识别失败：${errorText(err)}`
  } finally {
    busyId.value = ''
  }
}

async function decodeQr(e: ClipboardEntry): Promise<void> {
  if (busyId.value) return
  busyId.value = e.id
  message.value = '正在识别二维码…'
  try {
    const res = await window.api.frond.clipboard.decodeQr(e.id)
    message.value = res.ok
      ? `二维码内容已复制：${collapsed(res.text, 80)}`
      : (res.error ?? '未识别到二维码')
  } catch (err) {
    message.value = `二维码识别失败：${errorText(err)}`
  } finally {
    busyId.value = ''
  }
}

async function togglePin(e: ClipboardEntry): Promise<void> {
  if (busyId.value) return
  busyId.value = e.id
  try {
    await window.api.frond.clipboard.togglePin(e.id)
    message.value = e.pinned ? '已取消置顶' : '已置顶'
    await load()
  } finally {
    busyId.value = ''
  }
}

async function removeEntry(e: ClipboardEntry): Promise<void> {
  if (busyId.value) return
  busyId.value = e.id
  try {
    await window.api.frond.clipboard.remove(e.id)
    message.value = '已删除该条历史'
    await load()
  } finally {
    busyId.value = ''
  }
}

async function clearAll(): Promise<void> {
  if (busyId.value) return
  if (!clearArmed.value) {
    clearArmed.value = true
    message.value = '再次点击「确认清空」删除全部未置顶条目'
    return
  }
  clearArmed.value = false
  try {
    const n = await window.api.frond.clipboard.clear(true)
    message.value = `已清空 ${n} 条（保留置顶）`
    await load()
  } catch (err) {
    message.value = `清空失败：${errorText(err)}`
  }
}

onMounted(() => void load())
onUnmounted(() => {
  loadSeq += 1
  clearRefreshTimer()
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2">
    <div class="rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-fg-secondary">
      {{ summary }}
    </div>

    <div class="flex shrink-0 items-center gap-1.5">
      <input
        v-model="query"
        class="min-w-0 flex-1 rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
        placeholder="搜索历史文本或图片 OCR 内容…"
        spellcheck="false"
        @input="onQueryInput"
      />
      <button
        class="shrink-0 rounded-lg border border-line-subtle px-2 py-1 text-2xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
        :disabled="!stats || stats.total === 0"
        @click="clearAll"
      >
        {{ clearArmed ? '确认清空' : '清空' }}
      </button>
    </div>

    <div
      v-if="message"
      class="shrink-0 rounded-lg bg-surface-2 px-2.5 py-1.5 text-2xs text-fg-secondary"
    >
      {{ message }}
    </div>

    <div v-if="loading" class="px-1 py-3 text-xs text-fg-muted">加载中…</div>
    <div
      v-else-if="entries.length === 0"
      class="rounded-lg bg-surface-2 px-2.5 py-3 text-xs text-fg-muted"
    >
      {{
        query.trim()
          ? '没有匹配的剪贴板记录。'
          : '暂无剪贴板历史。复制文本或图片后会自动记录；图片自动 OCR，可识别二维码并一键粘贴到前台应用。'
      }}
    </div>
    <div v-else class="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
      <div v-for="e in entries" :key="e.id" class="rounded-lg bg-surface-2 px-2.5 py-2">
        <div class="flex items-start gap-2">
          <img
            v-if="e.kind === 'image' && thumbs[e.id]"
            :src="thumbs[e.id]"
            alt=""
            class="size-9 shrink-0 rounded-md border border-line-subtle object-cover"
          />
          <span
            v-else
            class="flex size-9 shrink-0 items-center justify-center rounded-md border border-line-subtle bg-surface-1 text-[11px] font-semibold text-fg-secondary"
          >
            {{ e.kind === 'image' ? '图' : '文' }}
          </span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-medium text-fg-primary">{{ titleOf(e) }}</div>
            <div class="truncate text-2xs text-fg-muted">{{ subtitleOf(e) }}</div>
            <div v-if="e.kind === 'image'" class="mt-0.5 line-clamp-2 text-2xs text-fg-secondary">
              {{ ocrLabel(e) }}
            </div>
            <div v-else-if="e.html || e.rtf" class="mt-0.5 text-2xs text-fg-muted">
              带粘贴格式：{{ e.html ? 'HTML' : '' }}{{ e.html && e.rtf ? ' + ' : ''
              }}{{ e.rtf ? 'RTF' : '' }}
            </div>
          </div>
        </div>
        <div class="mt-1.5 flex flex-wrap items-center gap-1">
          <button
            class="rounded-md border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
            :disabled="busyId === e.id"
            @click="copyEntry(e)"
          >
            复制
          </button>
          <button
            class="rounded-md border border-brand-500/30 bg-brand-500/10 px-1.5 py-0.5 text-2xs font-medium text-brand-600 hover:bg-brand-500/15 disabled:opacity-50"
            :disabled="busyId === e.id"
            @click="pasteEntry(e)"
          >
            粘贴
          </button>
          <button
            v-if="e.kind === 'image'"
            class="rounded-md border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
            :disabled="busyId === e.id"
            @click="runOcr(e)"
          >
            {{
              e.ocrStatus === 'pending'
                ? '识别中…'
                : e.ocrStatus === 'failed'
                  ? '重试识别'
                  : e.ocrText
                    ? '重新识别'
                    : '识别文字'
            }}
          </button>
          <button
            v-if="e.kind === 'image'"
            class="rounded-md border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
            :disabled="busyId === e.id"
            @click="decodeQr(e)"
          >
            二维码
          </button>
          <button
            class="rounded-md border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover disabled:opacity-50"
            :disabled="busyId === e.id"
            @click="togglePin(e)"
          >
            {{ e.pinned ? '取消置顶' : '置顶' }}
          </button>
          <button
            class="rounded-md border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-muted hover:bg-surface-hover disabled:opacity-50"
            :disabled="busyId === e.id"
            @click="removeEntry(e)"
          >
            删除
          </button>
        </div>
      </div>
    </div>

    <div class="flex shrink-0 flex-wrap gap-1.5 border-t border-line-subtle pt-2">
      <button
        class="rounded-lg border border-line-subtle px-2 py-1 text-2xs text-fg-secondary hover:bg-surface-hover"
        @click="emit('openRoute', '/settings?tab=frond')"
      >
        效率模块设置
      </button>
    </div>
  </div>
</template>
