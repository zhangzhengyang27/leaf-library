<script setup lang="ts">
import { onMounted } from 'vue'
import UButton from '@components/ui/UButton.vue'
import USwitch from '@components/ui/USwitch.vue'
import { useSettingsBackup } from '../../settings/useSettingsBackup'

const {
  backupCfg,
  backupKeep,
  backupRunning,
  backupMsg,
  loadBackupConfig,
  setBackupEnabled,
  setBackupInterval,
  setBackupKeep,
  onBackupNow,
  onOpenBackupDir,
  dbBusy,
  dbMsg,
  snapshotEstimate,
  loadSnapshotEstimate,
  onCreateSnapshot,
  onRestoreSnapshot,
  onExportDb,
  onImportDb,
  onFactoryReset
} = useSettingsBackup({})

onMounted(() => {
  void loadBackupConfig()
  void loadSnapshotEstimate()
})
</script>

<template>
  <div class="app-scroll h-full overflow-y-auto p-5">
    <div class="mx-auto max-w-3xl space-y-4">
      <section class="rounded-lg border border-line-subtle bg-surface-2 p-4">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-medium text-fg-primary">自动备份</h3>
          <USwitch
            size="sm"
            :model-value="backupCfg?.enabled ?? false"
            aria-label="自动备份"
            @update:model-value="setBackupEnabled"
          />
        </div>
        <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
          定期把数据库备份到资源库 backups/
          目录（素材引用模式下的原文件不在备份范围内）。备份在后台静默进行；有系统密钥环时自动
          AES-256-GCM 加密，并写 SHA256 manifest。
        </p>

        <template v-if="backupCfg?.enabled">
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <span class="text-xs text-fg-muted">备份频率</span>
            <button
              v-for="d in [1, 7, 30]"
              :key="d"
              type="button"
              class="rounded-md border px-2.5 py-1 text-xs transition-colors"
              :class="
                backupCfg.intervalDays === d
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                  : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
              "
              @click="setBackupInterval(d)"
            >
              {{ d === 1 ? '每天' : d === 7 ? '每周' : '每月' }}
            </button>
            <span class="ml-2 text-xs text-fg-muted">保留</span>
            <input
              v-model.number="backupKeep"
              type="number"
              min="1"
              max="100"
              aria-label="备份保留份数"
              class="h-7 w-16 rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
              @change="setBackupKeep"
            />
            <span class="text-xs text-fg-muted">份</span>
          </div>
          <p v-if="backupCfg.lastAt" class="mt-2 text-[11px] text-fg-tertiary">
            上次备份：{{ new Date(backupCfg.lastAt).toLocaleString() }}
          </p>
        </template>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <UButton size="sm" variant="secondary" :loading="backupRunning" @click="onBackupNow">
            立即备份
          </UButton>
          <UButton size="sm" variant="ghost" @click="onOpenBackupDir">打开备份目录</UButton>
        </div>
        <p v-if="backupMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
          {{ backupMsg }}
        </p>
      </section>

      <section class="rounded-lg border border-line-subtle bg-surface-2 p-4">
        <h3 class="text-xs font-medium text-fg-primary">数据库与恢复出厂</h3>
        <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
          导出单个 .db（明文，换机用）；导入支持 .db / 加密 .leafbak，导入前校验 SHA256
          并二次确认。恢复出厂会清空数据库后重启。
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <UButton size="sm" variant="secondary" :loading="dbBusy === 'export'" @click="onExportDb">
            导出数据库
          </UButton>
          <UButton size="sm" variant="secondary" :loading="dbBusy === 'import'" @click="onImportDb">
            导入数据库
          </UButton>
          <UButton
            size="sm"
            variant="ghost"
            class="text-danger"
            :loading="dbBusy === 'reset'"
            @click="onFactoryReset"
          >
            恢复出厂…
          </UButton>
        </div>
        <p v-if="dbMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
          {{ dbMsg }}
        </p>
      </section>

      <section class="rounded-lg border border-line-subtle bg-surface-2 p-4">
        <h3 class="text-xs font-medium text-fg-primary">库快照</h3>
        <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
          连同原文件、缩略图与附属目录一起备份，换机/误删可完整恢复。
          <span v-if="snapshotEstimate">
            当前约 {{ (snapshotEstimate.bytes / 1024 / 1024).toFixed(1) }} MB /
            {{ snapshotEstimate.files }} 个文件。
          </span>
          恢复前校验 SHA256，现有数据改名 `.pre-restore-*` 保留。
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <UButton
            size="sm"
            variant="secondary"
            :loading="dbBusy === 'snapshot'"
            @click="onCreateSnapshot"
          >
            创建库快照…
          </UButton>
          <UButton
            size="sm"
            variant="secondary"
            :loading="dbBusy === 'restore'"
            @click="onRestoreSnapshot"
          >
            从快照恢复…
          </UButton>
        </div>
      </section>
    </div>
  </div>
</template>
