<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import UBadge from '@components/ui/UBadge.vue'
import AppIcon from '@components/AppIcon.vue'
import UButton from '@components/ui/UButton.vue'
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
  clipTokenName,
  clipTokenDays,
  clipCreating,
  onCreateClipToken,
  clipScopeOptions,
  clipTokenScopes,
  toggleClipScope,
  clipNewToken,
  clipTokens,
  onRevokeClipToken,
  clipAudit,
  clipRecentEvents
} = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">剪藏服务</h3>
      <UBadge v-if="clipRunning" variant="success">运行中</UBadge>
      <UBadge v-else variant="neutral">未运行</UBadge>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      在 Chrome 扩展（开发者模式加载 extension/ 目录）中填入以下信息，即可右键存图入素材库。
    </p>

    <div class="mt-3 flex items-center gap-2">
      <div
        class="flex h-8 min-w-0 flex-1 items-center rounded-md border border-line-subtle bg-surface-0 px-3"
      >
        <code class="truncate text-xs text-fg-primary">{{ clipTokenMasked }}</code>
      </div>
      <button
        type="button"
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
        :title="clipShowToken ? '隐藏 Token' : '显示 Token'"
        aria-label="显示或隐藏 Token"
        @click="clipShowToken = !clipShowToken"
      >
        <AppIcon :icon="clipShowToken ? 'ic_eye' : 'preferences/ic-copy'" :size="14" />
      </button>
      <button
        type="button"
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
        title="复制 Token"
        aria-label="复制 Token"
        @click="copyClipField(clipToken ?? '', 'Token')"
      >
        <AppIcon icon="preferences/ic-copy" :size="14" />
      </button>
      <UButton
        size="sm"
        variant="secondary"
        :loading="clipRegenerating"
        @click="onRegenerateClipToken"
      >
        重新生成
      </UButton>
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
      <button
        type="button"
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
        :disabled="!clipServiceUrl"
        :title="clipServiceUrl ? '复制服务地址' : '剪藏服务未运行'"
        aria-label="复制服务地址"
        @click="copyClipField(clipServiceUrl, '服务地址')"
      >
        <AppIcon icon="preferences/ic-copy" :size="14" />
      </button>
    </div>
    <p class="mt-2 text-[11px] text-fg-tertiary">
      服务端口：{{ clipPort ?? '—' }} · Token 是访问凭据，重新生成后需在扩展中同步更新
    </p>

    <!-- I-10：MCP 最小权限 Token -->
    <div class="mt-3 rounded-md border border-line-subtle bg-surface-0 p-3">
      <div class="flex items-center justify-between gap-2">
        <h4 class="text-[11px] font-medium text-fg-primary">MCP 最小权限 Token</h4>
        <span class="text-[10px] text-fg-tertiary">主 Token 拥有全部权限</span>
      </div>
      <p class="mt-1 text-[10px] leading-4 text-fg-tertiary">
        给不同 Agent 发放只读/写标签/导入/整理权限，可设过期时间并随时撤销；明文只在创建时显示一次。
      </p>

      <div class="mt-2 flex flex-wrap items-center gap-2">
        <input
          v-model="clipTokenName"
          type="text"
          maxlength="40"
          placeholder="Token 名称（如 Claude 只读）"
          class="h-8 min-w-40 flex-1 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary outline-none focus:border-brand-400"
        />
        <div class="flex items-center gap-1 text-[11px] text-fg-secondary">
          <span>有效期</span>
          <select
            v-model.number="clipTokenDays"
            class="h-8 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary"
          >
            <option :value="7">7 天</option>
            <option :value="30">30 天</option>
            <option :value="90">90 天</option>
            <option :value="null">永久</option>
          </select>
        </div>
        <UButton size="sm" variant="secondary" :loading="clipCreating" @click="onCreateClipToken">
          创建
        </UButton>
      </div>

      <div class="mt-2 flex flex-wrap gap-3">
        <label
          v-for="scope in clipScopeOptions"
          :key="scope.id"
          class="flex items-center gap-1.5 text-[11px]"
          :class="scope.id === 'read' ? 'text-fg-tertiary' : 'text-fg-secondary'"
        >
          <input
            type="checkbox"
            :checked="clipTokenScopes.includes(scope.id)"
            :disabled="scope.id === 'read'"
            @change="toggleClipScope(scope.id)"
          />
          <span>{{ scope.label }}</span>
        </label>
      </div>

      <div v-if="clipNewToken" class="mt-2 rounded border border-green-500/30 bg-green-500/5 p-2">
        <p class="text-[10px] text-green-600">新 Token（只显示这一次）：</p>
        <div class="mt-1 flex items-center gap-2">
          <code class="min-w-0 flex-1 truncate text-[11px] text-fg-primary">{{
            clipNewToken
          }}</code>
          <button
            type="button"
            class="rounded px-2 py-1 text-[10px] text-brand-600 hover:bg-surface-hover"
            @click="copyClipField(clipNewToken ?? '', 'Token')"
          >
            复制
          </button>
        </div>
      </div>

      <ul v-if="clipTokens.length > 0" class="mt-2 space-y-1">
        <li
          v-for="tok in clipTokens"
          :key="tok.id"
          class="flex items-center justify-between gap-2 rounded border border-line-subtle px-2 py-1 text-[11px]"
        >
          <div class="min-w-0">
            <span class="font-medium text-fg-primary">{{ tok.name }}</span>
            <span class="ml-1 text-fg-tertiary">
              {{ tok.scopes.join(' / ') }} ·
              {{ tok.expiresAt ? new Date(tok.expiresAt).toLocaleDateString() + ' 到期' : '永久' }}
              <template v-if="tok.revokedAt"> · 已撤销</template>
              <template v-else-if="tok.expired"> · 已过期</template>
            </span>
          </div>
          <button
            v-if="!tok.revokedAt"
            type="button"
            class="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-red-500 hover:bg-red-500/10"
            @click="onRevokeClipToken(tok.id)"
          >
            撤销
          </button>
        </li>
      </ul>
    </div>

    <!-- I-11：鉴权失败与来源（内存审计，重启清空） -->
    <div class="mt-3 rounded-md border border-line-subtle bg-surface-0 p-3">
      <div class="flex items-center justify-between gap-2">
        <h4 class="text-[11px] font-medium text-fg-primary">鉴权与来源</h4>
        <span class="text-[10px] text-fg-tertiary">
          成功 {{ clipAudit.clients.length }} 个来源 · 失败/封禁 {{ clipAudit.events.length }} 次
        </span>
      </div>
      <p v-if="clipAudit.clients.length === 0" class="mt-1 text-[11px] text-fg-tertiary">
        还没有带正确 Token 的请求。扩展首次连接后会显示在这里。
      </p>
      <ul v-else class="mt-1 space-y-0.5 text-[11px] text-fg-secondary">
        <li v-for="c in clipAudit.clients.slice(0, 3)" :key="c.remote">
          <span class="text-fg-primary">{{ c.remote }}</span>
          · {{ c.count }} 次 · 最近 {{ new Date(c.lastSeen).toLocaleTimeString() }}
        </li>
      </ul>
      <p v-if="clipRecentEvents.length > 0" class="mt-2 text-[10px] leading-4 text-fg-tertiary">
        最近失败：
        <span v-for="(e, i) in clipRecentEvents" :key="i">
          {{ new Date(e.at).toLocaleTimeString() }} {{ e.remote }} {{ e.path
          }}{{ Number(i) < clipRecentEvents.length - 1 ? '；' : '' }}
        </span>
      </p>
    </div>
  </section>
</template>
