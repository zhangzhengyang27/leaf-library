<script setup lang="ts">
import UButton from '@components/ui/UButton.vue'
import { useSettingsIntegrations } from '../../settings/useSettingsIntegrations'

const { eagleBusy, eagleMsg, eagleConflict, eagleIncludeOriginals, onImportEagle, onExportEagle } =
  useSettingsIntegrations({})
</script>

<template>
  <div class="app-scroll h-full overflow-y-auto p-5">
    <section class="mx-auto max-w-3xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">Eagle 互操作</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        直接读取 Eagle 的 <code>.library</code> 文件夹或
        <code>.eaglepack</code> 包：保留文件夹层级、标签、评分、来源 URL、描述与标注（Eagle
        只存纯文本，Leaf 额外保留区域框 / 时间点）；同名路径默认跳过，也可只回填元数据。导出为
        store-only zip，可在 Eagle 与其他 Leaf 库之间往返。
      </p>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UButton
          size="sm"
          variant="secondary"
          :loading="eagleBusy === 'import'"
          @click="onImportEagle(false)"
        >
          导入 Eagle 库…
        </UButton>
        <UButton
          size="sm"
          variant="secondary"
          :loading="eagleBusy === 'pack'"
          @click="onImportEagle(true)"
        >
          导入 eaglepack…
        </UButton>
        <label class="flex items-center gap-1.5 text-[11px] text-fg-secondary">
          <input v-model="eagleConflict" type="radio" value="skip" />
          重复跳过
        </label>
        <label class="flex items-center gap-1.5 text-[11px] text-fg-secondary">
          <input v-model="eagleConflict" type="radio" value="update" />
          重复项回填元数据
        </label>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <UButton
          size="sm"
          variant="secondary"
          :loading="eagleBusy === 'export'"
          @click="onExportEagle"
        >
          导出 eaglepack…
        </UButton>
        <label class="flex items-center gap-1.5 text-[11px] text-fg-secondary">
          <input v-model="eagleIncludeOriginals" type="checkbox" />
          打包原图（关闭则只出清单，体积小、不可直接回导）
        </label>
      </div>

      <p v-if="eagleMsg" class="mt-3 whitespace-pre-wrap text-[11px] text-fg-secondary">
        {{ eagleMsg }}
      </p>
    </section>
  </div>
</template>
