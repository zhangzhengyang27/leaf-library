<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import UButton from '@components/ui/UButton.vue'
import USwitch from '@components/ui/USwitch.vue'
import AppIcon from '@components/AppIcon.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  funnelText,
  funnelState,
  appShortcutDefs,
  appShortcutValues,
  appShortcutError,
  appShortcutConflicts,
  appShortcutBusy,
  onSaveAppShortcuts,
  onResetAppShortcuts,
  onExportAppShortcuts,
  onImportAppShortcuts,
  globalShortcuts,
  globalShortcutErrors,
  globalShortcutBusy,
  onSaveGlobalShortcuts,
  shortcutQuery,
  filteredShortcutGroups
} = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-2 text-xs font-medium text-fg-primary">首启漏斗（本机）</h3>
    <p class="mb-2 text-[11px] text-fg-secondary">{{ funnelText }}</p>
    <div class="grid grid-cols-[64px_1fr] gap-y-1 text-[11px]">
      <span class="text-fg-muted">首次导入</span>
      <span class="text-fg-secondary">{{
        funnelState?.import ? new Date(funnelState.import).toLocaleString() : '未完成'
      }}</span>
      <span class="text-fg-muted">首次搜索</span>
      <span class="text-fg-secondary">{{
        funnelState?.search ? new Date(funnelState.search).toLocaleString() : '未完成'
      }}</span>
      <span class="text-fg-muted">首次 AI</span>
      <span class="text-fg-secondary">{{
        funnelState?.ai ? new Date(funnelState.ai).toLocaleString() : '未完成'
      }}</span>
    </div>
    <p class="mt-2 text-[10px] text-fg-muted">
      只记录三个时间点，不上传、不关联素材内容；用于验证新用户是否走完导入 → 搜索 → AI。
    </p>
  </section>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="mb-2 flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">应用内快捷键（可改键）</h3>
      <span class="text-[10px] text-fg-muted">{{ appShortcutDefs.length }} 项</span>
    </div>
    <p class="mb-3 text-[11px] text-fg-tertiary">
      菜单动作与模块直达都可改；留空表示不绑定。保存后原生菜单立即重建，无需重启。格式如
      <code class="rounded bg-surface-0 px-1">CmdOrCtrl+Shift+O</code>。
    </p>
    <div class="max-h-80 space-y-1 overflow-y-auto pr-1">
      <div
        v-for="d in appShortcutDefs"
        :key="d.id"
        class="flex items-center gap-2 rounded-md bg-surface-0 px-2 py-1"
      >
        <span class="w-36 shrink-0 truncate text-[11px] text-fg-secondary">
          {{ d.label }}
        </span>
        <input
          v-model="appShortcutValues[d.id]"
          type="text"
          class="h-7 flex-1 rounded-md border border-line-default bg-surface-1 px-2 font-mono text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
          :placeholder="d.defaultAccelerator || '未绑定'"
        />
        <button
          class="shrink-0 text-[10px] text-fg-muted hover:text-fg-primary"
          title="恢复该项默认值"
          @click="appShortcutValues[d.id] = d.defaultAccelerator"
        >
          默认
        </button>
      </div>
    </div>
    <p v-if="appShortcutError" class="mt-2 text-[10px] text-danger-600">
      {{ appShortcutError }}
    </p>
    <p v-if="appShortcutConflicts.length" class="mt-1 text-[10px] text-danger-600">
      冲突：{{
        appShortcutConflicts
          .map((c) =>
            c.ids.map((id) => appShortcutDefs.find((d) => d.id === id)?.label).join(' / ')
          )
          .join('；')
      }}
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <UButton size="sm" :loading="appShortcutBusy" @click="onSaveAppShortcuts">
        保存并生效
      </UButton>
      <UButton size="sm" variant="ghost" @click="onResetAppShortcuts">恢复默认</UButton>
      <UButton size="sm" variant="ghost" @click="onExportAppShortcuts">导出</UButton>
      <UButton size="sm" variant="ghost" @click="onImportAppShortcuts">导入</UButton>
    </div>
  </section>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-2 text-xs font-medium text-fg-primary">全局快捷键</h3>
    <p class="mb-3 text-[11px] text-fg-tertiary">
      默认关闭。开启后在任意应用可用；组合键被其他应用占用时会在下方提示。
    </p>
    <div class="space-y-2">
      <div
        v-for="item in [
          { key: 'search' as const, label: '搜索素材' },
          { key: 'importFiles' as const, label: '快速导入文件' }
        ]"
        :key="item.key"
        class="flex items-center gap-3 rounded-md bg-surface-0 px-3 py-2"
      >
        <USwitch v-model="globalShortcuts[item.key].enabled" />
        <span class="w-24 text-xs text-fg-primary">{{ item.label }}</span>
        <input
          v-model="globalShortcuts[item.key].accelerator"
          type="text"
          class="h-7 flex-1 rounded-md border border-line-default bg-surface-1 px-2 font-mono text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
          placeholder="CommandOrControl+Shift+K"
        />
      </div>
    </div>
    <p v-if="globalShortcutErrors.search" class="mt-2 text-[10px] text-danger-600">
      搜索：{{ globalShortcutErrors.search }}
    </p>
    <p v-if="globalShortcutErrors.importFiles" class="mt-1 text-[10px] text-danger-600">
      导入：{{ globalShortcutErrors.importFiles }}
    </p>
    <div class="mt-3">
      <UButton size="sm" :loading="globalShortcutBusy" @click="onSaveGlobalShortcuts">
        保存并生效
      </UButton>
    </div>
  </section>
  <div class="relative mb-4">
    <AppIcon
      icon="ic_search"
      :size="12"
      class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
    />
    <input
      v-model="shortcutQuery"
      type="text"
      placeholder="搜索…"
      class="h-8 w-full rounded-md border border-line-subtle bg-surface-0 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none"
    />
  </div>
  <section
    v-for="g in filteredShortcutGroups"
    :key="g.name"
    class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4"
  >
    <h3 class="mb-2 text-xs font-medium text-fg-primary">
      {{ g.name }}
      <span class="text-fg-muted">({{ g.rows.length }})</span>
    </h3>
    <div class="flex flex-col gap-0.5">
      <div
        v-for="r in g.rows"
        :key="r.label"
        class="flex items-center justify-between rounded-md bg-surface-0 px-3 py-1.5"
      >
        <span class="text-xs text-fg-primary">{{ r.label }}</span>
        <span class="font-mono text-[11px] text-fg-tertiary">{{ r.keys }}</span>
      </div>
    </div>
  </section>
</template>
