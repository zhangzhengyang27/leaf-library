<script setup lang="ts">
import { useRouter } from 'vue-router'
import UButton from '@components/ui/UButton.vue'
import DuplicateGroupsView from '../../photos/components/DuplicateGroupsView.vue'
import DuplicateScanModal from '../../photos/components/DuplicateScanModal.vue'
import { useDuplicateScan } from '../../photos/composables/useDuplicateScan'
import { usePreview } from '../../photos/composables/usePreview'
import type { Photo } from '@renderer/types/photo'

const scan = useDuplicateScan()
const preview = usePreview()
const router = useRouter()

function startScan(mode: 'phash' | 'hash'): void {
  void scan.runDuplicateScan(mode, 'all')
}

function previewPhoto(photo: Photo): void {
  preview.openPhoto(photo)
  void router.push('/photos')
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface-0">
    <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-line-subtle px-5 py-3">
      <UButton
        size="sm"
        variant="primary"
        :loading="scan.duplicateLoading.value"
        @click="startScan('phash')"
      >
        相似图片扫描
      </UButton>
      <UButton
        size="sm"
        variant="secondary"
        :loading="scan.duplicateLoading.value"
        @click="startScan('hash')"
      >
        相同文件扫描
      </UButton>
      <UButton size="sm" variant="ghost" @click="scan.openDuplicateScan()"> 扫描设置… </UButton>
      <span class="ml-auto text-[11px] text-fg-muted">
        全部素材 · pHash 阈值 {{ scan.SIMILARITY_THRESHOLD }}
      </span>
    </div>

    <div class="app-scroll min-h-0 flex-1 overflow-y-auto">
      <DuplicateGroupsView
        :groups="scan.duplicateGroups.value"
        :loading="scan.duplicateLoading.value"
        :threshold="scan.SIMILARITY_THRESHOLD"
        :scan-label="scan.scanLabel.value"
        :ignored-count="scan.ignoredGroupCount.value"
        @remove-others="scan.handleRemoveOthers"
        @remove-all-others="scan.handleRemoveAllOthers"
        @set-keep="scan.handleSetKeep"
        @ignore-group="scan.handleIgnoreGroup"
        @restore-ignored="scan.handleRestoreIgnored"
        @export-report="scan.handleExportDuplicateReport"
        @preview-photo="previewPhoto"
        @open-scan-settings="scan.openDuplicateScan()"
      />
    </div>

    <DuplicateScanModal v-if="scan.scanModalOpen.value" @close="scan.scanModalOpen.value = false" />
  </div>
</template>
