<script setup lang="ts">
import { onMounted, ref } from 'vue'

/**
 * 启动器内联页「胶囊外观」：展示胶囊窗的尺寸/唤起参数，并提供行为开关与设置入口。
 * 尺寸常量与主进程 LauncherWindowManager 保持一致（760 × 68/480）。
 */
const emit = defineEmits<{ openRoute: [route: string] }>()

const loading = ref(true)
const busy = ref(false)
const hideOnBlur = ref(true)
const showInTray = ref(true)
const shortcut = ref('')
const message = ref('')

async function applyConfig(patch: { hideOnBlur?: boolean; showInTray?: boolean }): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const cfg = await window.api.frond.launcher.setConfig(patch)
    hideOnBlur.value = cfg.hideOnBlur
    showInTray.value = cfg.showInTray
    if (patch.hideOnBlur !== undefined) {
      message.value = cfg.hideOnBlur ? '已开启失焦自动收起' : '已关闭失焦自动收起'
    } else if (patch.showInTray !== undefined) {
      message.value = cfg.showInTray ? '已在托盘保留启动器入口' : '已关闭托盘入口（重启后生效）'
    }
  } catch (e) {
    message.value = `设置失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    busy.value = false
  }
}

async function toggleHideOnBlur(): Promise<void> {
  await applyConfig({ hideOnBlur: !hideOnBlur.value })
}

async function toggleShowInTray(): Promise<void> {
  await applyConfig({ showInTray: !showInTray.value })
}

onMounted(async () => {
  try {
    const [cfg, shortcuts] = await Promise.all([
      window.api.frond.launcher.getConfig(),
      window.api.shortcuts.getConfig().catch(() => null)
    ])
    hideOnBlur.value = cfg.hideOnBlur
    showInTray.value = cfg.showInTray
    shortcut.value = shortcuts?.values?.launcher || cfg.hotkey || 'Alt+Space'
  } catch (e) {
    message.value = `读取配置失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2">
    <div class="rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-fg-secondary">
      胶囊窗：无边框透明置顶 · 固定宽 760px · 收起高度 68px · 展开高度 480px
    </div>
    <div v-if="message" class="rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-fg-secondary">
      {{ message }}
    </div>
    <div v-if="loading" class="px-1 py-3 text-xs text-fg-muted">加载中…</div>
    <div v-else class="min-h-0 flex-1 space-y-1 overflow-y-auto">
      <button
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover disabled:opacity-50"
        :disabled="busy"
        @click="toggleHideOnBlur"
      >
        <span
          class="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-2 text-[11px] font-semibold text-fg-secondary"
          >收</span
        >
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-fg-primary">失焦自动收起</span>
          <span class="block text-2xs text-fg-muted">启动器失去焦点后立即隐藏，保留搜索现场</span>
        </span>
        <span class="text-xs" :class="hideOnBlur ? 'text-brand-600' : 'text-fg-muted'">
          {{ hideOnBlur ? '已开启' : '已关闭' }}
        </span>
      </button>

      <button
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover disabled:opacity-50"
        :disabled="busy"
        @click="toggleShowInTray"
      >
        <span
          class="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-2 text-[11px] font-semibold text-fg-secondary"
          >托</span
        >
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-fg-primary">托盘入口</span>
          <span class="block text-2xs text-fg-muted">在系统托盘保留启动器/护盾入口</span>
        </span>
        <span class="text-xs" :class="showInTray ? 'text-brand-600' : 'text-fg-muted'">
          {{ showInTray ? '已开启' : '已关闭' }}
        </span>
      </button>

      <button
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
        @click="emit('openRoute', '/settings?tab=shortcuts')"
      >
        <span
          class="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-2 text-[11px] font-semibold text-fg-secondary"
          >键</span
        >
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-fg-primary">启动器快捷键</span>
          <span class="block text-2xs text-fg-muted">点击前往快捷键设置修改</span>
        </span>
        <kbd class="rounded border border-line-subtle px-1.5 py-0.5 text-2xs text-fg-secondary">
          {{ shortcut || '—' }}
        </kbd>
      </button>
    </div>

    <div class="flex shrink-0 flex-wrap gap-1.5 border-t border-line-subtle pt-2">
      <button
        class="rounded-lg border border-line-subtle px-2 py-1 text-2xs text-fg-secondary hover:bg-surface-hover"
        @click="emit('openRoute', '/settings?tab=frond')"
      >
        效率模块设置
      </button>
      <button
        class="rounded-lg border border-line-subtle px-2 py-1 text-2xs text-fg-secondary hover:bg-surface-hover"
        @click="emit('openRoute', '/settings')"
      >
        完整设置
      </button>
    </div>
  </div>
</template>
