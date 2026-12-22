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
          class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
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
        <p v-if="parentAlbumId" class="mt-1 text-2xs text-fg-muted">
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
        v-model:color-hue="colorHue"
        v-model:min-file-size-kb="minFileSizeKb"
        v-model:max-file-size-kb="maxFileSizeKb"
        v-model:min-duration-sec="minDurationSec"
        v-model:max-duration-sec="maxDurationSec"
        v-model:source-url="sourceUrl"
        v-model:folder-ids="folderIds"
        v-model:folder-exclude-ids="folderExcludeIds"
        v-model:mod-from="modFrom"
        v-model:mod-to="modTo"
        v-model:description-keyword="descriptionKeyword"
        v-model:tag-logic="tagLogic"
        v-model:tag-names-text="tagNamesText"
        v-model:ratio-w="ratioW"
        v-model:ratio-h="ratioH"
        v-model:resolution-min-sel="resolutionMinSel"
        v-model:max-width="maxWidth"
        v-model:max-height="maxHeight"
        v-model:exclude-keyword="excludeKeyword"
        v-model:semantic-query="semanticQuery"
        v-model:imp-from="impFrom"
        v-model:imp-to="impTo"
        v-model:taken-from="takenFrom"
        v-model:taken-to="takenTo"
        v-model:close-hex="closeHex"
        v-model:close-accuracy="closeAccuracy"
        v-model:ext-exclude-text="extExcludeText"
        v-model:untagged-only="untaggedOnly"
        v-model:thumb-failed-only="thumbFailedOnly"
        v-model:annotation-filter-sel="annotationFilterSel"
        v-model:name-begins-with="nameBeginsWith"
        v-model:name-ends-with="nameEndsWith"
        v-model:name-regex="nameRegex"
        v-model:description-content-sel="descriptionContentSel"
        v-model:imported-within-days="importedWithinDays"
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
      <p v-if="unownedLabels.length > 0" class="mb-2 text-2xs text-warning-500">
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
  KIND_LABELS,
  annotationFilterSel,
  closeAccuracy,
  closeHex,
  colorHue,
  countError,
  descriptionContentSel,
  descriptionKeyword,
  excludeKeyword,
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
  parentAlbumId,
  parentCandidates,
  ratingsExclude,
  ratingsInclude,
  ratioH,
  ratioW,
  resolutionMinSel,
  rowRegexError,
  selectedKinds,
  selectedTagIds,
  semanticQuery,
  semanticReady,
  shapesExclude,
  shapesInclude,
  sourceUrl,
  tagLogic,
  tagNamesText,
  takenFrom,
  takenTo,
  thumbFailedOnly,
  toggleFormat,
  toggleKind,
  toggleRating,
  toggleShape,
  toggleTag,
  topLevelRegexError,
  unownedLabels,
  untaggedOnly
} = useSmartAlbumModal(props, emit)
</script>
