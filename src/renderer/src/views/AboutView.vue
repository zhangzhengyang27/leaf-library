<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import UBadge from '@components/ui/UBadge.vue'
import LibraryShell from '@components/shell/LibraryShell.vue'

const appName = 'Leaf'
const tagline = '一叶一世界，万叶成一集。'
const description =
  'Leaf 素材库是一款本地优先的多类型素材管理桌面应用：图片、视频、音频、字体、文本、文件与书签，一站式收集、整理与检索。数据始终保存在本机。'

const features = [
  { icon: 'ic_photo', label: '图片 / 视频 / 音频 / 字体 / 文件 / 书签' },
  { icon: 'ic_folder-close', label: '文件夹 / 智能文件夹 / 标签' },
  { icon: 'ic_search', label: '关键词、OCR 与 AI 语义检索' },
  { icon: 'ic-ai', label: '插件中心 / 浏览器剪藏 / MCP 接入' }
]

const REPO_URL = 'https://github.com/zhangzhengyang27/leaf-library'

function openRepo(): void {
  void window.api.system.openExternal(REPO_URL).catch(() => {
    /* ignore */
  })
}

const stack = ['Electron', 'Vue 3', 'TypeScript', 'Tailwind CSS', 'better-sqlite3', 'electron-vite']

// 版本号动态获取（主进程 electron-updater 元数据），失败时回退
const appVersion = ref('1.1.0')
onMounted(async () => {
  try {
    appVersion.value = await window.api.update.getCurrentVersion()
  } catch {
    /* ignore */
  }
})
</script>

<template>
  <LibraryShell class="about-page">
    <div class="LeafAbout mx-auto w-full max-w-[760px] px-10 py-12">
      <!-- Hero 卡：Logo + 版本徽标 -->
      <div
        class="relative mb-10 overflow-hidden rounded-lg border border-line-subtle bg-surface-1 p-8 shadow-sm"
      >
        <div
          class="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_200px_at_20%_0%,var(--brand-glow),transparent_60%)] opacity-40"
          aria-hidden="true"
        />
        <div
          class="pointer-events-none absolute inset-x-0 top-0 h-px bg-glass-highlight"
          aria-hidden="true"
        />
        <div class="relative">
          <div class="mb-3 flex items-center gap-4">
            <div
              class="flex size-16 items-center justify-center rounded-lg border border-line-subtle bg-surface-2 text-fg-brand shadow-xs"
            >
              <AppIcon icon="ic_folder-close" :size="30" />
            </div>
            <div>
              <div class="flex items-center gap-2.5">
                <h1 class="text-xl font-semibold tracking-tight text-fg-primary">{{ appName }}</h1>
                <UBadge variant="brand">v{{ appVersion }}</UBadge>
              </div>
              <p class="mt-0.5 text-sm text-fg-tertiary">{{ tagline }}</p>
            </div>
          </div>
          <p class="text-sm leading-relaxed text-fg-secondary">{{ description }}</p>
        </div>
      </div>

      <!-- 功能一览 -->
      <section class="mb-10">
        <h2 class="mb-3 text-xs font-medium tracking-wider text-fg-muted">功能</h2>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div
            v-for="m in features"
            :key="m.label"
            class="flex items-center gap-2 rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-xs text-fg-secondary"
          >
            <AppIcon :icon="m.icon" :size="14" class="shrink-0 text-fg-tertiary" />
            <span>{{ m.label }}</span>
          </div>
        </div>
      </section>

      <!-- 相关 -->
      <section class="mb-10">
        <h2 class="mb-3 text-xs font-medium tracking-wider text-fg-muted">相关</h2>
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line-subtle bg-surface-1 p-4 text-xs text-fg-tertiary"
        >
          <span
            >本地优先的开源素材管理应用，数据全部存储在本机。源码与问题反馈见 GitHub 仓库。</span
          >
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md border border-line-default bg-surface-2 px-3 py-1.5 text-xs text-fg-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:shadow-ring-focus"
            @click="openRepo"
          >
            <AppIcon icon="preferences/ic-link" :size="13" />
            打开 GitHub 仓库
          </button>
        </div>
      </section>

      <!-- 技术栈 -->
      <section class="mb-10">
        <h2 class="mb-3 text-xs font-medium tracking-wider text-fg-muted uppercase">技术栈</h2>
        <div class="flex flex-wrap gap-2">
          <span
            v-for="s in stack"
            :key="s"
            class="rounded-md border border-line-subtle bg-surface-hover px-2.5 py-1 font-mono text-xs text-fg-secondary"
            >{{ s }}</span
          >
        </div>
      </section>

      <p class="text-center text-xs text-fg-muted">
        v{{ appVersion }} · MIT License · Made with care.
      </p>
    </div>
  </LibraryShell>
</template>
