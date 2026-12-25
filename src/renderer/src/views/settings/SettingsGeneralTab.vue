<script setup lang="ts">
import {
  NButton,
  NSwitch,
  NProgress,
  NInputNumber,
  NCheckbox,
  NInput,
  NRadio,
  NRadioGroup,
  NSelect
} from 'naive-ui'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import type { DisplayColorProfile } from '@shared/colorManagement'
import { SUPPORTED_LOCALES } from '@renderer/i18n'
import { TRASH_RETENTION_OPTIONS } from '../photos/composables/trashRetention'
import SettingsProxySection from './SettingsProxySection.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  gotoTab,
  gotoAnchor,
  themeSwatches,
  theme,
  onSelectTheme,
  colorProfileOptions,
  displayColorProfile,
  displayColorProfileSaving,
  displayRestartRequired,
  onSelectDisplayColorProfile,
  onRestartForDisplayColorProfile,
  t,
  locale,
  updateChannel,
  onSetUpdateChannel,
  appVersion,
  statusText,
  updateStatus,
  updateError,
  updateProgress,
  canCheck,
  onCheckUpdate,
  canDownload,
  onDownload,
  canInstall,
  onInstall,
  openUpdateDownload,
  scanningMissing,
  onScanMissing,
  onRepairMovedLibrary,
  missingTotal,
  migrating,
  onRelinkMissingFromFolder,
  onMoveMissingToTrash,
  onMigrateConfirm,
  storageMsg,
  migrationTarget,
  migrationBusy,
  pickMigrationTarget,
  migrationName,
  runMigration,
  migratedLibraryId,
  switchToMigrated,
  migrationProgress,
  migrationPercent,
  migrationMsg,
  trashRetentionDays,
  setTrashRetention,
  backupCfg,
  setBackupEnabled,
  setBackupInterval,
  backupKeep,
  setBackupKeep,
  backupRunning,
  onBackupNow,
  onOpenBackupDir,
  dbBusy,
  onExportDb,
  onImportDb,
  onFactoryReset,
  dbMsg,
  snapshotEstimate,
  onCreateSnapshot,
  onRestoreSnapshot,
  backupMsg,
  metadataBusy,
  onExportMetadata,
  onImportMetadata,
  metadataMsg,
  eagleBusy,
  onImportEagle,
  eagleConflict,
  onExportEagle,
  eagleIncludeOriginals,
  eagleMsg
} = toRefs(props.ctx)
async function replayOnboarding(): Promise<void> {
  try {
    await window.api.preferences.resetOnboarding()
    window.location.reload()
  } catch {
    /* 偏好写失败时保持当前页面 */
  }
}
</script>

<template>
  <!-- A-02：新用户最常见的三个去处，避免在 13 个页签里翻 -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-2 text-xs font-medium text-fg-primary">推荐设置</h3>
    <p class="mb-3 text-2xs leading-relaxed text-fg-muted">
      第一次使用？先看这三项；其余设置都可以保持默认。
    </p>
    <div class="grid grid-cols-3 gap-2">
      <NButton
        class="rounded-lg border border-line-subtle bg-surface-1 px-3 py-2.5 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover"
        @click="gotoTab('autoimport')"
      >
        <span class="block text-2xs font-medium text-fg-primary">导入与监控</span>
        <span class="mt-0.5 block text-3xs text-fg-muted">自动导入文件夹</span>
      </NButton>
      <NButton
        class="rounded-lg border border-line-subtle bg-surface-1 px-3 py-2.5 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover"
        @click="gotoTab('ai')"
      >
        <span class="block text-2xs font-medium text-fg-primary">AI 与语义搜索</span>
        <span class="mt-0.5 block text-3xs text-fg-muted">模型 / 自动打标</span>
      </NButton>
      <NButton
        class="rounded-lg border border-line-subtle bg-surface-1 px-3 py-2.5 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover"
        @click="gotoAnchor('general', 'settings-backup')"
      >
        <span class="block text-2xs font-medium text-fg-primary">自动备份</span>
        <span class="mt-0.5 block text-3xs text-fg-muted">数据库定期备份</span>
      </NButton>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">外观</h3>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">主题</span>
      <div class="flex items-center gap-2.5">
        <NButton
          v-for="sw in themeSwatches"
          :key="sw.id"
          class="size-[22px] rounded-md border transition-shadow duration-fast"
          :class="
            theme === sw.id
              ? 'border-brand-500 ring-1 ring-brand-500 ring-offset-2 ring-offset-surface-2'
              : 'border-line-strong'
          "
          :style="sw.style"
          :title="sw.label"
          :aria-label="`主题：${sw.label}`"
          @click="onSelectTheme(sw.id)"
        />
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">欢迎引导</span>
      <div class="flex items-center gap-3">
        <NButton size="small" @click="replayOnboarding">重新播放欢迎引导</NButton>
        <span class="text-2xs text-fg-tertiary">重新显示首次启动的 6 步入门引导</span>
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">{{ t('settings.language') }}</span>
      <NSelect
        v-model:value="locale"
        size="small"
        :title="t('settings.languageHint')"
        :options="SUPPORTED_LOCALES.map((l) => ({ label: t(l.labelKey), value: l.code }))"
        class="w-32"
      />
    </div>
    <div class="grid grid-cols-[96px_1fr] items-start gap-x-4 py-1.5">
      <span class="pt-1 text-xs text-fg-secondary">色彩管理</span>
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <NSelect
            :value="displayColorProfile"
            size="small"
            :disabled="displayColorProfileSaving"
            :options="colorProfileOptions.map((o) => ({ label: o.label, value: o.value }))"
            class="w-40"
            @update:value="
              (v: DisplayColorProfile) => {
                void onSelectDisplayColorProfile(v)
              }
            "
          />
          <NButton
            v-if="displayRestartRequired"
            size="small"
            type="primary"
            @click="onRestartForDisplayColorProfile()"
          >
            立即重启
          </NButton>
        </div>
        <p class="mt-1 text-2xs leading-5 text-fg-tertiary">
          {{ colorProfileOptions.find((o) => o.value === displayColorProfile)?.description }}
          <span v-if="displayRestartRequired" class="text-warning-600"> · 重启 Leaf 后生效</span>
        </p>
      </div>
    </div>
  </section>

  <SettingsProxySection />

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">更新</h3>
    <div class="mb-2 flex items-center gap-2">
      <span class="text-xs text-fg-secondary">更新通道</span>
      <NSelect
        :value="updateChannel"
        size="small"
        :options="[
          { label: '稳定版', value: 'stable' },
          { label: '测试版（含 prerelease）', value: 'beta' }
        ]"
        class="w-44"
        @update:value="
          (v: string) => {
            updateChannel = v as 'stable' | 'beta'
            onSetUpdateChannel()
          }
        "
      />
    </div>
    <div class="flex items-center justify-between gap-4 py-1.5">
      <div class="min-w-0">
        <p class="text-xs text-fg-primary">自动更新 · Leaf v{{ appVersion }}</p>
        <p class="mt-0.5 text-2xs text-fg-tertiary">{{ statusText(updateStatus) }}</p>
        <p v-if="updateStatus === 'error' && updateError" class="mt-0.5 text-2xs text-danger-600">
          {{ updateError }}
        </p>
        <NProgress
          v-if="updateStatus === 'downloading'"
          type="line"
          :percentage="updateProgress"
          class="mt-2 max-w-60"
        />
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <NButton
          v-if="canCheck()"
          size="small"
          :loading="updateStatus === 'checking'"
          @click="onCheckUpdate"
        >
          {{ updateStatus === 'checking' ? '检查中…' : '检查更新' }}
        </NButton>
        <NButton v-if="canDownload()" size="small" type="primary" @click="onDownload">
          下载
        </NButton>
        <NButton v-if="canInstall()" size="small" type="primary" @click="onInstall">
          重启安装
        </NButton>
        <NButton
          v-if="updateStatus === 'error'"
          size="small"
          quaternary
          @click="openUpdateDownload"
        >
          手动下载
        </NButton>
      </div>
    </div>
  </section>

  <!-- D-020：资源库存储（入库即拷贝，对齐 Eagle「拷贝进资源库」模型） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">资源库存储</h3>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      导入即复制一份进资源库 images/ 目录，原文件不动；此后编辑、重命名、
      清空回收站都只作用于库内副本。更早以「引用」方式入库的素材可用下方
      「迁移引用文件入库…」批量拷入（会先给出条数与体积）。
    </p>
    <div class="mt-3 flex items-center gap-2">
      <NButton size="small" :loading="scanningMissing" @click="onScanMissing">
        扫描丢失文件
      </NButton>
      <NButton size="small" quaternary @click="onRepairMovedLibrary"> 库目录已移动？修复… </NButton>
      <NButton
        v-if="missingTotal > 0"
        size="small"
        :loading="migrating"
        @click="onRelinkMissingFromFolder"
      >
        批量重新定位…
      </NButton>
      <!-- 只有扫出断链才出现：这条入口的存在意义就是处理那一堆 -->
      <NButton
        v-if="missingTotal > 0"
        size="small"
        :loading="migrating"
        @click="onMoveMissingToTrash"
      >
        把 {{ missingTotal }} 个丢失素材移入回收站
      </NButton>
      <NButton size="small" :loading="migrating" @click="onMigrateConfirm">
        迁移引用文件入库…
      </NButton>
    </div>
    <p v-if="storageMsg" class="mt-2 whitespace-pre-wrap text-2xs text-fg-secondary">
      {{ storageMsg }}
    </p>
  </section>

  <!-- K-09：整库迁移向导（U 盘 / 移动硬盘） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">迁移到 U 盘 / 移动硬盘</h3>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      把当前库的数据库、素材、缩略图、标注与裁切参数完整复制到移动磁盘，并注册成新库。
      数据库用一致性快照导出并做 integrity_check；迁移完成后需手动确认再重启切换， 原库不会被删除。
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <NInput
        :value="migrationTarget"
        readonly
        placeholder="尚未选择目标文件夹"
        class="min-w-56 flex-1"
      />
      <NButton size="small" :disabled="migrationBusy" @click="pickMigrationTarget">
        选择文件夹…
      </NButton>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <NInput v-model:value="migrationName" placeholder="新库名称" class="w-52" />
      <NButton size="small" :loading="migrationBusy" @click="runMigration"> 开始迁移 </NButton>
      <NButton v-if="migratedLibraryId" size="small" @click="switchToMigrated">
        切换并重启
      </NButton>
    </div>
    <div v-if="migrationProgress" class="mt-3">
      <div class="flex justify-between text-2xs text-fg-tertiary">
        <span>
          {{
            migrationProgress.phase === 'scan'
              ? '扫描库目录…'
              : migrationProgress.phase === 'copy'
                ? `复制 ${migrationProgress.current} / ${migrationProgress.total}`
                : migrationProgress.phase === 'verify'
                  ? '校验数据库…'
                  : '完成'
          }}
        </span>
        <span>{{ migrationPercent() }}%</span>
      </div>
      <div class="mt-1 h-1.5 w-full overflow-hidden rounded bg-surface-3">
        <div
          class="h-full bg-brand-500 transition-all"
          :style="{ width: `${migrationPercent()}%` }"
        />
      </div>
    </div>
    <p v-if="migrationMsg" class="mt-2 whitespace-pre-wrap text-2xs text-fg-secondary">
      {{ migrationMsg }}
    </p>
  </section>

  <!-- B-13：回收站保留期 -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">回收站保留期</h3>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      超过保留期的回收站素材会在下次启动/修改设置时自动清理（库内副本字节一起删）。
      默认永久保留；清理前可随时恢复。
    </p>
    <NSelect
      :value="trashRetentionDays"
      size="small"
      :options="TRASH_RETENTION_OPTIONS"
      class="mt-3 w-full max-w-48"
      @update:value="(v: number) => setTrashRetention(v)"
    />
  </section>

  <!-- F16：库定时备份 -->
  <section id="settings-backup" class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">自动备份</h3>
      <NSwitch
        size="small"
        :value="backupCfg?.enabled ?? false"
        aria-label="自动备份"
        @update:value="setBackupEnabled"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      定期把数据库备份到资源库 backups/
      目录（素材引用模式下的原文件不在备份范围内）。备份在后台静默进行，不阻塞素材操作。
      有系统密钥环时自动 AES-256-GCM 加密（仅当前系统用户可恢复）；同时写 SHA256
      manifest，导入前会校验。
    </p>
    <template v-if="backupCfg?.enabled">
      <div class="mt-3 flex items-center gap-2">
        <span class="text-xs text-fg-muted">备份频率</span>
        <NButton
          v-for="d in [1, 7, 30]"
          :key="d"
          class="rounded-md border px-2.5 py-1 text-xs transition-colors"
          :class="
            backupCfg.intervalDays === d
              ? 'border-brand-500 bg-brand-500/10 text-brand-600'
              : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
          "
          @click="setBackupInterval(d)"
        >
          {{ d === 1 ? '每天' : d === 7 ? '每周' : '每月' }}
        </NButton>
        <span class="ml-2 text-xs text-fg-muted">保留</span>
        <NInputNumber
          v-model:value="backupKeep"
          :min="1"
          :max="100"
          class="h-7 w-16 px-2 text-xs rounded-md border border-line-default bg-surface-1 text-fg-primary"
          @change="setBackupKeep"
        />
        <span class="text-xs text-fg-muted">份</span>
      </div>
      <p v-if="backupCfg.lastAt" class="mt-2 text-2xs text-fg-tertiary">
        上次备份：{{ new Date(backupCfg.lastAt).toLocaleString() }}
      </p>
    </template>
    <div class="mt-3 flex items-center gap-2">
      <NButton size="small" :loading="backupRunning" @click="onBackupNow"> 立即备份 </NButton>
      <NButton size="small" quaternary @click="onOpenBackupDir">打开备份目录</NButton>
    </div>
    <div class="mt-3 border-t border-line-subtle pt-3">
      <p class="text-2xs leading-5 text-fg-tertiary">
        整库迁移：导出单个 .db（明文，换机用）；导入支持 .db / 加密 .leafbak，导入前校验 SHA256
        并二次确认。恢复出厂会清空数据库后重启。
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <NButton size="small" :loading="dbBusy === 'export'" @click="onExportDb">
          导出数据库
        </NButton>
        <NButton size="small" :loading="dbBusy === 'import'" @click="onImportDb">
          导入数据库
        </NButton>
        <NButton
          size="small"
          quaternary
          class="text-danger"
          :loading="dbBusy === 'reset'"
          @click="onFactoryReset"
        >
          恢复出厂…
        </NButton>
      </div>
      <p v-if="dbMsg" class="mt-2 whitespace-pre-wrap text-2xs text-fg-secondary">
        {{ dbMsg }}
      </p>
    </div>
    <div class="mt-3 border-t border-line-subtle pt-3">
      <p class="text-2xs leading-5 text-fg-tertiary">
        库快照：连同原文件、缩略图与附属目录一起备份，换机/误删可完整恢复。
        <span v-if="snapshotEstimate">
          当前约 {{ (snapshotEstimate.bytes / 1024 / 1024).toFixed(1) }} MB /
          {{ snapshotEstimate.files }} 个文件。
        </span>
        恢复前校验 SHA256，现有数据改名 `.pre-restore-*` 保留。
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <NButton size="small" :loading="dbBusy === 'snapshot'" @click="onCreateSnapshot">
          创建库快照…
        </NButton>
        <NButton size="small" :loading="dbBusy === 'restore'" @click="onRestoreSnapshot">
          从快照恢复…
        </NButton>
      </div>
    </div>
    <p v-if="backupMsg" class="mt-2 whitespace-pre-wrap text-2xs text-fg-secondary">
      {{ backupMsg }}
    </p>
  </section>

  <!-- M-04：元数据清单（CSV/JSON 导出 + 回填） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">元数据清单</h3>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      导出全库清单（id、路径、评分、收藏、描述、标签等）供 Excel/脚本审计或迁移； 导入时按 id →
      绝对路径 → 唯一文件名匹配已有素材，只回填评分/收藏/描述/标签， 不新建素材、不搬文件夹。CSV
      支持中文表头，字段按列名识别。
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <NButton size="small" :loading="metadataBusy === 'csv'" @click="onExportMetadata('csv')">
        导出 CSV
      </NButton>
      <NButton size="small" :loading="metadataBusy === 'json'" @click="onExportMetadata('json')">
        导出 JSON
      </NButton>
      <NButton size="small" :loading="metadataBusy === 'import'" @click="onImportMetadata">
        导入并回填…
      </NButton>
    </div>
    <p v-if="metadataMsg" class="mt-2 whitespace-pre-wrap text-2xs text-fg-secondary">
      {{ metadataMsg }}
    </p>
  </section>

  <!-- M-01 / M-02：Eagle 互操作 -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="text-xs font-medium text-fg-primary">Eagle 迁移</h3>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      直接读取 Eagle 的 <code>.library</code> 文件夹或
      <code>.eaglepack</code> 包：保留文件夹层级、标签、评分、来源 URL、描述与 标注（Eagle
      只存纯文本，Leaf 额外保留区域框/时间点）；同名路径默认跳过， 也可只回填元数据。导出为
      store-only zip，可在 Eagle 与其他 Leaf 库之间往返。
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <NButton size="small" :loading="eagleBusy === 'import'" @click="onImportEagle(false)">
        导入 Eagle 库…
      </NButton>
      <NButton size="small" :loading="eagleBusy === 'pack'" @click="onImportEagle(true)">
        导入 eaglepack…
      </NButton>
      <NRadioGroup v-model:value="eagleConflict" size="small">
        <NRadio value="skip">重复跳过</NRadio>
        <NRadio value="update">重复项回填元数据</NRadio>
      </NRadioGroup>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <NButton size="small" :loading="eagleBusy === 'export'" @click="onExportEagle">
        导出 eaglepack…
      </NButton>
      <label class="flex items-center gap-1.5 text-2xs text-fg-secondary">
        <NCheckbox v-model:checked="eagleIncludeOriginals" />
        打包原图（关闭则只出清单，体积小、不可直接回导）
      </label>
    </div>
    <p v-if="eagleMsg" class="mt-2 whitespace-pre-wrap text-2xs text-fg-secondary">
      {{ eagleMsg }}
    </p>
  </section>
</template>
