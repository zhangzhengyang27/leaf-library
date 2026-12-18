<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { useRouter } from 'vue-router'
import UButton from '@components/ui/UButton.vue'
import SettingsView from '../../SettingsView.vue'
import StatsView from '../../stats/index.vue'
import TagManagerView from '../../tags/index.vue'
import LibraryHealthModal from '../../photos/components/LibraryHealthModal.vue'
import OperationHistoryModal from '../../photos/components/OperationHistoryModal.vue'
import PluginCenterModal from '@components/plugins/PluginCenterModal.vue'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { usePhotoData } from '../../photos/composables/usePhotoData'
import { useToast } from '@composables/useToast'
import ActionsToolPanel from './ActionsToolPanel.vue'
import BackupToolPanel from './BackupToolPanel.vue'
import BatchOrganizePanel from './BatchOrganizePanel.vue'
import BookmarkToolPanel from './BookmarkToolPanel.vue'
import DeveloperScriptsPanel from './DeveloperScriptsPanel.vue'
import DuplicateToolPanel from './DuplicateToolPanel.vue'
import EagleToolPanel from './EagleToolPanel.vue'
import ImageToolPanel from './ImageToolPanel.vue'
import MediaToolPanel from './MediaToolPanel.vue'
import MetadataToolPanel from './MetadataToolPanel.vue'
import MigrationToolPanel from './MigrationToolPanel.vue'
import SelectionActionPanel from './SelectionActionPanel.vue'
import TaskCenterPanel from './TaskCenterPanel.vue'
import TransformToolPanel from './TransformToolPanel.vue'
import type { ToolDefinition, ToolId } from '../toolCatalog'

const props = defineProps<{ tool: ToolDefinition }>()
const emit = defineEmits<{
  'open-tool': [id: ToolId]
}>()

const router = useRouter()
const data = usePhotoData()
const tabs = useLibraryTabs()
const toast = useToast()

const pluginCenterOpen = ref(false)

const CUSTOM_PANELS: Partial<Record<ToolId, Component>> = {
  duplicates: DuplicateToolPanel,
  actions: ActionsToolPanel,
  'batch-organize': BatchOrganizePanel,
  transform: TransformToolPanel,
  'batch-rename': SelectionActionPanel,
  convert: SelectionActionPanel,
  export: SelectionActionPanel,
  metadata: MetadataToolPanel,
  backup: BackupToolPanel,
  bookmark: BookmarkToolPanel,
  'task-center': TaskCenterPanel,
  eagle: EagleToolPanel,
  migration: MigrationToolPanel,
  scripts: DeveloperScriptsPanel,
  'image-compress': ImageToolPanel,
  'image-resize': ImageToolPanel,
  'privacy-clean': ImageToolPanel,
  'video-compress': MediaToolPanel,
  'audio-convert': MediaToolPanel,
  'extract-audio': MediaToolPanel,
  'extract-frame': MediaToolPanel,
  'video-to-gif': MediaToolPanel
}

const customPanel = computed<Component | null>(() => {
  if (props.tool.settingsTab) return null
  return CUSTOM_PANELS[props.tool.id] ?? null
})

const customPanelProps = computed<Record<string, unknown>>(() => {
  if (
    props.tool.id === 'batch-rename' ||
    props.tool.id === 'convert' ||
    props.tool.id === 'export' ||
    props.tool.id === 'image-compress' ||
    props.tool.id === 'image-resize' ||
    props.tool.id === 'privacy-clean' ||
    props.tool.id === 'video-compress' ||
    props.tool.id === 'audio-convert' ||
    props.tool.id === 'extract-audio' ||
    props.tool.id === 'extract-frame' ||
    props.tool.id === 'video-to-gif'
  ) {
    return { kind: props.tool.id }
  }
  return {}
})

async function openSmartAlbum(view: {
  missing?: boolean
  thumbFailed?: boolean
  thumbPending?: boolean
  vectorMissing?: boolean
  analysisFailed?: boolean
}): Promise<void> {
  const labels: Array<[keyof typeof view, string]> = [
    ['missing', '断链素材'],
    ['thumbFailed', '缩略图失败'],
    ['thumbPending', '缩略图待生成'],
    ['vectorMissing', '未建向量'],
    ['analysisFailed', '分析失败']
  ]
  const hit = labels.find(([key]) => view[key])
  if (!hit) return
  const name = `体检 · ${hit[1]}`
  await data.loadSmartAlbums()
  const existing = data.smartAlbums.value.find((album) => album.name === name)
  if (existing) {
    tabs.setView(`smart:${existing.id}`, name)
    await router.push('/photos')
    return
  }
  try {
    const album = await window.api.photos.createSmartAlbum(name, view)
    await data.loadSmartAlbums()
    tabs.setView(`smart:${album.id}`, name)
    await router.push('/photos')
  } catch (error) {
    toast.error('创建体检视图失败', { description: (error as Error).message })
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <!-- 偏好设置页签内嵌 -->
    <SettingsView
      v-if="tool.settingsTab && tool.id !== 'plugins'"
      :key="tool.id"
      embedded
      :embedded-tab="tool.settingsTab"
    />

    <!-- 库体检 -->
    <LibraryHealthModal
      v-else-if="tool.id === 'health'"
      embedded
      @open-duplicates="emit('open-tool', 'duplicates')"
      @open-smart-album="openSmartAlbum"
    />

    <!-- 操作历史 -->
    <OperationHistoryModal v-else-if="tool.id === 'history'" embedded />

    <!-- 统计面板 -->
    <div v-else-if="tool.id === 'stats'" class="app-scroll h-full overflow-y-auto">
      <StatsView embedded />
    </div>

    <!-- 插件中心（配置页签 + 管理面板入口） -->
    <div v-else-if="tool.id === 'plugins'" class="flex h-full min-h-0 flex-col">
      <div
        class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-5 py-3"
      >
        <p class="text-xs text-fg-secondary">
          插件在隔离沙箱中运行；管理面板可添加自定义插件目录并启停插件。
        </p>
        <UButton size="sm" variant="primary" @click="pluginCenterOpen = true">
          打开插件中心
        </UButton>
      </div>
      <div class="min-h-0 flex-1">
        <SettingsView :key="tool.id" embedded embedded-tab="plugins" />
      </div>
      <PluginCenterModal v-model="pluginCenterOpen" />
    </div>

    <!-- 标签管理（整页组件内嵌，去掉自带顶栏与资源库侧栏） -->
    <TagManagerView v-else-if="tool.id === 'tags'" embedded class="min-h-0 flex-1" />

    <!-- 工具页专属面板 -->
    <component :is="customPanel" v-else-if="customPanel" :key="tool.id" v-bind="customPanelProps" />
  </div>
</template>
