<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import UButton from '@components/ui/UButton.vue'
import USwitch from '@components/ui/USwitch.vue'
import { exiftoolSourceLabel } from '@shared/mediaTools'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  telemetryOptions,
  telemetryMode,
  onSelectTelemetry,
  onOpenLogPreview,
  onExportDiagnostics,
  crashReporting,
  onToggleCrashReporting,
  crashCount,
  onOpenCrashDir,
  systemInfo,
  onOpenDataDir,
  perfLoading,
  loadPerfStats,
  perfStats,
  formatBytes,
  loadFfmpegInfo,
  ffmpegInfo,
  exiftoolCapabilities,
  exiftoolPathInput,
  exiftoolBusy,
  onPickExiftool,
  onSaveExiftoolPath,
  onResetExiftoolPath,
  onProbeExiftool,
  appVersion
} = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">日志</h3>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">日志模式</span>
      <div class="flex items-center gap-10">
        <button
          v-for="opt in telemetryOptions"
          :key="opt.id"
          type="button"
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
        </button>
      </div>
    </div>
    <div class="flex items-center justify-between py-1.5">
      <span class="text-xs text-fg-secondary">导出日志</span>
      <UButton size="sm" variant="secondary" @click="onOpenLogPreview">预览并导出</UButton>
    </div>
    <div class="flex items-center justify-between py-1.5">
      <div class="min-w-0">
        <span class="text-xs text-fg-secondary">诊断包</span>
        <p class="mt-0.5 text-[11px] text-fg-tertiary">
          运行环境 + 脱敏日志 + 数据库体量与 quick_check
        </p>
      </div>
      <UButton size="sm" variant="secondary" @click="onExportDiagnostics">导出</UButton>
    </div>
    <div class="flex items-start justify-between gap-4 border-t border-line-subtle py-2">
      <div class="min-w-0">
        <span class="text-xs text-fg-secondary">本地崩溃报告</span>
        <p class="mt-0.5 text-[11px] leading-5 text-fg-tertiary">
          默认关闭。开启后主进程崩溃只写本地 JSON（错误栈 + 最近 100 条脱敏日志， 保留 10
          份），不上传；可在诊断时随包提供。
        </p>
      </div>
      <USwitch
        size="sm"
        :model-value="crashReporting"
        aria-label="本地崩溃报告"
        @update:model-value="onToggleCrashReporting"
      />
    </div>
    <div class="flex items-center justify-between py-1.5">
      <span class="text-xs text-fg-secondary">崩溃包（{{ crashCount }}）</span>
      <UButton size="sm" variant="ghost" @click="onOpenCrashDir">打开目录</UButton>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">数据目录</h3>
    <div class="flex items-center justify-between gap-4 py-1.5">
      <div class="min-w-0">
        <p class="text-xs text-fg-primary">库文件</p>
        <p class="mt-0.5 truncate text-[11px] text-fg-tertiary" :title="systemInfo?.dbPath">
          {{ systemInfo?.dbPath || '…' }}
        </p>
      </div>
      <UButton size="sm" variant="secondary" @click="onOpenDataDir">打开目录</UButton>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="mb-3 flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">性能</h3>
      <UButton size="sm" variant="ghost" :loading="perfLoading" @click="loadPerfStats">
        刷新
      </UButton>
    </div>
    <div v-if="perfStats" class="grid grid-cols-2 gap-2 text-[11px] text-fg-secondary">
      <div class="rounded-md bg-surface-1 px-3 py-2">
        <span class="block text-fg-tertiary">主进程内存</span>
        {{ formatBytes(perfStats.rssBytes) }}（堆 {{ formatBytes(perfStats.heapUsedBytes) }}）
      </div>
      <div class="rounded-md bg-surface-1 px-3 py-2">
        <span class="block text-fg-tertiary">CPU（进程均值）</span>
        {{ perfStats.cpuPercent.toFixed(1) }}%
      </div>
      <div class="rounded-md bg-surface-1 px-3 py-2">
        <span class="block text-fg-tertiary">数据库</span>
        {{ formatBytes(perfStats.dbBytes) }}
        <span v-if="perfStats.walBytes > 0">+ WAL {{ formatBytes(perfStats.walBytes) }}</span>
      </div>
      <div class="rounded-md bg-surface-1 px-3 py-2">
        <span class="block text-fg-tertiary">素材数</span>
        {{ perfStats.photoCount.toLocaleString() }}
      </div>
    </div>
    <p v-else class="text-[11px] text-fg-tertiary">点「刷新」采样当前进程与库体积。</p>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      10 万条搜索基准在 CI 的 bench job 跑（p95 / 插入吞吐 / 堆增量超阈值即红）；
      这里只反映当前会话，不写入磁盘。
    </p>
    <div
      class="mt-3 rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-[11px] text-fg-secondary"
    >
      <div class="mb-1 flex items-center justify-between">
        <span class="text-fg-tertiary">视频引擎（FFmpeg）</span>
        <UButton size="sm" variant="ghost" @click="loadFfmpegInfo">重新探测</UButton>
      </div>
      <p v-if="ffmpegInfo">
        {{ ffmpegInfo.version ? `v${ffmpegInfo.version}` : '未识别版本' }} · AV1 解码{{
          ffmpegInfo.av1Decode ? '可用' : '不可用'
        }}
        · HDR 色调映射{{ ffmpegInfo.hdrTonemap ? '可用' : '不可用' }}
        <span class="block truncate text-fg-muted" :title="ffmpegInfo.path">{{
          ffmpegInfo.path
        }}</span>
        <span v-if="ffmpegInfo.error" class="text-amber-600">{{ ffmpegInfo.error }}</span>
      </p>
      <p v-else class="text-fg-muted">探测中…</p>
    </div>
  </section>

  <section
    class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4"
    data-testid="settings-exiftool"
  >
    <div class="mb-3 flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">媒体工具（ExifTool · 可选）</h3>
      <UButton
        size="sm"
        variant="ghost"
        :loading="exiftoolBusy === 'probe'"
        :disabled="!!exiftoolBusy"
        data-testid="exiftool-probe"
        @click="onProbeExiftool"
      >
        一键探测
      </UButton>
    </div>
    <div class="rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-[11px] leading-5">
      <p
        v-if="exiftoolCapabilities"
        :class="exiftoolCapabilities.exiftoolAvailable ? 'text-success' : 'text-fg-tertiary'"
        data-testid="exiftool-status"
      >
        {{ exiftoolCapabilities.exiftoolAvailable ? '已检测到 ExifTool' : '未检测到 ExifTool' }}
        <template v-if="exiftoolCapabilities.exiftoolAvailable">
          · 来源：{{ exiftoolSourceLabel(exiftoolCapabilities.exiftoolSource) }}
        </template>
      </p>
      <p v-else class="text-fg-muted">正在检测…</p>
      <p
        v-if="exiftoolCapabilities?.exiftoolPath"
        class="mt-0.5 truncate text-fg-muted"
        :title="exiftoolCapabilities.exiftoolPath"
      >
        {{ exiftoolCapabilities.exiftoolPath }}
      </p>
      <p class="mt-1 text-fg-tertiary">
        用于图片元数据无损清理；未检测到时自动回退 Sharp 重编码。应用不随包捆绑 ExifTool。
      </p>
    </div>
    <div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
      <input
        v-model="exiftoolPathInput"
        type="text"
        class="min-w-0 flex-1 rounded-md border border-line-default bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary placeholder:text-fg-muted focus:border-brand-500 focus:outline-none"
        placeholder="留空自动探测；可填写 exiftool.exe 完整路径"
        aria-label="ExifTool 可执行文件路径"
        data-testid="exiftool-path-input"
        @keydown.enter.prevent="onSaveExiftoolPath"
      />
      <div class="flex flex-wrap items-center gap-1.5">
        <UButton
          size="sm"
          variant="secondary"
          :loading="exiftoolBusy === 'pick'"
          :disabled="!!exiftoolBusy"
          data-testid="exiftool-pick"
          @click="onPickExiftool"
        >
          浏览…
        </UButton>
        <UButton
          size="sm"
          variant="primary"
          :loading="exiftoolBusy === 'save'"
          :disabled="!!exiftoolBusy"
          data-testid="exiftool-save"
          @click="onSaveExiftoolPath"
        >
          保存并探测
        </UButton>
        <UButton
          v-if="exiftoolCapabilities?.configuredExiftoolPath"
          size="sm"
          variant="ghost"
          :disabled="!!exiftoolBusy"
          data-testid="exiftool-reset"
          @click="onResetExiftoolPath"
        >
          恢复自动探测
        </UButton>
      </div>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-muted">
      探测顺序：设置指定路径 → 环境变量 LEAF_EXIFTOOL_PATH → 应用资源目录 exiftool/ → 系统 PATH。
    </p>
  </section>

  <p class="pb-1 text-center text-[11px] text-fg-muted">
    Leaf · v{{ appVersion }} · 本地优先 / 开源
  </p>
</template>
