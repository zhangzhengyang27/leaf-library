<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useTheme } from '@composables/useTheme'

/**
 * 启动器内联页「偏好设置」：胶囊内可即时生效的快速开关。
 * 主题沿用 useTheme（与主窗口共用广播），剪贴板/启动器开关走应用域偏好 IPC。
 */
const emit = defineEmits<{ openRoute: [route: string] }>()

const { theme, setTheme } = useTheme()
const loading = ref(true)
const busy = ref(false)
const clipboardEnabled = ref(true)
const clipboardSupported = ref(true)
const hideOnBlur = ref(true)
const message = ref('')

const THEME_ORDER: Array<'light' | 'dark' | 'auto'> = ['light', 'dark', 'auto']
const THEME_LABEL: Record<'light' | 'dark' | 'auto', string> = {
  light: '浅色',
  dark: '深色',
  auto: '跟随系统'
}

function currentThemeLabel(): string {
  return THEME_LABEL[theme.value] ?? theme.value
}

async function cycleTheme(step: number): Promise<void> {
  const idx = THEME_ORDER.indexOf(theme.value)
  const base = idx === -1 ? 0 : idx
  const next =
    THEME_ORDER[(((base + step) % THEME_ORDER.length) + THEME_ORDER.length) % THEME_ORDER.length]
  if (next) await setTheme(next)
  message.value = `主题已切换为：${THEME_LABEL[next ?? 'auto']}`
}

async function toggleClipboard(): Promise<void> {
  if (!clipboardSupported.value || busy.value) return
  busy.value = true
  const next = !clipboardEnabled.value
  try {
    await window.api.frond.clipboard.setCaptureEnabled(next)
    clipboardEnabled.value = next
    message.value = next ? '已开启剪贴板历史自动记录' : '已关闭剪贴板历史自动记录'
  } catch (e) {
    message.value = `设置失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    busy.value = false
  }
}

async function toggleHideOnBlur(): Promise<void> {
  if (busy.value) return
  busy.value = true
  const next = !hideOnBlur.value
  try {
    const cfg = await window.api.frond.launcher.setConfig({ hideOnBlur: next })
    hideOnBlur.value = cfg.hideOnBlur
    message.value = cfg.hideOnBlur ? '已开启失焦自动收起' : '已关闭失焦自动收起'
  } catch (e) {
    message.value = `设置失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  try {
    const [clip, cfg] = await Promise.all([
      window.api.frond.clipboard.getCaptureEnabled().catch(() => {
        clipboardSupported.value = false
        return true
      }),
      window.api.frond.launcher.getConfig()
    ])
    clipboardEnabled.value = clip
    hideOnBlur.value = cfg.hideOnBlur
  } catch (e) {
    message.value = `读取设置失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2">
    <div v-if="message" class="rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-fg-secondary">
      {{ message }}
    </div>
    <div v-if="loading" class="px-1 py-3 text-xs text-fg-muted">加载中…</div>
    <div v-else class="min-h-0 flex-1 space-y-1 overflow-y-auto">
      <button
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
        @click="cycleTheme(1)"
      >
        <span
          class="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-2 text-[11px] font-semibold text-fg-secondary"
          >主</span
        >
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-fg-primary">主题</span>
          <span class="block text-2xs text-fg-muted">点击切换 浅色 / 深色 / 跟随系统</span>
        </span>
        <span class="text-xs text-fg-secondary">{{ currentThemeLabel() }}</span>
      </button>

      <button
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="!clipboardSupported || busy"
        @click="toggleClipboard"
      >
        <span
          class="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-2 text-[11px] font-semibold text-fg-secondary"
          >剪</span
        >
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-fg-primary">剪贴板历史</span>
          <span class="block text-2xs text-fg-muted">自动记录复制的文本，支持搜索后再次复制</span>
        </span>
        <span class="text-xs" :class="clipboardEnabled ? 'text-brand-600' : 'text-fg-muted'">
          {{ clipboardSupported ? (clipboardEnabled ? '已开启' : '已关闭') : '不可用' }}
        </span>
      </button>

      <button
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="busy"
        @click="toggleHideOnBlur"
      >
        <span
          class="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-2 text-[11px] font-semibold text-fg-secondary"
          >收</span
        >
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-fg-primary">失焦自动收起</span>
          <span class="block text-2xs text-fg-muted">点击其它窗口时自动隐藏启动器</span>
        </span>
        <span class="text-xs" :class="hideOnBlur ? 'text-brand-600' : 'text-fg-muted'">
          {{ hideOnBlur ? '已开启' : '已关闭' }}
        </span>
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
        @click="emit('openRoute', '/settings?tab=shortcuts')"
      >
        快捷键设置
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
