<script setup lang="ts">
import { NButton } from 'naive-ui'
import { useSettingsBackup } from '../../settings/useSettingsBackup'

const { metadataBusy, metadataMsg, onExportMetadata, onImportMetadata } = useSettingsBackup({})
</script>

<template>
  <div class="app-scroll h-full overflow-y-auto p-5">
    <section class="mx-auto max-w-3xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">元数据清单导出与回填</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        导出全库清单（id、路径、评分、收藏、描述、标签等）供 Excel / 脚本审计或迁移；导入时按 id →
        绝对路径 → 唯一文件名匹配已有素材，只回填评分 / 收藏 / 描述 /
        标签，不新建素材、不搬文件夹。CSV 支持中文表头，字段按列名识别。
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-2">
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
      <p v-if="metadataMsg" class="mt-3 whitespace-pre-wrap text-[11px] text-fg-secondary">
        {{ metadataMsg }}
      </p>
    </section>
  </div>
</template>
