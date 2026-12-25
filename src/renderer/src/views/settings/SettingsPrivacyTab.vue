<script setup lang="ts">
import { NSwitch, NButton } from 'naive-ui'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  actions,
  goPrivacySettings,
  searchAliasOn,
  toggleSearchAlias,
  searchAnalyticsOn,
  toggleSearchAnalytics,
  searchAnalyticsStats,
  resetSearchAnalytics,
  telemetryOptions,
  telemetryMode,
  onSelectTelemetry,
  crashReporting,
  onToggleCrashReporting,
  crashCount
} = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">启用密码锁</h3>
      <NSwitch
        size="small"
        :value="actions.lockEnabled.value"
        aria-label="启用密码锁"
        title="前往素材库设置密码锁"
        @update:value="goPrivacySettings"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      密码锁可保护您的内容在您不在时不被窥视。在密码锁设置完成后，可以通过菜单
      「Leaf」→「锁定」进行上锁。
      {{ actions.lockEnabled.value ? '当前已启用——进入素材库需解锁。' : '当前未启用。' }}
    </p>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between gap-3">
      <h3 class="text-xs font-medium text-fg-primary">数据库加密状态</h3>
      <span class="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-3xs text-amber-600"
        >当前：未加密</span
      >
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      素材库数据库、缩略图缓存与原文件都是明文，依赖系统账户与磁盘权限保护；
      「密码锁」只拦截界面和本地接口读取，<strong class="text-fg-secondary">不等于磁盘加密</strong
      >。
    </p>
    <p class="mt-1 text-2xs leading-5 text-fg-tertiary">
      建议开启系统全盘加密（BitLocker / FileVault），敏感库放在加密卷；备份已支持 AES-256-GCM 与
      SHA256 校验。SQLCipher/加密容器的取舍见
      <code class="rounded bg-surface-1 px-1 py-0.5 text-3xs">docs/数据库加密评估-2026-12.md</code
      >。
    </p>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">搜索别名与纠错</h3>
      <NSwitch
        size="small"
        :value="searchAliasOn"
        aria-label="启用搜索别名与纠错"
        @update:value="toggleSearchAlias"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      开启后支持拼音全拼/首字母（lo → logo、chengshi → 城市）、常见繁简互转、
      海报/标志等中英同义词，以及零结果时的一次拼写纠错。关闭后只按原词匹配。
    </p>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">本地搜索质量记录</h3>
      <NSwitch
        size="small"
        :value="searchAnalyticsOn"
        aria-label="记录本地搜索质量"
        @update:value="toggleSearchAnalytics"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      只在本机记录查询词、结果数、是否点开，以及零结果后有没有改写；不记素材内容、
      文件路径或账号信息，最多 500 条。用于以后改搜索排序，关闭后立即停止写入。
    </p>
    <div class="mt-3 grid grid-cols-5 gap-2 text-center">
      <div class="rounded-md bg-surface-1 px-2 py-2">
        <p class="text-sm font-medium tabular-nums text-fg-primary">
          {{ searchAnalyticsStats.total }}
        </p>
        <p class="text-3xs text-fg-tertiary">查询</p>
      </div>
      <div class="rounded-md bg-surface-1 px-2 py-2">
        <p class="text-sm font-medium tabular-nums text-fg-primary">
          {{ searchAnalyticsStats.zero }}
        </p>
        <p class="text-3xs text-fg-tertiary">零结果</p>
      </div>
      <div class="rounded-md bg-surface-1 px-2 py-2">
        <p class="text-sm font-medium tabular-nums text-fg-primary">
          {{ searchAnalyticsStats.clicked }}
        </p>
        <p class="text-3xs text-fg-tertiary">点开</p>
      </div>
      <div class="rounded-md bg-surface-1 px-2 py-2">
        <p class="text-sm font-medium tabular-nums text-fg-primary">
          {{ searchAnalyticsStats.rewrites }}
        </p>
        <p class="text-3xs text-fg-tertiary">零结果后改写</p>
      </div>
      <div class="rounded-md bg-surface-1 px-2 py-2">
        <p class="text-sm font-medium tabular-nums text-fg-primary">
          {{ Math.round(searchAnalyticsStats.recoveryRate * 100) }}%
        </p>
        <p class="text-3xs text-fg-tertiary">改写后命中</p>
      </div>
    </div>
    <NButton
      class="mt-3 text-2xs text-fg-tertiary underline-offset-2 hover:text-fg-primary hover:underline"
      @click="resetSearchAnalytics"
    >
      清空本地记录
    </NButton>
  </section>

  <section
    class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4"
    data-testid="privacy-diagnostics"
  >
    <h3 class="text-xs font-medium text-fg-primary">上报与诊断</h3>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      Leaf 采用本地优先策略：日志与错误分析默认只保存在本机，不上传到任何服务器；
      崩溃报告默认关闭，开启后也只写本地文件；「远程」模式当前为占位，行为等同本地，不会联网上报。
    </p>
    <div class="mt-3 grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">日志模式</span>
      <div
        class="flex flex-wrap items-center gap-x-6 gap-y-2"
        role="radiogroup"
        aria-label="日志模式"
      >
        <NButton
          v-for="opt in telemetryOptions"
          :key="opt.id"
          role="radio"
          :aria-checked="telemetryMode === opt.id"
          class="flex items-center gap-1.5 text-xs text-fg-primary"
          :title="opt.description"
          @click="onSelectTelemetry(opt.id)"
        >
          <span
            class="flex size-3.5 items-center justify-center rounded-full border"
            :class="telemetryMode === opt.id ? 'border-brand-500' : 'border-line-strong'"
          >
            <span
              class="size-1.5 rounded-full"
              :class="telemetryMode === opt.id ? 'bg-brand-500' : ''"
            />
          </span>
          {{ opt.label }}
        </NButton>
      </div>
    </div>
    <div class="mt-1 flex items-start justify-between gap-4 border-t border-line-subtle py-2">
      <div class="min-w-0">
        <span class="text-xs text-fg-secondary">本地崩溃报告（默认关闭）</span>
        <p class="mt-0.5 text-2xs leading-5 text-fg-tertiary">
          开启后主进程崩溃只写本地 JSON（错误栈 + 最近 100 条脱敏日志，保留 10
          份），不上传；当前已生成 {{ crashCount }} 份，可在「开发者选项」中打开目录或随诊断包提供。
        </p>
      </div>
      <NSwitch
        size="small"
        :value="crashReporting"
        aria-label="本地崩溃报告"
        @update:value="onToggleCrashReporting"
      />
    </div>
  </section>
</template>
