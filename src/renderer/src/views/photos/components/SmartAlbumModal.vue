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
        <NInput
          v-model:value="name"
          placeholder="例如：大尺寸截图、五星级照片..."
          class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary focus:outline-none focus:border-brand-500"
        />
      </div>

      <!-- M4 嵌套智能夹：父级选择（根级或任意非自身后代的智能夹）。
           求值语义：子级命中 = 子级规则 AND 全部祖先规则（Eagle 口径）；
           环在这里由候选集排除，主进程 repo 再兜一道 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">父级智能夹</label>
        <NSelect
          :value="parentAlbumId ?? '__root__'"
          size="small"
          :options="[
            { label: '（根级 · 不嵌套）', value: '__root__' },
            ...parentCandidates.map((c) => ({
              label: '\u3000'.repeat(c.depth) + c.name,
              value: c.id
            }))
          ]"
          class="w-full"
          @update:value="(v: string) => (parentAlbumId = v === '__root__' ? null : v)"
        />
        <p v-if="parentAlbumId" class="mt-1 text-[11px] text-fg-muted">
          该夹将嵌套在父级之下：需要同时满足父级（及其全部上级）的规则才会命中。
        </p>
      </div>

      <!-- 标签（全部包含） -->
      <div v-if="availableTags.length > 0">
        <label class="mb-1 block text-xs text-fg-muted">
          匹配模式<span v-if="groups.length > 0">（基础条件与各条件组之间）</span>
        </label>
        <NSelect
          v-model:value="matchMode"
          size="small"
          :options="[
            { label: '所有条件满足', value: 'all' },
            { label: '任一条件满足', value: 'any' }
          ]"
          class="mb-3 w-full"
        />

        <label class="mb-1 block text-xs text-fg-muted">包含标签（全部满足）</label>
        <div class="flex flex-wrap gap-1.5">
          <NButton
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
          </NButton>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <!-- 收藏 + 评分 -->
        <label class="flex items-center gap-2 text-sm text-fg-primary">
          <NCheckbox v-model:checked="favorite" />
          仅收藏
        </label>
        <div class="flex items-center gap-2 text-sm text-fg-primary">
          <span class="text-xs text-fg-muted">最低评分</span>
          <NSelect
            v-model:value="minRating"
            size="small"
            :options="[
              { label: '不限', value: 0 },
              ...[1, 2, 3, 4, 5].map((n) => ({ label: n + ' 星', value: n }))
            ]"
            class="min-w-0 flex-1"
          />
        </div>
      </div>

      <!-- 六期：素材类型 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">类型</label>
        <div class="flex flex-wrap gap-1.5">
          <NButton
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
          </NButton>
        </div>
      </div>

      <!-- 格式 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">格式</label>
        <div class="flex flex-wrap gap-1.5">
          <NButton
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
          </NButton>
        </div>
      </div>

      <div class="grid grid-cols-3 gap-3">
        <div>
          <label class="mb-1 block text-xs text-fg-muted">最小宽度 px</label>
          <NInputNumber
            v-model:value="minWidth"
            :min="0"
            class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">最小高度 px</label>
          <NInputNumber
            v-model:value="minHeight"
            :min="0"
            class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">关键词</label>
          <NInput
            v-model:value="keyword"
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
import { NButton, NModal, NInput, NCheckbox, NInputNumber, NSelect } from 'naive-ui'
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
