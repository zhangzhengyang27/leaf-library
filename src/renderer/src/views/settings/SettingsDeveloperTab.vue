<script setup lang="ts">
import { NButton } from 'naive-ui'
import { toRefs } from 'vue'
import { exiftoolSourceLabel } from '@shared/mediaTools'
import type { SettingsCtx } from './settingsCtx'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  onOpenLogPreview,
  onExportDiagnostics,
  crashCount,
  onOpenCrashDir,
  gotoTab,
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
    <h3 class="mb-3 text-xs font-medium text-fg-primary">日志与诊断</h3>
    <div
      class="flex items-center justify-between gap-4 rounded-md border border-line-subtle bg-surface-1 px-3 py-2"
    >
      <p class="text-2xs leading-5 text-fg-tertiary">
        日志模式与本地崩溃报告开关已统一到「隐私与数据」页管理（本地优先、默认不上报）。
      </p>
      <NButton size="small" @click="gotoTab('privacy')">前往隐私与数据</NButton>
    </div>
    <div class="mt-2 flex items-center justify-between py-1.5">
      <span class="text-xs text-fg-secondary">导出日志</span>
      <NButton size="small" @click="onOpenLogPreview">预览并导出</NButton>
    </div>
    <div class="flex items-center justify-between py-1.5">
      <div class="min-w-0">
        <span class="text-xs text-fg-secondary">诊断包</span>
        <p class="mt-0.5 text-2xs text-fg-tertiary">
          运行环境 + 脱敏日志 + 数据库体量与 quick_check
        </p>
      </div>
      <NButton size="small" @click="onExportDiagnostics">导出</NButton>
    </div>
    <div class="flex items-center justify-between py-1.5">
      <span class="text-xs text-fg-secondary">崩溃包（{{ crashCount }}）</span>
      <NButton size="small" quaternary @click="onOpenCrashDir">打开目录</NButton>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">数据目录</h3>
    <div class="flex items-center justify-between gap-4 py-1.5">
      <div class="min-w-0">
        <p class="text-xs text-fg-primary">库文件</p>
        <p class="mt-0.5 truncate text-2xs text-fg-tertiary" :title="systemInfo?.dbPath">
          {{ systemInfo?.dbPath || '…' }}
        </p>
      </div>
      <NButton size="small" @click="onOpenDataDir">打开目录</NButton>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="mb-3 flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">性能</h3>
      <NButton size="small" quaternary :loading="perfLoading" @click="loadPerfStats">
        刷新
      </NButton>
    </div>
    <div v-if="perfStats" class="grid grid-cols-2 gap-2 text-2xs text-fg-secondary">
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
    <p v-else class="text-2xs text-fg-tertiary">点「刷新」采样当前进程与库体积。</p>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      10 万条搜索基准在 CI 的 bench job 跑（p95 / 插入吞吐 / 堆增量超阈值即红）；
      这里只反映当前会话，不写入磁盘。
    </p>
    <div
      class="mt-3 rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-2xs text-fg-secondary"
    >
      <div class="mb-1 flex items-center justify-between">
        <span class="text-fg-tertiary">视频引擎（FFmpeg）</span>
        <NButton size="small" quaternary @click="loadFfmpegInfo">重新探测</NButton>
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
      <NButton
        size="small"
        quaternary
        :loading="exiftoolBusy === 'probe'"
        :disabled="!!exiftoolBusy"
        data-testid="exiftool-probe"
        @click="onProbeExiftool"
      >
        一键探测
      </NButton>
    </div>
    <div class="rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-2xs leading-5">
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
        <NButton
          size="small"
          secondary
          :loading="exiftoolBusy === 'pick'"
          :disabled="!!exiftoolBusy"
          data-testid="exiftool-pick"
          @click="onPickExiftool"
        >
          浏览…
        </NButton>
        <NButton
          size="small"
          type="primary"
          :loading="exiftoolBusy === 'save'"
          :disabled="!!exiftoolBusy"
          data-testid="exiftool-save"
          @click="onSaveExiftoolPath"
        >
          保存并探测
        </NButton>
        <NButton
          v-if="exiftoolCapabilities?.configuredExiftoolPath"
          size="small"
          quaternary
          :disabled="!!exiftoolBusy"
          data-testid="exiftool-reset"
          @click="onResetExiftoolPath"
        >
          恢复自动探测
        </NButton>
      </div>
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-muted">
      探测顺序：设置指定路径 → 环境变量 LEAF_EXIFTOOL_PATH → 应用资源目录 exiftool/ → 系统 PATH。
    </p>
  </section>

  <p class="pb-1 text-center text-2xs text-fg-muted">Leaf · v{{ appVersion }} · 本地优先 / 开源</p>
</template>
