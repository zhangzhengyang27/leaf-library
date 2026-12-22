<script setup lang="ts">
import { NButton, NInput } from 'naive-ui'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useToast } from '@composables/useToast'
import {
  EMPTY_MINI_BROWSER_STATE,
  MINI_BROWSER_TOOLBAR_HEIGHT,
  type MiniBrowserState
} from '@shared/miniBrowser'

const toast = useToast()
const state = ref<MiniBrowserState>({ ...EMPTY_MINI_BROWSER_STATE })
const addressInput = ref('')
/** 用户正在编辑地址栏时暂停由导航事件回写，避免覆盖输入 */
const addressDirty = ref(false)
const addressRef = ref<{ focus: () => void } | null>(null)
const bookmarking = ref(false)

let unsubState: (() => void) | null = null
let unsubActionResult: (() => void) | null = null

function applyState(next: MiniBrowserState, forceAddress = false): void {
  state.value = next
  if (forceAddress || !addressDirty.value) addressInput.value = next.url
}

function onAddressInput(): void {
  addressDirty.value = true
}

function onAddressBlur(): void {
  if (!addressDirty.value) return
  addressDirty.value = false
  addressInput.value = state.value.url
}

async function submitAddress(): Promise<void> {
  const raw = addressInput.value.trim()
  if (!raw) return
  addressDirty.value = false
  try {
    const next = await window.api.miniBrowser.navigate(raw)
    if (next) applyState(next, true)
  } catch {
    addressInput.value = state.value.url
  }
}

function goBack(): void {
  void window.api.miniBrowser.back()
}

function goForward(): void {
  void window.api.miniBrowser.forward()
}

function toggleReload(): void {
  if (state.value.loading) void window.api.miniBrowser.stop()
  else void window.api.miniBrowser.reload()
}

async function bookmark(): Promise<void> {
  if (bookmarking.value) return
  bookmarking.value = true
  try {
    await window.api.miniBrowser.bookmarkCurrent()
  } catch (error) {
    toast.error('收藏失败', { description: (error as Error).message })
  } finally {
    bookmarking.value = false
  }
}

function openExternal(): void {
  if (state.value.url) void window.api.miniBrowser.openExternal(state.value.url)
}

watch(
  () => state.value.url,
  (url) => {
    if (!addressDirty.value) addressInput.value = url
  }
)

watch(
  () => state.value.error,
  (error) => {
    if (error) toast.warning('页面加载失败', { description: error })
  }
)

onMounted(() => {
  unsubState = window.api.miniBrowser.onState(applyState)
  unsubActionResult = window.api.miniBrowser.onActionResult((result) => {
    if (result.ok) {
      toast.success(
        result.message ?? (result.action === 'bookmark' ? '已收藏到素材库' : '图片已保存到素材库')
      )
    } else {
      toast.warning(result.action === 'bookmark' ? '收藏失败' : '保存图片失败', {
        description: result.message
      })
    }
  })
  void window.api.miniBrowser
    .getState()
    .then((initial) => applyState(initial))
    .catch(() => {
      /* 初始状态读取失败时保持空态，后续导航事件会补齐 */
    })
  void nextTick(() => addressRef.value?.focus())
})

onBeforeUnmount(() => {
  unsubState?.()
  unsubActionResult?.()
})
</script>

<template>
  <div class="flex h-screen flex-col overflow-hidden bg-surface-0 text-fg-primary">
    <header
      class="flex shrink-0 items-center gap-1.5 border-b border-line-subtle bg-surface-2 px-2.5"
      :style="{ height: `${MINI_BROWSER_TOOLBAR_HEIGHT}px` }"
    >
      <NButton
        size="small"
        quaternary
        :disabled="!state.canGoBack"
        title="后退"
        aria-label="后退"
        @click="goBack"
      >
        ←
      </NButton>
      <NButton
        size="small"
        quaternary
        :disabled="!state.canGoForward"
        title="前进"
        aria-label="前进"
        @click="goForward"
      >
        →
      </NButton>
      <NButton
        size="small"
        quaternary
        :title="state.loading ? '停止加载' : '刷新'"
        :aria-label="state.loading ? '停止加载' : '刷新'"
        @click="toggleReload"
      >
        {{ state.loading ? '■' : '↻' }}
      </NButton>
      <NInput
        ref="addressRef"
        v-model:value="addressInput"
        size="small"
        class="min-w-0 flex-1"
        placeholder="输入网址或搜索关键词，回车打开"
        aria-label="地址栏"
        @update:value="onAddressInput"
        @blur="onAddressBlur"
        @keydown.enter.prevent="submitAddress"
      />
      <NButton
        size="small"
        type="primary"
        :loading="bookmarking"
        :disabled="!state.url"
        title="收藏当前页到素材库"
        @click="bookmark"
      >
        收藏当前页
      </NButton>
      <NButton
        size="small"
        quaternary
        :disabled="!state.url"
        title="在系统浏览器中打开"
        @click="openExternal"
      >
        外链
      </NButton>
    </header>
    <!-- 网页内容由主进程 WebContentsView 覆盖在工具栏下方（原生子视图始终位于 DOM 之上） -->
    <div class="min-h-0 flex-1" aria-hidden="true" />
  </div>
</template>
