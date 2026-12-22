<script setup lang="ts">
import { NButton, NSwitch, NInput } from 'naive-ui'
import { computed, ref, toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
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

const appShortcutQuery = ref('')
const filteredAppShortcutDefs = computed(() => {
  const q = appShortcutQuery.value.trim().toLowerCase()
  if (!q) return appShortcutDefs.value
  return appShortcutDefs.value.filter(
    (d) =>
      d.label.toLowerCase().includes(q) ||
      d.id.toLowerCase().includes(q) ||
      d.group.toLowerCase().includes(q)
  )
})
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-2 text-xs font-medium text-fg-primary">首启漏斗（本机）</h3>
    <p class="mb-2 text-2xs text-fg-secondary">{{ funnelText }}</p>
    <div class="grid grid-cols-[64px_1fr] gap-y-1 text-2xs">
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
    <p class="mt-2 text-3xs text-fg-muted">
      只记录三个时间点，不上传、不关联素材内容；用于验证新用户是否走完导入 → 搜索 → AI。
    </p>
  </section>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="mb-2 flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">应用内快捷键（可改键）</h3>
      <span class="text-3xs text-fg-muted"
        >{{ filteredAppShortcutDefs.length }} / {{ appShortcutDefs.length }} 项</span
      >
    </div>
    <p class="mb-3 text-2xs text-fg-tertiary">
      覆盖菜单动作、模块直达、工具箱页面、导航、素材库动作与设置页签，未绑定的入口可自行指定按键；留空表示不绑定。保存后即时生效，无需重启。格式如
      <code class="rounded bg-surface-0 px-1">CmdOrCtrl+Shift+O</code
      >，系统编辑键（复制/粘贴/撤销等）保留不可占用。
    </p>
    <NInput
      v-model:value="appShortcutQuery"
      size="small"
      clearable
      placeholder="筛选动作名称、分组或标识…"
      class="mb-2"
      :input-props="{ 'aria-label': '筛选可改快捷键' }"
    />
    <div class="max-h-96 space-y-1 overflow-y-auto pr-1">
      <div
        v-for="d in filteredAppShortcutDefs"
        :key="d.id"
        class="flex items-center gap-2 rounded-md bg-surface-0 px-2 py-1"
      >
        <span
          class="w-10 shrink-0 rounded bg-surface-1 px-1 py-0.5 text-center text-3xs text-fg-tertiary"
        >
          {{ d.group }}
        </span>
        <span class="w-40 shrink-0 truncate text-2xs text-fg-secondary" :title="d.label">
          {{ d.label }}
        </span>
        <NInput
          v-model:value="appShortcutValues[d.id]"
          class="h-7 flex-1 rounded-md border border-line-default bg-surface-1 px-2 font-mono text-2xs text-fg-primary"
          :placeholder="d.defaultAccelerator || '未绑定'"
        />
        <NButton
          class="shrink-0 text-3xs text-fg-muted hover:text-fg-primary"
          title="恢复该项默认值"
          @click="appShortcutValues[d.id] = d.defaultAccelerator"
        >
          默认
        </NButton>
      </div>
    </div>
    <p v-if="appShortcutError" class="mt-2 text-3xs text-danger-600">
      {{ appShortcutError }}
    </p>
    <p v-if="appShortcutConflicts.length" class="mt-1 text-3xs text-danger-600">
      冲突：{{
        appShortcutConflicts
          .map((c) =>
            c.ids.map((id) => appShortcutDefs.find((d) => d.id === id)?.label).join(' / ')
          )
          .join('；')
      }}
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <NButton size="small" :loading="appShortcutBusy" @click="onSaveAppShortcuts">
        保存并生效
      </NButton>
      <NButton size="small" quaternary @click="onResetAppShortcuts">恢复默认</NButton>
      <NButton size="small" quaternary @click="onExportAppShortcuts">导出</NButton>
      <NButton size="small" quaternary @click="onImportAppShortcuts">导入</NButton>
    </div>
  </section>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-2 text-xs font-medium text-fg-primary">全局快捷键</h3>
    <p class="mb-3 text-2xs text-fg-tertiary">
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
        <NSwitch v-model:value="globalShortcuts[item.key].enabled" />
        <span class="w-24 text-xs text-fg-primary">{{ item.label }}</span>
        <NInput
          v-model:value="globalShortcuts[item.key].accelerator"
          class="h-7 flex-1 rounded-md border border-line-default bg-surface-1 px-2 font-mono text-2xs text-fg-primary"
          placeholder="CommandOrControl+Shift+K"
        />
      </div>
    </div>
    <p v-if="globalShortcutErrors.search" class="mt-2 text-3xs text-danger-600">
      搜索：{{ globalShortcutErrors.search }}
    </p>
    <p v-if="globalShortcutErrors.importFiles" class="mt-1 text-3xs text-danger-600">
      导入：{{ globalShortcutErrors.importFiles }}
    </p>
    <div class="mt-3">
      <NButton size="small" :loading="globalShortcutBusy" @click="onSaveGlobalShortcuts">
        保存并生效
      </NButton>
    </div>
  </section>
  <div class="relative mb-4">
    <AppIcon
      icon="ic_search"
      :size="12"
      class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
    />
    <NInput
      v-model:value="shortcutQuery"
      placeholder="搜索…"
      class="h-8 w-full rounded-md border border-line-subtle bg-surface-0 pl-7 pr-2 text-xs text-fg-primary"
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
        <span class="font-mono text-2xs text-fg-tertiary">{{ r.keys }}</span>
      </div>
    </div>
  </section>
</template>
