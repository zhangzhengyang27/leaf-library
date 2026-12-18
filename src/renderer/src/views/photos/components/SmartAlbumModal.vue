<template>
  <NModal
    :show="true"
    preset="card"
    :bordered="false"
    :style="{ width: '512px' }"
    @update:show="
      (v: boolean) => {
        if (!v) $emit('close')
      }
    "
  >
    <template #header>
      <span class="flex items-center gap-2">
        <AppIcon icon="ic_smart-folder" />
        {{ album ? '编辑智能文件夹' : '新增智能文件夹' }}
      </span>
    </template>

    <div class="space-y-4">
      <div>
        <label class="mb-1 block text-xs text-fg-muted">名称</label>
        <input
          v-model="name"
          type="text"
          placeholder="例如：大尺寸截图、五星级照片..."
          class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary focus:outline-none focus:border-brand-500"
        />
      </div>

      <!-- M4 嵌套智能夹：父级选择（根级或任意非自身后代的智能夹）。
           求值语义：子级命中 = 子级规则 AND 全部祖先规则（Eagle 口径）；
           环在这里由候选集排除，主进程 repo 再兜一道 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">父级智能夹</label>
        <select
          v-model="parentAlbumId"
          class="h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
        >
          <option :value="null">（根级 · 不嵌套）</option>
          <option v-for="c in parentCandidates" :key="c.id" :value="c.id">
            {{ '\u3000'.repeat(c.depth) }}{{ c.name }}
          </option>
        </select>
        <p v-if="parentAlbumId" class="mt-1 text-[11px] text-fg-muted">
          该夹将嵌套在父级之下：需要同时满足父级（及其全部上级）的规则才会命中。
        </p>
      </div>

      <!-- 标签（全部包含） -->
      <div v-if="availableTags.length > 0">
        <label class="mb-1 block text-xs text-fg-muted">
          匹配模式<span v-if="groups.length > 0">（基础条件与各条件组之间）</span>
        </label>
        <select
          v-model="matchMode"
          class="mb-3 h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
        >
          <option value="all">所有条件满足</option>
          <option value="any">任一条件满足</option>
        </select>

        <label class="mb-1 block text-xs text-fg-muted">包含标签（全部满足）</label>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="t in availableTags"
            :key="t.id"
            :class="[
              'px-2.5 py-1 rounded-full text-xs border transition-colors',
              selectedTagIds.includes(t.id)
                ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                : 'border-line-default text-fg-secondary hover:border-brand-400'
            ]"
            @click="toggleTag(t.id)"
          >
            {{ t.name }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <!-- 收藏 + 评分 -->
        <label class="flex items-center gap-2 text-sm text-fg-primary">
          <input v-model="favorite" type="checkbox" class="accent-brand-500" />
          仅收藏
        </label>
        <div class="flex items-center gap-2 text-sm text-fg-primary">
          <span class="text-xs text-fg-muted">最低评分</span>
          <select
            v-model.number="minRating"
            class="flex-1 px-2 py-1.5 rounded-md border border-line-default bg-surface-1 text-sm text-fg-primary"
          >
            <option :value="0">不限</option>
            <option v-for="n in 5" :key="n" :value="n">{{ n }} 星</option>
          </select>
        </div>
      </div>

      <!-- 六期：素材类型 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">类型</label>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="k in ALL_KINDS"
            :key="k"
            :class="[
              'px-2.5 py-1 rounded-full text-xs border transition-colors',
              selectedKinds.includes(k)
                ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                : 'border-line-default text-fg-secondary hover:border-brand-400'
            ]"
            @click="toggleKind(k)"
          >
            {{ KIND_LABELS[k] }}
          </button>
        </div>
      </div>

      <!-- 格式 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">格式</label>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="f in ALL_FORMATS"
            :key="f"
            :class="[
              'px-2.5 py-1 rounded-full text-xs border transition-colors uppercase',
              formats.includes(f)
                ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                : 'border-line-default text-fg-secondary hover:border-brand-400'
            ]"
            @click="toggleFormat(f)"
          >
            {{ f }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-3 gap-3">
        <div>
          <label class="mb-1 block text-xs text-fg-muted">最小宽度 px</label>
          <input
            v-model.number="minWidth"
            type="number"
            min="0"
            class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">最小高度 px</label>
          <input
            v-model.number="minHeight"
            type="number"
            min="0"
            class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">关键词</label>
          <input
            v-model="keyword"
            type="text"
            placeholder="文件名/描述"
            class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
      </div>

      <!-- §2.B 智能夹规则补齐：主色 + 大小 + 时长 + URL + 描述 -->
      <SmartAlbumAdvancedFields
        v-model:colorHue="colorHue"
        v-model:minFileSizeKb="minFileSizeKb"
        v-model:maxFileSizeKb="maxFileSizeKb"
        v-model:minDurationSec="minDurationSec"
        v-model:maxDurationSec="maxDurationSec"
        v-model:sourceUrl="sourceUrl"
        v-model:folderIds="folderIds"
        v-model:folderExcludeIds="folderExcludeIds"
        v-model:modFrom="modFrom"
        v-model:modTo="modTo"
        v-model:descriptionKeyword="descriptionKeyword"
        v-model:tagLogic="tagLogic"
        v-model:tagNamesText="tagNamesText"
        v-model:ratioW="ratioW"
        v-model:ratioH="ratioH"
        v-model:resolutionMinSel="resolutionMinSel"
        v-model:maxWidth="maxWidth"
        v-model:maxHeight="maxHeight"
        v-model:excludeKeyword="excludeKeyword"
        v-model:semanticQuery="semanticQuery"
        v-model:impFrom="impFrom"
        v-model:impTo="impTo"
        v-model:takenFrom="takenFrom"
        v-model:takenTo="takenTo"
        v-model:closeHex="closeHex"
        v-model:closeAccuracy="closeAccuracy"
        v-model:extExcludeText="extExcludeText"
        v-model:untaggedOnly="untaggedOnly"
        v-model:thumbFailedOnly="thumbFailedOnly"
        v-model:annotationFilterSel="annotationFilterSel"
        v-model:nameBeginsWith="nameBeginsWith"
        v-model:nameEndsWith="nameEndsWith"
        v-model:nameRegex="nameRegex"
        v-model:descriptionContentSel="descriptionContentSel"
        v-model:importedWithinDays="importedWithinDays"
        :folders="folders"
        :semantic-ready="semanticReady"
        :top-level-regex-error="topLevelRegexError"
        :shapes-include="shapesInclude"
        :shapes-exclude="shapesExclude"
        :ratings-include="ratingsInclude"
        :ratings-exclude="ratingsExclude"
        :toggle-shape="toggleShape"
        :toggle-rating="toggleRating"
      />
      <!-- ── D-022 条件组（形状 v2），实现见 SmartAlbumGroupEditor.vue ── -->
      <SmartAlbumGroupEditor :groups="groups" :row-regex-error="rowRegexError" />
      <p v-if="unownedLabels.length > 0" class="mb-2 text-[11px] text-warning-500">
        这条还带着编辑器暂不支持编辑的条件，将原样保留：{{ unownedLabels.join('、') }}
      </p>

      <p class="text-xs" :class="countError ? 'text-warning-500' : 'text-fg-muted'">
        {{
          countError
            ? `实时计数失败：${countError}`
            : matchCount === null
              ? '正在计算匹配数量...'
              : `当前条件匹配 ${matchCount} 张图片`
        }}
      </p>
    </div>

    <template #footer>
      <NButton quaternary @click="$emit('close')">取消</NButton>
      <NButton
        type="primary"
        :disabled="!name.trim() || hasRegexError"
        :title="hasRegexError ? '存在非法正则表达式' : ''"
        @click="handleSave"
      >
        {{ album ? '保存' : '创建' }}
      </NButton>
    </template>
  </NModal>
</template>

<script setup lang="ts">
import { NButton, NModal } from 'naive-ui'
import AppIcon from '@components/AppIcon.vue'
import ColorPalette from './ColorPalette.vue'
import SmartAlbumAdvancedFields from './SmartAlbumAdvancedFields.vue'
import SmartAlbumGroupEditor from './SmartAlbumGroupEditor.vue'
import type { SmartAlbum, SmartAlbumRules, TagSummary } from '../../../types/photo'
import { useSmartAlbumModal } from './useSmartAlbumModal'

const props = defineProps<{
  /** 传入则为编辑模式 */
  album?: SmartAlbum | null
  /** 二十六轮：新建时预置规则（Eagle「保存筛选」→ 智能文件夹） */
  presetRules?: SmartAlbumRules | null
  availableTags: TagSummary[]
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const {
  ALL_FORMATS,
  ALL_KINDS,
  GROUP_RULE_DEFS,
  KIND_LABELS,
  MAX_GROUPS,
  MAX_GROUP_ROWS,
  RATING_OPTIONS,
  SHAPE_OPTIONS,
  TAG_LOGICS,
  addGroup,
  addRow,
  allSmartAlbums,
  annotationFilterSel,
  checkRegexPattern,
  closeAccuracy,
  closeHex,
  colorHue,
  countError,
  currentRules,
  debounceTimer,
  descriptionContentSel,
  descriptionExact,
  descriptionKeyword,
  excludeKeyword,
  extExclude,
  extExcludeText,
  favorite,
  folderExcludeIds,
  folderIds,
  folders,
  formats,
  groups,
  handleSave,
  hasRegexError,
  impFrom,
  impTo,
  importedWithinDays,
  keyword,
  matchCount,
  matchMode,
  maxDurationSec,
  maxFileSizeKb,
  maxHeight,
  maxWidth,
  minDurationSec,
  minFileSizeKb,
  minHeight,
  minRating,
  minWidth,
  modFrom,
  modTo,
  name,
  nameBeginsWith,
  nameEndsWith,
  nameRegex,
  onRowKeyChange,
  parentAlbumId,
  parentCandidates,
  passthrough,
  ratingOptionLabel,
  ratingsExclude,
  ratingsInclude,
  ratioH,
  ratioW,
  removeGroup,
  resolutionMin,
  resolutionMinSel,
  rowRegexError,
  rulesQuerySeq,
  selectedKinds,
  selectedTagIds,
  semantic,
  semanticQuery,
  semanticReady,
  shapesExclude,
  shapesInclude,
  sourceUrl,
  sourceUrlExact,
  splitList,
  tagExcludeNames,
  tagLogic,
  tagNames,
  tagNamesText,
  takenFrom,
  takenTo,
  thumbFailedOnly,
  toast,
  toggleFormat,
  toggleKind,
  toggleRating,
  toggleShape,
  toggleTag,
  topLevelRegexError,
  unownedLabels,
  untaggedOnly,
  useSemanticSearch,
  validateSmartAlbumRules
} = useSmartAlbumModal(props, emit)
</script>
