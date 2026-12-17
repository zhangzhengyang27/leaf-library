<script setup lang="ts">
import UButton from '@components/ui/UButton.vue'
import UProgress from '@components/ui/UProgress.vue'
import { useSettingsMigration } from '../../settings/useSettingsMigration'

const {
  migrationTarget,
  migrationName,
  migrationBusy,
  migrationMsg,
  migrationProgress,
  migratedLibraryId,
  pickMigrationTarget,
  migrationPercent,
  runMigration,
  switchToMigrated
} = useSettingsMigration({})

const PHASE_LABEL: Record<string, string> = {
  scan: '扫描文件',
  copy: '复制文件',
  verify: '校验数据库',
  done: '完成'
}
</script>

<template>
  <div class="app-scroll h-full overflow-y-auto p-5">
    <section class="mx-auto max-w-3xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">整库迁移到移动磁盘</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        把当前库的数据库、素材、缩略图、标注与裁切参数完整复制到移动磁盘，并注册成新库。数据库用一致性快照导出并做
        integrity_check；迁移完成后需手动确认再重启切换，原库不会被删除。
      </p>

      <div class="mt-4 space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="w-20 shrink-0 text-xs text-fg-muted">目标文件夹</span>
          <span class="min-w-0 flex-1 truncate text-xs text-fg-primary">
            {{ migrationTarget || '尚未选择（请选择 U 盘 / 移动硬盘上的空目录）' }}
          </span>
          <UButton
            size="sm"
            variant="secondary"
            :disabled="migrationBusy"
            @click="pickMigrationTarget"
          >
            选择…
          </UButton>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="w-20 shrink-0 text-xs text-fg-muted">新库名称</span>
          <input
            v-model="migrationName"
            type="text"
            aria-label="新库名称"
            class="h-8 min-w-0 flex-1 rounded-md border border-line-default bg-surface-1 px-2.5 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
          />
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            size="sm"
            variant="primary"
            :loading="migrationBusy"
            :disabled="!migrationTarget || migrationBusy"
            @click="runMigration"
          >
            开始迁移
          </UButton>
          <UButton v-if="migratedLibraryId" size="sm" variant="secondary" @click="switchToMigrated">
            切换到新库并重启
          </UButton>
        </div>
      </div>

      <div v-if="migrationProgress" class="mt-4">
        <div class="mb-1 flex items-center justify-between text-[11px] text-fg-secondary">
          <span>{{ PHASE_LABEL[migrationProgress.phase] ?? migrationProgress.phase }}</span>
          <span>{{ migrationPercent() }}%</span>
        </div>
        <UProgress :value="migrationPercent()" />
        <p v-if="migrationProgress.file" class="mt-1 truncate text-[10px] text-fg-muted">
          {{ migrationProgress.file }}
        </p>
      </div>

      <p v-if="migrationMsg" class="mt-4 whitespace-pre-wrap text-[11px] text-fg-secondary">
        {{ migrationMsg }}
      </p>
    </section>
  </div>
</template>
