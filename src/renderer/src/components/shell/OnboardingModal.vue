<script setup lang="ts">
/**
 * OnboardingModal · 首次启动引导（一次性）
 *
 * 偏好里一直有 onboarding 状态位（isOnboardingCompleted / setOnboardingCompleted），
 * 但此前没有对应界面——新用户第一屏就是高密度的 Eagle 式素材库，容易找不到
 * 导入/整理/搜索入口。这里用最小三张卡片补齐「第一次打开该做什么」。
 */
import { onMounted, ref } from 'vue'
import UModal from '../ui/UModal.vue'
import UButton from '../ui/UButton.vue'

const open = ref(false)

onMounted(async () => {
  try {
    const done = await window.api.preferences.isOnboardingCompleted()
    open.value = !done
  } catch {
    /* preload 未就绪 / 单测环境：静默跳过，不打扰 */
  }
})

function onOpenChange(v: boolean): void {
  if (!v) void finish()
}

async function finish(): Promise<void> {
  open.value = false
  try {
    await window.api.preferences.setOnboardingCompleted()
  } catch {
    /* ignore */
  }
}

const steps = [
  {
    title: '导入素材',
    body: '把文件拖进窗口，或点工具栏「＋导入」选择文件/文件夹；浏览器剪藏与剪贴板监听也可自动入库。'
  },
  {
    title: '整理归类',
    body: '用文件夹做唯一归属，用标签做多对多标记，用智能文件夹保存常用筛选规则。'
  },
  {
    title: '快速找到',
    body: '⌘F 聚焦搜索，⌘K 打开命令面板；⌘, 进入设置，空格可快速预览当前素材。'
  }
]
</script>

<template>
  <UModal
    :model-value="open"
    title="欢迎使用 Leaf 素材库"
    size="md"
    :close-on-overlay="false"
    :close-on-esc="false"
    @update:model-value="onOpenChange"
  >
    <p class="mb-3 text-sm text-fg-secondary">三步开始整理你的素材：</p>
    <ol class="space-y-3">
      <li v-for="(s, i) in steps" :key="s.title" class="flex gap-3">
        <span
          class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-xs font-semibold text-fg-brand"
          aria-hidden="true"
        >
          {{ i + 1 }}
        </span>
        <div class="min-w-0">
          <p class="text-sm font-medium text-fg-primary">{{ s.title }}</p>
          <p class="mt-0.5 text-xs leading-relaxed text-fg-secondary">{{ s.body }}</p>
        </div>
      </li>
    </ol>
    <template #footer>
      <UButton variant="primary" @click="finish">开始使用</UButton>
    </template>
  </UModal>
</template>
