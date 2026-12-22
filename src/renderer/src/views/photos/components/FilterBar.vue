<script setup lang="ts">
import { NButton, NInputNumber, NInput, NCheckbox, NDatePicker } from 'naive-ui'
/**
 * FilterBar · 素材库筛选条（D-011 Eagle 布局；二十六轮全面对齐 Eagle 实测筛选维度）
 * 组件逻辑见 ./useFilterBar.ts。
 */
import AppIcon from '@components/AppIcon.vue'
import SavedFiltersPopover from './SavedFiltersPopover.vue'
import WorkspaceScenesPopover from './WorkspaceScenesPopover.vue'
import DimensionPoolPopover from '@components/shell/DimensionPoolPopover.vue'
import DimensionChip from './DimensionChip.vue'
import OptionRow from './OptionRow.vue'
import FilterHintBar from './FilterHintBar.vue'
import ColorPickerPanel from './ColorPickerPanel.vue'
import TagsFilterPanel from './TagsFilterPanel.vue'
import FoldersFilterPanel from './FoldersFilterPanel.vue'
import { useFilterBar } from './useFilterBar'

const {
  DIMENSION_LABEL,
  DURATION_PRESETS,
  MOD_PRESETS,
  ORIENTATIONS,
  PANEL_LESS_DIMS,
  RATING_OPTIONS,
  RATIO_PRESETS,
  RESOLUTION_MIN,
  SHAPE_LABEL,
  SIZE_PRESETS,
  TIME_PRESET_KEYS,
  TIME_PRESET_LABEL,
  actions,
  annotationCounts,
  applyCustomRatio,
  applySavedFilterRules,
  applyWorkspaceScene,
  arrayRowState,
  buildFiltersSpec,
  chipEls,
  clearAnnotation,
  clearCustomTime,
  clearDim,
  clearDuration,
  clearFontInstalled,
  clearModified,
  clearNoteKeyword,
  clearResolution,
  clearSize,
  clearTime,
  clearUrlKeyword,
  customH,
  customW,
  dayStart,
  deleteActiveFolder,
  deleteActiveSmart,
  dimOrder,
  durationCounts,
  durationKey,
  editActiveSmart,
  ensureFilterBarVisible,
  filters,
  foldersToken,
  fontInstalledCounts,
  fontInstalledToken,
  formatCounts,
  formatRowState,
  formatSearch,
  formatToken,
  hasFilters,
  isDimActive,
  isFoldersActive,
  isRatioActive,
  isTagsActive,
  maxKb,
  minKb,
  modCounts,
  modKey,
  onDimsChanged,
  onFromDate,
  onMaxKb,
  onMinKb,
  onModFrom,
  onModTo,
  onOpenPanelEvent,
  onReorder,
  onToDate,
  openDimension,
  openTagFilter,
  persistTimer,
  photoSearch,
  pickAnnotation,
  pickDuration,
  pickFontInstalled,
  pickMod,
  pickResolution,
  pickSize,
  pickTime,
  pinned,
  pinnedOrdered,
  pool,
  ratingCounts,
  ratingLabel,
  ratingRowState,
  ratingToken,
  ratioCounts,
  ratioVisible,
  resolutionCounts,
  saveAsSmartAlbum,
  scan,
  semantic,
  semanticEnabled,
  setChipRef,
  shapeCounts,
  shapeRowState,
  shapeToken,
  showFolderActions,
  showKindChips,
  showSmartActions,
  sizeCounts,
  sizeKey,
  tab,
  tabs,
  tagsToken,
  timeCounts,
  toDateInput,
  toggleFormatExclude,
  toggleFormatInclude,
  toggleIn,
  toggleNumIn,
  togglePin,
  toggleRatingExclude,
  toggleRatingInclude,
  toggleRatioPreset,
  toggleSemanticSearch,
  toggleShapeExclude,
  toggleShapeInclude,
  unpinnedActive,
  visibleFormats
} = useFilterBar()

defineExpose({ openTagFilter })
</script>

<template>
  <div
    class="flex min-h-11 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-line-subtle bg-surface-0 px-4 py-2"
  >
    <!-- 相册/文件夹/智能夹上下文操作 -->
    <template v-if="showSmartActions">
      <span class="text-sm font-medium text-fg-primary">{{
        filters.activeSmartAlbum.value?.name
      }}</span>
      <NButton class="bar-action" @click="editActiveSmart">编辑规则</NButton>
      <NButton class="bar-action text-danger" @click="deleteActiveSmart">删除收藏夹</NButton>
    </template>
    <template v-else-if="showFolderActions">
      <!-- 二十四轮（用户反馈）：移除目录名与重命名入口（名称在面包屑/检查器，重命名走右键菜单） -->
      <NButton class="bar-action text-danger" @click="deleteActiveFolder">删除文件夹</NButton>
    </template>
    <template v-else-if="filters.isTrashView.value">
      <span class="text-sm font-medium text-fg-primary">回收站</span>
      <NButton class="bar-action text-danger" @click="actions.handleClearRecycleBin()">
        清空回收站
      </NButton>
    </template>
    <template v-else-if="filters.isDuplicateView.value">
      <span class="text-sm font-medium text-fg-primary">相似查重</span>
    </template>
    <template v-else-if="filters.isSimilarView.value">
      <span class="text-sm font-medium text-fg-primary">
        与「{{ scan.similarSourceName.value }}」相似
      </span>
    </template>

    <!-- ── 固定维度（池拖拽序 = 展示序） ── -->
    <template v-if="showKindChips">
      <template v-for="dimId in pinnedOrdered" :key="dimId">
        <!-- 颜色 -->
        <DimensionChip
          v-if="dimId === 'color'"
          :ref="setChipRef(dimId)"
          label="颜色"
          icon="context-menu/ic-filter-item-color"
          :active="!!tab.colorFilter || !!tab.colorClose"
        >
          <template #panel>
            <ColorPickerPanel />
          </template>
        </DimensionChip>

        <!-- 标签（Eagle 式双栏弹层；⌘⇧T 外部打开） -->
        <DimensionChip
          v-else-if="dimId === 'tags'"
          :ref="setChipRef(dimId)"
          label="标签"
          icon="context-menu/ic-filter-item-tag"
          :active="isTagsActive"
          :token="tagsToken"
        >
          <template #panel>
            <TagsFilterPanel />
          </template>
        </DimensionChip>

        <!-- 文件夹 -->
        <DimensionChip
          v-else-if="dimId === 'folders'"
          :ref="setChipRef(dimId)"
          label="文件夹"
          icon="context-menu/ic-filter-item-folder"
          :active="isFoldersActive"
          :token="foldersToken"
        >
          <template #panel>
            <FoldersFilterPanel />
          </template>
        </DimensionChip>

        <!-- 形状（多选 + 比例 + 自定，Eagle 形状弹层） -->
        <DimensionChip
          v-else-if="dimId === 'shape'"
          :ref="setChipRef(dimId)"
          label="形状"
          icon="context-menu/ic-filter-item-shape"
          :active="isDimActive('shape')"
          :token="shapeToken"
        >
          <template #panel>
            <div class="flex w-52 flex-col py-1">
              <OptionRow
                v-for="o in ORIENTATIONS"
                :key="o.key"
                multiselect
                :label="o.label"
                :state="shapeRowState(o.key)"
                :count="shapeCounts[o.key]"
                :title="shapeRowState(o.key) === 'exclude' ? '右键取消排除' : '左键包含 / 右键排除'"
                @pick="toggleShapeInclude(o.key)"
                @exclude="toggleShapeExclude(o.key)"
              />
              <div class="my-1 border-t border-line-subtle" />
              <template v-for="preset in RATIO_PRESETS" :key="preset.label">
                <OptionRow
                  v-if="ratioVisible(preset.label)"
                  :selected="isRatioActive(preset.ratio)"
                  :label="preset.label"
                  :count="ratioCounts[preset.label]"
                  @pick="toggleRatioPreset(preset.ratio)"
                />
              </template>
              <!-- 自定比例（Eagle「自定」行） -->
              <div class="flex items-center gap-1 px-2 py-1">
                <span class="leaf-radio" />
                <NInputNumber
                  v-model:value="customW"
                  :min="1"
                  placeholder="宽"
                  class="h-5 w-12 rounded-sm border border-line-default bg-surface-0 px-1 text-2xs text-fg-primary"
                />
                <span class="text-fg-muted">:</span>
                <NInputNumber
                  v-model:value="customH"
                  :min="1"
                  placeholder="高"
                  class="h-5 w-12 rounded-sm border border-line-default bg-surface-0 px-1 text-2xs text-fg-primary"
                />
                <NButton
                  class="h-5 rounded-sm border border-line-default px-1.5 text-3xs text-fg-secondary transition-colors duration-fast hover:border-brand-400 hover:text-fg-primary"
                  :title="customW && customH ? '应用自定义比例' : '清除比例筛选'"
                  @click="applyCustomRatio"
                >
                  {{ customW && customH ? '应用' : '清除' }}
                </NButton>
              </div>
              <FilterHintBar :esc="false" />
            </div>
          </template>
        </DimensionChip>

        <!-- 评分（精确星级复选 + 尚未评分，Eagle 评分弹层） -->
        <DimensionChip
          v-else-if="dimId === 'rating'"
          :ref="setChipRef(dimId)"
          label="评分"
          icon="context-menu/ic-filter-item-rating"
          :active="isDimActive('rating')"
          :token="ratingToken"
        >
          <template #panel>
            <div class="flex w-44 flex-col py-1">
              <OptionRow
                v-for="r in RATING_OPTIONS"
                :key="r"
                multiselect
                :label="ratingLabel(r)"
                :state="ratingRowState(r)"
                :count="ratingCounts[r] ?? 0"
                :title="ratingRowState(r) === 'exclude' ? '右键取消排除' : '左键包含 / 右键排除'"
                @pick="toggleRatingInclude(r)"
                @exclude="toggleRatingExclude(r)"
              />
            </div>
          </template>
        </DimensionChip>

        <!-- 格式（多选 + 搜索 + 提示条，Eagle 格式弹层） -->
        <DimensionChip
          v-else-if="dimId === 'format'"
          :ref="setChipRef(dimId)"
          label="格式"
          icon="context-menu/ic-filter-item-ext"
          :active="isDimActive('format')"
          :token="formatToken"
        >
          <template #panel>
            <div class="flex w-56 flex-col">
              <div class="flex items-center gap-2 border-b border-line-subtle px-3 py-2">
                <AppIcon icon="ic_search" :size="13" class="shrink-0 text-fg-muted" />
                <NInput
                  v-model:value="formatSearch"
                  placeholder="搜索..."
                  class="h-5 min-w-0 flex-1 bg-transparent text-2xs text-fg-primary"
                />
              </div>
              <div class="max-h-64 overflow-y-auto py-1 app-scroll">
                <OptionRow
                  v-for="f in visibleFormats"
                  :key="f"
                  multiselect
                  :label="f"
                  :state="formatRowState(f)"
                  :count="formatCounts[f] ?? 0"
                  :title="formatRowState(f) === 'exclude' ? '右键取消排除' : '左键包含 / 右键排除'"
                  @pick="toggleFormatInclude(f)"
                  @exclude="toggleFormatExclude(f)"
                />
                <p v-if="visibleFormats.length === 0" class="px-3 py-2 text-2xs text-fg-muted">
                  暂无格式
                </p>
              </div>
              <FilterHintBar />
            </div>
          </template>
        </DimensionChip>

        <!-- 尺寸（分辨率预设 + 计数） -->
        <DimensionChip
          v-else-if="dimId === 'resolution'"
          :ref="setChipRef(dimId)"
          label="尺寸"
          icon="context-menu/ic-filter-item-resolution"
          :active="!!tab.resolutionFilter"
        >
          <template #panel="{ close }">
            <div class="flex w-44 flex-col py-1">
              <OptionRow
                :selected="!tab.resolutionFilter"
                label="任意尺寸"
                @pick="clearResolution(close)"
              />
              <OptionRow
                v-for="r in ['1k', '2k', '4k'] as const"
                :key="r"
                :selected="tab.resolutionFilter === r"
                :label="`≥ ${r.toUpperCase()}`"
                :count="resolutionCounts[r]"
                @pick="pickResolution(r, close)"
              />
            </div>
          </template>
        </DimensionChip>

        <!-- 添加日期（预设 + 自定义区间） -->
        <DimensionChip
          v-else-if="dimId === 'time'"
          :ref="setChipRef(dimId)"
          label="添加日期"
          icon="context-menu/ic-filter-item-import"
          :active="!!tab.timeFilter || !!tab.customTime"
        >
          <template #panel="{ close }">
            <div class="flex w-72 flex-col py-1">
              <OptionRow :selected="!tab.timeFilter" label="全部时间" @pick="clearTime(close)" />
              <OptionRow
                v-for="t in TIME_PRESET_KEYS"
                :key="t"
                :selected="tab.timeFilter === t"
                :label="TIME_PRESET_LABEL[t]"
                :count="timeCounts[t]"
                @pick="pickTime(t, close)"
              />
              <div class="my-1 border-t border-line-subtle" />
              <div class="flex items-center gap-1 px-2 py-1">
                <NDatePicker
                  type="date"
                  size="small"
                  value-format="yyyy-MM-dd"
                  :formatted-value="toDateInput(tab.customTime?.[0] ?? null) || null"
                  :to="false"
                  class="min-w-0 flex-1"
                  @update:formatted-value="(v: string | null) => onFromDate(v ?? '')"
                />
                <span class="text-fg-muted">~</span>
                <NDatePicker
                  type="date"
                  size="small"
                  value-format="yyyy-MM-dd"
                  :formatted-value="toDateInput(tab.customTime?.[1] ?? null) || null"
                  :to="false"
                  class="min-w-0 flex-1"
                  @update:formatted-value="(v: string | null) => onToDate(v ?? '')"
                />
              </div>
              <NButton
                v-if="tab.customTime"
                class="mx-2 mt-0.5 text-left text-3xs text-fg-muted transition-colors duration-fast hover:text-danger"
                @click="clearCustomTime"
              >
                清除自定义区间
              </NButton>
            </div>
          </template>
        </DimensionChip>

        <!-- 大小（预设 + 自定义区间） -->
        <DimensionChip
          v-else-if="dimId === 'size'"
          :ref="setChipRef(dimId)"
          label="大小"
          icon="context-menu/ic-filter-item-size"
          :active="!!tab.sizeRange"
        >
          <template #panel="{ close }">
            <div class="flex w-52 flex-col py-1">
              <OptionRow :selected="!tab.sizeRange" label="任意大小" @pick="clearSize(close)" />
              <OptionRow
                v-for="p in SIZE_PRESETS"
                :key="p.key"
                :selected="sizeKey === p.key"
                :label="p.label"
                :count="sizeCounts[p.key]"
                @pick="pickSize(p.key, close)"
              />
              <div class="my-1 border-t border-line-subtle" />
              <div class="flex items-center gap-1 px-2 py-1">
                <NInputNumber
                  :min="0"
                  :value="minKb"
                  placeholder="最小 KB"
                  class="h-5 w-full rounded-sm border border-line-default bg-surface-0 px-1 text-3xs text-fg-primary"
                  @update:value="onMinKb"
                />
                <span class="text-fg-muted">~</span>
                <NInputNumber
                  :min="0"
                  :value="maxKb"
                  placeholder="最大 KB"
                  class="h-5 w-full rounded-sm border border-line-default bg-surface-0 px-1 text-3xs text-fg-primary"
                  @update:value="onMaxKb"
                />
              </div>
            </div>
          </template>
        </DimensionChip>

        <!-- 时长 -->
        <DimensionChip
          v-else-if="dimId === 'duration'"
          :ref="setChipRef(dimId)"
          label="时长"
          icon="context-menu/ic-filter-item-duration"
          :active="!!tab.durationRange"
        >
          <template #panel="{ close }">
            <div class="flex w-44 flex-col py-1">
              <OptionRow
                :selected="!tab.durationRange"
                label="任意时长"
                @pick="clearDuration(close)"
              />
              <OptionRow
                v-for="p in DURATION_PRESETS"
                :key="p.key"
                :selected="durationKey === p.key"
                :label="p.label"
                :count="durationCounts[p.key]"
                @pick="pickDuration(p.key, close)"
              />
            </div>
          </template>
        </DimensionChip>

        <!-- 注释（描述关键词） -->
        <DimensionChip
          v-else-if="dimId === 'notes'"
          :ref="setChipRef(dimId)"
          label="注释"
          icon="context-menu/ic-filter-item-note"
          :active="!!tab.noteKeyword"
        >
          <template #panel>
            <div class="flex w-52 flex-col gap-1 p-2">
              <NInput
                v-model:value="tab.noteKeyword"
                placeholder="描述包含…"
                class="h-6 w-full rounded-sm border border-line-default bg-surface-0 px-1.5 text-2xs text-fg-primary"
              />
              <label
                class="flex cursor-pointer items-center gap-1.5 text-2xs text-fg-secondary"
                title="开：描述与关键词完全一致才算命中（Eagle「完全相等」）"
              >
                <NCheckbox v-model:checked="tab.noteKeywordExact" />
                完全相等
              </label>
              <NButton
                v-if="tab.noteKeyword"
                class="text-left text-3xs text-fg-muted transition-colors duration-fast hover:text-danger"
                @click="clearNoteKeyword"
              >
                清除
              </NButton>
            </div>
          </template>
        </DimensionChip>

        <!-- 标注（有/无标注两档，Eagle「标注」维；计数来自客户端在场缓存） -->
        <DimensionChip
          v-else-if="dimId === 'annotations'"
          :ref="setChipRef(dimId)"
          label="标注"
          icon="context-menu/ic-filter-item-comment"
          :active="!!tab.annotationFilter"
        >
          <template #panel="{ close }">
            <div class="flex w-44 flex-col py-1">
              <OptionRow
                :selected="!tab.annotationFilter"
                label="不限"
                @pick="clearAnnotation(close)"
              />
              <OptionRow
                :selected="tab.annotationFilter === 'any'"
                label="有标注"
                :count="annotationCounts.any"
                @pick="pickAnnotation('any', close)"
              />
              <OptionRow
                :selected="tab.annotationFilter === 'none'"
                label="无标注"
                :count="annotationCounts.none"
                @pick="pickAnnotation('none', close)"
              />
            </div>
          </template>
        </DimensionChip>

        <!-- 字体状态（已安装/未安装两档；客户端比对系统字体库，计数来自共享缓存） -->
        <DimensionChip
          v-else-if="dimId === 'fontInstalled'"
          :ref="setChipRef(dimId)"
          label="字体状态"
          icon="context-menu/ic-filter-item-ext"
          :active="!!tab.fontInstalledFilter"
          :token="fontInstalledToken"
        >
          <template #panel="{ close }">
            <div class="flex w-44 flex-col py-1">
              <OptionRow
                :selected="!tab.fontInstalledFilter"
                label="不限"
                @pick="clearFontInstalled(close)"
              />
              <OptionRow
                :selected="tab.fontInstalledFilter === 'installed'"
                label="已安装"
                :count="fontInstalledCounts.installed"
                @pick="pickFontInstalled('installed', close)"
              />
              <OptionRow
                :selected="tab.fontInstalledFilter === 'notInstalled'"
                label="未安装"
                :count="fontInstalledCounts.notInstalled"
                @pick="pickFontInstalled('notInstalled', close)"
              />
            </div>
          </template>
        </DimensionChip>

        <!-- 链接（来源 URL 关键词） -->
        <DimensionChip
          v-else-if="dimId === 'url'"
          :ref="setChipRef(dimId)"
          label="链接"
          icon="context-menu/ic-filter-item-url"
          :active="!!tab.urlKeyword"
        >
          <template #panel>
            <div class="flex w-52 flex-col gap-1 p-2">
              <NInput
                v-model:value="tab.urlKeyword"
                placeholder="来源 URL 包含…"
                class="h-6 w-full rounded-sm border border-line-default bg-surface-0 px-1.5 text-2xs text-fg-primary"
              />
              <label
                class="flex cursor-pointer items-center gap-1.5 text-2xs text-fg-secondary"
                title="开：URL 与关键词完全一致才算命中（Eagle「完全相等」）"
              >
                <NCheckbox v-model:checked="tab.urlKeywordExact" />
                完全相等
              </label>
              <NButton
                v-if="tab.urlKeyword"
                class="text-left text-3xs text-fg-muted transition-colors duration-fast hover:text-danger"
                @click="clearUrlKeyword"
              >
                清除
              </NButton>
            </div>
          </template>
        </DimensionChip>

        <!-- 修改日期（预设 + 自定义区间） -->
        <DimensionChip
          v-else-if="dimId === 'modifiedDate'"
          :ref="setChipRef(dimId)"
          label="修改日期"
          icon="context-menu/ic-filter-item-modify"
          :active="!!tab.modifiedTimeRange"
        >
          <template #panel="{ close }">
            <div class="flex w-72 flex-col py-1">
              <OptionRow
                :selected="!tab.modifiedTimeRange"
                label="全部修改时间"
                @pick="clearModified(close)"
              />
              <OptionRow
                v-for="p in MOD_PRESETS"
                :key="p.key"
                :selected="modKey === p.key"
                :label="p.label"
                :count="modCounts[p.key]"
                @pick="pickMod(p.key, close)"
              />
              <div class="my-1 border-t border-line-subtle" />
              <div class="flex items-center gap-1 px-2 py-1">
                <NDatePicker
                  type="date"
                  size="small"
                  value-format="yyyy-MM-dd"
                  :formatted-value="toDateInput(tab.modifiedTimeRange?.[0] ?? null) || null"
                  :to="false"
                  class="min-w-0 flex-1"
                  @update:formatted-value="(v: string | null) => onModFrom(v ?? '')"
                />
                <span class="text-fg-muted">~</span>
                <NDatePicker
                  type="date"
                  size="small"
                  value-format="yyyy-MM-dd"
                  :formatted-value="toDateInput(tab.modifiedTimeRange?.[1] ?? null) || null"
                  :to="false"
                  class="min-w-0 flex-1"
                  @update:formatted-value="(v: string | null) => onModTo(v ?? '')"
                />
              </div>
            </div>
          </template>
        </DimensionChip>

        <!-- AI 维度：动作 chip（触发搜索模式，无取值面板）。
             激活态 = semantic.enabled 单例（TitleBar 语义开关同一状态源），翻档联动重跑查询 -->
        <NButton
          v-else-if="dimId === 'aiSemantic'"
          class="flex h-6 items-center gap-1 rounded-sm border px-1.5 text-2xs transition-colors duration-fast"
          :class="
            semanticEnabled
              ? 'border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
          "
          title="切换 AI 语义搜索（自然语言找图）"
          @click="toggleSemanticSearch"
        >
          <AppIcon icon="context-menu/ic-filter-item-semantic" :size="14" />
          语义搜索
          <span
            class="rounded-sm bg-brand-500/15 px-0.5 text-[9px] leading-3 text-brand-600 dark:text-brand-400"
            >AI</span
          >
        </NButton>
        <NButton
          v-else-if="dimId === 'aiImage'"
          class="flex h-6 items-center gap-1 rounded-sm border border-transparent px-1.5 text-2xs text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
          title="以图找图（选择外部图片，搜索引擎搜图）"
          @click="actions.reverseImageSearch()"
        >
          <AppIcon icon="context-menu/ic-filter-item-image" :size="14" />
          以图找图
          <span
            class="rounded-sm bg-brand-500/15 px-0.5 text-[9px] leading-3 text-brand-600 dark:text-brand-400"
            >AI</span
          >
        </NButton>
      </template>

      <!-- 「＋」维度池弹层（DimensionPoolPopover，与 TitleBar 漏斗同源） -->
      <DimensionPoolPopover
        :pinned="pinned"
        @toggle="togglePin"
        @open="openDimension"
        @reorder="onReorder"
      >
        <template #default="{ toggle }">
          <NButton
            class="flex h-6 items-center gap-1 rounded-sm border border-line-default px-1.5 text-2xs text-fg-secondary transition-colors duration-fast hover:border-brand-400"
            title="添加筛选维度"
            @click="toggle"
          >
            <AppIcon icon="ic-filter-add" :size="13" />
          </NButton>
        </template>
      </DimensionPoolPopover>

      <!-- 未固定但已激活的维度 → 可清除 chips -->
      <NButton
        v-for="id in unpinnedActive"
        :key="`active-${id}`"
        class="flex h-6 items-center gap-1 rounded-full border border-brand-500 bg-brand-500/10 px-2 text-2xs text-brand-600 dark:text-brand-400"
        :title="`${DIMENSION_LABEL[id]}筛选生效，点击清除`"
        @click="clearDim(id)"
      >
        {{ DIMENSION_LABEL[id] }}
        <AppIcon icon="ic-modal-close" :size="11" />
      </NButton>
    </template>

    <div class="min-w-2 flex-1" />

    <!-- 筛选预设（不依赖当前有无筛选：应用预设本身就是入口） -->
    <SavedFiltersPopover :current-rules="buildFiltersSpec()" @apply="applySavedFilterRules" />
    <!-- A-07：工作区场景 = 视图 + 布局 + 排序 + 筛选 -->
    <WorkspaceScenesPopover
      :current-rules="buildFiltersSpec()"
      :current-view="tabs.active.view"
      :current-title="tabs.active.title"
      :layout="tabs.active.layout"
      :sort-by="tabs.active.sortBy"
      @apply="applyWorkspaceScene"
    />

    <!-- ── 生效态行尾动作（Eagle：保存筛选 / 锁定筛选 / 清除全部） ── -->
    <template v-if="showKindChips && (hasFilters || tabs.filterLocked)">
      <NButton
        class="flex h-6 items-center rounded-sm px-1.5 text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
        title="保存当前筛选为智能文件夹"
        @click="saveAsSmartAlbum"
      >
        <AppIcon icon="ic-filter-saved" :size="14" />
      </NButton>
      <NButton
        class="flex h-6 items-center rounded-sm px-1.5 transition-colors duration-fast hover:bg-surface-hover"
        :class="
          tabs.filterLocked
            ? 'text-brand-600 dark:text-brand-400'
            : 'text-fg-secondary hover:text-fg-primary'
        "
        :title="tabs.filterLocked ? '已锁定：切换视图时保留筛选' : '锁定筛选（切换视图时保留）'"
        @click="tabs.toggleFilterLock()"
      >
        <AppIcon icon="ic-filter-lock" :size="14" />
      </NButton>
      <NButton
        v-if="hasFilters"
        class="flex h-6 items-center rounded-sm px-1.5 text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-danger"
        title="清除全部筛选"
        @click="tabs.clearDimensionFilters()"
      >
        <AppIcon icon="ic-filter-reset" :size="14" />
      </NButton>
    </template>
  </div>
</template>

<style scoped>
.bar-action {
  @apply h-6 rounded-sm px-1.5 text-xs text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary;
}
</style>
