<script setup lang="ts">
import { NButton, NSwitch, NSelect, NInput } from 'naive-ui'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import type { ImportDuplicatePolicy } from '@shared/importTypes'
import { IMPORT_POLICY_OPTIONS } from '../photos/composables/importPolicy'
import AppIcon from '@components/AppIcon.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const {
  watchedEnabled,
  toggleWatchedEnabled,
  importPolicy,
  setImportPolicy,
  metadataKeywordsAsTags,
  toggleMetadataKeywordsAsTags,
  addWatchedFolder,
  watchedFolders,
  removeWatchedFolder,
  clipboardWatchEnabled,
  toggleClipboardWatch,
  clipboardWatchPaused,
  toggleClipboardPaused,
  clipboardExcludedApps,
  clipboardExcludedBusy,
  saveClipboardExcludedApps
} = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">启用自动导入</h3>
      <NSwitch
        size="small"
        :value="watchedEnabled"
        aria-label="启用自动导入"
        @update:value="toggleWatchedEnabled"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      “自动导入”功能可监控指定的文件夹，发现新文件后自动导入素材库。设置之后，只需将文件放入被监控的文件夹，Leaf
      便会自动将这些文件导入到素材库中。
    </p>
    <p class="mt-1 text-2xs leading-5 text-fg-tertiary">
      C-06 语义说明：这是“只增不改”的导入模式——库里已有素材不会被删除、重命名或跟随源文件夹变化；
      需要反向同步请手动处理。
    </p>

    <div class="mt-4 rounded-md border border-line-subtle bg-surface-1 p-3">
      <label class="mb-1.5 block text-xs font-medium text-fg-primary" for="import-policy">
        C-14 重复导入策略
      </label>
      <NSelect
        id="import-policy"
        :value="importPolicy"
        size="small"
        :options="IMPORT_POLICY_OPTIONS"
        class="w-full"
        @update:value="(v: ImportDuplicatePolicy) => setImportPolicy(v)"
      />
      <p class="mt-1.5 text-2xs leading-5 text-fg-tertiary">
        {{ IMPORT_POLICY_OPTIONS.find((o) => o.value === importPolicy)?.description }}
      </p>
    </div>

    <div class="mt-4 flex items-center justify-between gap-4 border-t border-line-subtle pt-3">
      <div class="min-w-0">
        <p class="text-xs font-medium text-fg-primary">读取元数据关键字为标签</p>
        <p class="mt-0.5 text-2xs leading-5 text-fg-tertiary">
          导入图片时读取 IPTC Keywords / SupplementalCategories 与 XMP dc:subject
          关键字，自动映射为素材标签（最多 50 个，不区分大小写去重）；Windows XP
          关键字同样支持。已有标签不受影响。
        </p>
      </div>
      <NSwitch
        size="small"
        :value="metadataKeywordsAsTags"
        aria-label="读取元数据关键字为标签"
        @update:value="toggleMetadataKeywordsAsTags"
      />
    </div>

    <template v-if="watchedEnabled">
      <NButton
        class="mt-4 flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left text-xs text-fg-primary transition-colors duration-fast hover:bg-surface-hover"
        @click="addWatchedFolder"
      >
        <AppIcon icon="preferences/ic-watch-folder" :size="15" class="shrink-0 text-fg-secondary" />
        <span class="flex-1">添加监视的文件夹...</span>
        <AppIcon icon="preferences/ic-next" :size="12" class="text-fg-muted" />
      </NButton>
      <div
        v-for="folder in watchedFolders"
        :key="folder"
        class="flex items-center gap-2 rounded-md px-1 py-1.5 text-xs hover:bg-surface-hover"
      >
        <AppIcon icon="preferences/ic-folder" :size="15" class="shrink-0 text-fg-secondary" />
        <span class="min-w-0 flex-1 truncate text-fg-primary" :title="folder">
          {{ folder }}
        </span>
        <NButton
          class="shrink-0 text-xs text-fg-brand hover:underline"
          @click="removeWatchedFolder(folder)"
        >
          停止监控
        </NButton>
      </div>
      <p v-if="watchedFolders.length === 0" class="mt-1 px-1 text-2xs text-fg-tertiary">
        还没有监控文件夹，点击上方「添加监视的文件夹...」开始。
      </p>
    </template>
  </section>

  <!-- F8：剪贴板常驻监听（Eagle「监听剪贴板」） -->
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">监听剪贴板</h3>
      <NSwitch
        size="small"
        :value="clipboardWatchEnabled"
        aria-label="监听剪贴板"
        @update:value="toggleClipboardWatch"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      开启后，复制到剪贴板的文件路径或图片会自动导入素材库（系统通知提醒）。应用内复制素材操作不会被重复导入。
    </p>
    <div
      v-if="clipboardWatchEnabled"
      class="mt-3 flex items-center justify-between border-t border-line-subtle pt-3"
    >
      <div>
        <p class="text-xs text-fg-primary">暂停导入</p>
        <p class="mt-0.5 text-2xs text-fg-tertiary">
          暂停期间复制的内容不会补导入；托盘菜单也可切换。
        </p>
      </div>
      <NSwitch
        size="small"
        :value="clipboardWatchPaused"
        aria-label="暂停剪贴板导入"
        @update:value="toggleClipboardPaused"
      />
    </div>
    <div v-if="clipboardWatchEnabled" class="mt-3 border-t border-line-subtle pt-3">
      <p class="text-xs text-fg-primary">排除应用</p>
      <p class="mt-0.5 text-2xs text-fg-tertiary">
        前台是这些应用时不自动导入（如密码管理器、聊天工具）。填进程名，每行一个，例如
        <code class="rounded bg-surface-0 px-1">KeePassXC</code>；Windows 可不带
        <code class="rounded bg-surface-0 px-1">.exe</code>。
      </p>
      <NInput
        v-model:value="clipboardExcludedApps"
        type="textarea"
        :autosize="{ minRows: 3, maxRows: 8 }"
        class="mt-2 w-full font-mono"
        placeholder="KeePassXC&#10;1Password&#10;WeChat"
      />
      <div class="mt-2">
        <NButton size="small" :loading="clipboardExcludedBusy" @click="saveClipboardExcludedApps">
          保存排除清单
        </NButton>
      </div>
    </div>
  </section>
</template>
