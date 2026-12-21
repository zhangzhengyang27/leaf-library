<script setup lang="ts">
import { NButton, NTag } from 'naive-ui'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import AppIcon from '@components/AppIcon.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  clipRunning,
  clipTokenMasked,
  clipShowToken,
  copyClipField,
  clipToken,
  clipRegenerating,
  onRegenerateClipToken,
  clipServiceUrl,
  clipPort,
  gotoTab
} = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">剪藏服务</h3>
      <NTag v-if="clipRunning" type="success" size="small">运行中</NTag>
      <NTag v-else type="default" size="small">未运行</NTag>
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      在 Chrome 扩展（开发者模式加载 extension/ 目录）中填入以下信息，即可右键存图入素材库。
    </p>

    <div class="mt-3 flex items-center gap-2">
      <div
        class="flex h-8 min-w-0 flex-1 items-center rounded-md border border-line-subtle bg-surface-0 px-3"
      >
        <code class="truncate text-xs text-fg-primary">{{ clipTokenMasked }}</code>
      </div>
      <NButton
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
        :title="clipShowToken ? '隐藏 Token' : '显示 Token'"
        aria-label="显示或隐藏 Token"
        @click="clipShowToken = !clipShowToken"
      >
        <AppIcon :icon="clipShowToken ? 'ic_eye' : 'preferences/ic-copy'" :size="14" />
      </NButton>
      <NButton
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
        title="复制 Token"
        aria-label="复制 Token"
        @click="copyClipField(clipToken ?? '', 'Token')"
      >
        <AppIcon icon="preferences/ic-copy" :size="14" />
      </NButton>
      <NButton size="small" :loading="clipRegenerating" @click="onRegenerateClipToken">
        重新生成
      </NButton>
    </div>

    <div class="mt-2 flex items-center gap-2">
      <div
        class="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line-subtle bg-surface-0 px-3"
      >
        <AppIcon icon="preferences/ic-link" :size="13" class="shrink-0 text-fg-muted" />
        <span class="truncate text-xs text-fg-secondary">
          {{ clipServiceUrl || 'http://localhost:' + (clipPort ?? '—') + '/' }}
        </span>
      </div>
      <NButton
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
        :disabled="!clipServiceUrl"
        :title="clipServiceUrl ? '复制服务地址' : '剪藏服务未运行'"
        aria-label="复制服务地址"
        @click="copyClipField(clipServiceUrl, '服务地址')"
      >
        <AppIcon icon="preferences/ic-copy" :size="14" />
      </NButton>
    </div>
    <p class="mt-2 text-2xs text-fg-tertiary">
      服务端口：{{ clipPort ?? '—' }} · Token 是访问凭据，重新生成后需在扩展中同步更新
    </p>

    <div
      class="mt-3 flex items-center justify-between gap-3 rounded-md border border-line-subtle bg-surface-0 p-3"
    >
      <p class="text-2xs leading-5 text-fg-tertiary">
        本地 MCP 服务端与浏览器扩展共用此服务。MCP 最小权限 Token、鉴权与来源审计已统一移到「MCP
        工具」页管理。
      </p>
      <NButton size="small" @click="gotoTab('mcp')">前往 MCP 工具</NButton>
    </div>
  </section>
</template>
