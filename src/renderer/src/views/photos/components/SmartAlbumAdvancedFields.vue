<template>
  <div>
    <label class="mb-1 block text-xs text-fg-muted">主色（色相桶）</label>
    <ColorPalette v-model="colorHue" show-clear />
  </div>

  <div class="grid grid-cols-2 gap-3 [&>*]:min-w-0">
    <div>
      <label class="mb-1 block text-xs text-fg-muted">最小文件大小 (KB)</label>
      <input
        v-model.number="minFileSizeKb"
        type="number"
        min="0"
        placeholder="不限"
        class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
      />
    </div>
    <div>
      <label class="mb-1 block text-xs text-fg-muted">最大文件大小 (KB)</label>
      <input
        v-model.number="maxFileSizeKb"
        type="number"
        min="0"
        placeholder="不限"
        class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
      />
    </div>
    <div>
      <label class="mb-1 block text-xs text-fg-muted">最短时长 (秒，视频/音频)</label>
      <input
        v-model.number="minDurationSec"
        type="number"
        min="0"
        placeholder="不限"
        class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
      />
    </div>
    <div>
      <label class="mb-1 block text-xs text-fg-muted">最长时长 (秒，视频/音频)</label>
      <input
        v-model.number="maxDurationSec"
        type="number"
        min="0"
        placeholder="不限"
        class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
      />
    </div>
  </div>

  <div class="grid grid-cols-2 gap-3 [&>*]:min-w-0">
    <div>
      <label class="mb-1 block text-xs text-fg-muted">书签来源 URL 包含</label>
      <input
        v-model="sourceUrl"
        type="text"
        placeholder="如 github.com"
        class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
      />
    </div>
    <div>
      <label class="mb-1 block text-xs text-fg-muted">所属文件夹（⌘/Ctrl 多选，不选=不限）</label>
      <select
        v-model="folderIds"
        multiple
        size="4"
        class="h-[74px] w-full rounded-md border border-line-default bg-surface-1 px-2 py-1 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
      >
        <option value="none">未分类到文件夹</option>
        <option v-for="f in folders" :key="f.id" :value="f.id">{{ f.name }}</option>
      </select>
    </div>
    <div>
      <!-- 排除文件夹：结构与所属文件夹同款（'none' = 未分类），引擎按
               matchFolderFilter exclude 语义编译（smartAlbumRules.buildSmartAlbumWhere） -->
      <label class="mb-1 block text-xs text-fg-muted">排除文件夹（⌘/Ctrl 多选，不选=不限）</label>
      <select
        v-model="folderExcludeIds"
        multiple
        size="4"
        class="h-[74px] w-full rounded-md border border-line-default bg-surface-1 px-2 py-1 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
      >
        <option value="none">未分类到文件夹</option>
        <option v-for="f in folders" :key="f.id" :value="f.id">{{ f.name }}</option>
      </select>
    </div>
    <div class="mb-3">
      <label class="mb-1 block text-xs text-fg-muted">修改日期（文件系统）</label>
      <div class="flex items-center gap-1">
        <input
          v-model="modFrom"
          type="date"
          class="h-8 w-full min-w-0 rounded-md border border-line-default bg-surface-1 px-2 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
        />
        <span class="text-fg-muted">~</span>
        <input
          v-model="modTo"
          type="date"
          class="h-8 w-full min-w-0 rounded-md border border-line-default bg-surface-1 px-2 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
        />
      </div>
    </div>
    <div class="mb-3">
      <label class="mb-1 block text-xs text-fg-muted">描述关键词</label>
      <input
        v-model="descriptionKeyword"
        type="text"
        placeholder="仅匹配描述字段"
        class="w-full px-2 py-1.5 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
      />
    </div>
  </div>

  <!-- ── G2：引擎早就支持、此前没有入口的条件 ── -->
  <fieldset class="mb-2 rounded-md border border-line-default p-2">
    <legend class="px-1 text-xs text-fg-muted">更多条件（保存筛选下发过但此前没入口）</legend>

    <div class="grid grid-cols-2 gap-3 [&>*]:min-w-0">
      <div>
        <label class="mb-1 block text-xs text-fg-muted">标签匹配逻辑（按名字那组）</label>
        <div class="flex gap-1">
          <button
            v-for="l in TAG_LOGICS"
            :key="l.key"
            type="button"
            class="rounded border px-2 py-1 text-xs"
            :class="
              tagLogic === l.key
                ? 'border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-400'
                : 'border-line-default bg-surface-1 text-fg-muted'
            "
            @click="tagLogic = l.key"
          >
            {{ l.label }}
          </button>
        </div>
        <input
          v-model="tagNamesText"
          type="text"
          placeholder="标签名，逗号分隔"
          class="mt-1 w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">形状（左键包含 / 右键排除）</label>
        <div class="flex flex-wrap gap-1">
          <button
            v-for="s in SHAPE_OPTIONS"
            :key="s.key"
            type="button"
            class="rounded border px-2 py-1 text-xs"
            :class="
              shapesInclude.includes(s.key)
                ? 'border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-400'
                : shapesExclude.includes(s.key)
                  ? 'border-danger text-danger-500 line-through'
                  : 'border-line-default bg-surface-1 text-fg-muted'
            "
            :title="`左键包含，右键排除：${s.label}`"
            @click="toggleShape(s.key, true)"
            @contextmenu.prevent="toggleShape(s.key, false)"
          >
            {{ s.label }}
          </button>
        </div>
      </div>

      <div>
        <!-- 精确评分多选（0 = 尚未评分）：交互同形状那组；引擎侧包含集优先于排除集
                 （buildSmartAlbumWhere / matchRating 同语义），同一项不会同时出现在两侧 -->
        <label class="mb-1 block text-xs text-fg-muted">评分（左键包含 / 右键排除）</label>
        <div class="flex flex-wrap gap-1">
          <button
            v-for="r in RATING_OPTIONS"
            :key="r"
            type="button"
            class="rounded border px-2 py-1 text-xs"
            :class="
              ratingsInclude.includes(r)
                ? 'border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-400'
                : ratingsExclude.includes(r)
                  ? 'border-danger text-danger-500 line-through'
                  : 'border-line-default bg-surface-1 text-fg-muted'
            "
            :title="`左键包含，右键排除：${ratingOptionLabel(r)}`"
            @click="toggleRating(r, true)"
            @contextmenu.prevent="toggleRating(r, false)"
          >
            {{ ratingOptionLabel(r) }}
          </button>
        </div>
      </div>

      <div>
        <label class="mb-1 block text-xs text-fg-muted">比例 W : H（2% 容差）</label>
        <div class="flex items-center gap-1">
          <input
            v-model.number="ratioW"
            type="number"
            min="0"
            class="w-1/2 px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
            placeholder="16"
          />
          <span class="text-fg-muted">:</span>
          <input
            v-model.number="ratioH"
            type="number"
            min="0"
            class="w-1/2 px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
            placeholder="9"
          />
        </div>
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">分辨率下限（短边）</label>
        <select
          v-model.number="resolutionMinSel"
          class="h-7 w-full rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
        >
          <option :value="0">不限</option>
          <option :value="1280">≥ 1280（1K）</option>
          <option :value="1920">≥ 1920（2K）</option>
          <option :value="3840">≥ 3840（4K）</option>
        </select>
      </div>

      <div>
        <label class="mb-1 block text-xs text-fg-muted">最大宽 / 高（超尺寸排除用）</label>
        <div class="flex items-center gap-1">
          <input
            v-model.number="maxWidth"
            type="number"
            min="0"
            placeholder="宽"
            class="w-1/2 px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
          />
          <input
            v-model.number="maxHeight"
            type="number"
            min="0"
            placeholder="高"
            class="w-1/2 px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">排除关键词（命中即排除）</label>
        <input
          v-model="excludeKeyword"
          type="text"
          placeholder="如 临时"
          class="w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
      </div>

      <!-- G1 语义条件：存的是描述文本，每次求值现算向量（存 id 等于把一次结果钉死） -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">AI 语义（按画面内容匹配）</label>
        <input
          v-model="semanticQuery"
          type="text"
          placeholder="如 红色日落的海边"
          class="w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
        <p v-if="semanticQuery.trim() && !semanticReady" class="mt-1 text-[11px] text-warning-600">
          向量模型未下载：这条条件现在会判定为「无匹配」（相册显示空）， 到 设置 › 内容识别
          下载后自动生效。
        </p>
      </div>

      <div>
        <label class="mb-1 block text-xs text-fg-muted">添加日期</label>
        <div class="flex items-center gap-1">
          <input
            v-model="impFrom"
            type="date"
            class="w-1/2 min-w-0 px-1 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
          />
          <span class="text-fg-muted">~</span>
          <input
            v-model="impTo"
            type="date"
            class="w-1/2 min-w-0 px-1 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">拍摄日期（EXIF）</label>
        <div class="flex items-center gap-1">
          <input
            v-model="takenFrom"
            type="date"
            class="w-1/2 min-w-0 px-1 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
          />
          <span class="text-fg-muted">~</span>
          <input
            v-model="takenTo"
            type="date"
            class="w-1/2 min-w-0 px-1 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
      </div>

      <div>
        <label class="mb-1 block text-xs text-fg-muted">近似色（HEX + 准确度，留空=不用）</label>
        <div class="flex items-center gap-1">
          <input
            v-model="closeHex"
            type="text"
            placeholder="#FF0000"
            class="w-1/2 px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary uppercase"
          />
          <input
            v-model.number="closeAccuracy"
            type="number"
            min="5"
            max="40"
            class="w-1/4 px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
            title="准确度（5–40，越大越严）"
          />
        </div>
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">排除扩展名（逗号分隔）</label>
        <input
          v-model="extExcludeText"
          type="text"
          placeholder="如 gif, tmp"
          class="w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
      </div>

      <label class="flex items-center gap-1.5 text-xs text-fg-secondary">
        <input v-model="untaggedOnly" type="checkbox" class="accent-brand-500" />
        仅看未标签
      </label>
      <label class="flex items-center gap-1.5 text-xs text-fg-secondary">
        <input v-model="thumbFailedOnly" type="checkbox" class="accent-brand-500" />
        仅看缩略图失败（损坏/无法解码）
      </label>

      <!-- M4 标注维（023 photo_annotations）：有/无标注两档，'不限' = 不下发 -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">标注</label>
        <select
          v-model="annotationFilterSel"
          class="h-7 w-full rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
        >
          <option value="">不限</option>
          <option value="any">有标注</option>
          <option value="none">无标注</option>
        </select>
      </div>

      <!-- ── D-023 算子补齐：开头/结尾/正则/注释有无内容/添加日期相对窗 ──
               between 四键与拍摄/修改 within 只进组编辑器（顶层沿用 min/max 对与日期区间） -->
      <div>
        <label class="mb-1 block text-xs text-fg-muted">文件名开头为</label>
        <input
          v-model="nameBeginsWith"
          type="text"
          placeholder="如 IMG_"
          class="w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">文件名结尾为</label>
        <input
          v-model="nameEndsWith"
          type="text"
          placeholder="如 .png"
          class="w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">文件名正则（JS 语法，大小写敏感）</label>
        <input
          v-model="nameRegex"
          type="text"
          placeholder="如 ^IMG_\d+\.png$"
          :class="[
            'w-full px-2 py-1 text-xs rounded border bg-surface-1 text-fg-primary',
            topLevelRegexError ? 'border-danger' : 'border-line-default'
          ]"
        />
        <p v-if="topLevelRegexError" class="mt-1 text-[11px] text-danger-500">
          {{ topLevelRegexError }}
        </p>
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">注释内容</label>
        <select
          v-model="descriptionContentSel"
          class="h-7 w-full rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
        >
          <option value="">不限</option>
          <option value="empty">没有内容</option>
          <option value="has">有内容</option>
        </select>
      </div>
      <div>
        <label class="mb-1 block text-xs text-fg-muted">添加于过去 N 天（滚动窗口）</label>
        <input
          v-model.number="importedWithinDays"
          type="number"
          min="0"
          placeholder="天数，如 7"
          class="w-full px-2 py-1 text-xs rounded border border-line-default bg-surface-1 text-fg-primary"
        />
      </div>
    </div>
  </fieldset>
</template>

<script setup lang="ts">
import ColorPalette from './ColorPalette.vue'
import type { HueBucket } from '@utils/photoColor'
import { TAG_LOGICS, SHAPE_OPTIONS, RATING_OPTIONS, ratingOptionLabel } from './smartAlbumDraft'

const colorHue = defineModel<HueBucket | null>('colorHue', { required: true })
const minFileSizeKb = defineModel<number | null>('minFileSizeKb', { required: true })
const maxFileSizeKb = defineModel<number | null>('maxFileSizeKb', { required: true })
const minDurationSec = defineModel<number | null>('minDurationSec', { required: true })
const maxDurationSec = defineModel<number | null>('maxDurationSec', { required: true })
const sourceUrl = defineModel<string>('sourceUrl', { required: true })
const folderIds = defineModel<string[]>('folderIds', { required: true })
const folderExcludeIds = defineModel<string[]>('folderExcludeIds', { required: true })
const modFrom = defineModel<string>('modFrom', { required: true })
const modTo = defineModel<string>('modTo', { required: true })
const descriptionKeyword = defineModel<string>('descriptionKeyword', { required: true })
const tagLogic = defineModel<'any' | 'all' | 'exact'>('tagLogic', { required: true })
const tagNamesText = defineModel<string>('tagNamesText', { required: true })
const ratioW = defineModel<number | null>('ratioW', { required: true })
const ratioH = defineModel<number | null>('ratioH', { required: true })
const resolutionMinSel = defineModel<number>('resolutionMinSel', { required: true })
const maxWidth = defineModel<number | null>('maxWidth', { required: true })
const maxHeight = defineModel<number | null>('maxHeight', { required: true })
const excludeKeyword = defineModel<string>('excludeKeyword', { required: true })
const semanticQuery = defineModel<string>('semanticQuery', { required: true })
const impFrom = defineModel<string>('impFrom', { required: true })
const impTo = defineModel<string>('impTo', { required: true })
const takenFrom = defineModel<string>('takenFrom', { required: true })
const takenTo = defineModel<string>('takenTo', { required: true })
const closeHex = defineModel<string>('closeHex', { required: true })
const closeAccuracy = defineModel<number>('closeAccuracy', { required: true })
const extExcludeText = defineModel<string>('extExcludeText', { required: true })
const untaggedOnly = defineModel<boolean>('untaggedOnly', { required: true })
const thumbFailedOnly = defineModel<boolean>('thumbFailedOnly', { required: true })
const annotationFilterSel = defineModel<'' | 'any' | 'none'>('annotationFilterSel', {
  required: true
})
const nameBeginsWith = defineModel<string>('nameBeginsWith', { required: true })
const nameEndsWith = defineModel<string>('nameEndsWith', { required: true })
const nameRegex = defineModel<string>('nameRegex', { required: true })
const descriptionContentSel = defineModel<'' | 'empty' | 'has'>('descriptionContentSel', {
  required: true
})
const importedWithinDays = defineModel<number | null>('importedWithinDays', { required: true })

defineProps<{
  folders: Array<{ id: string; name: string }>
  semanticReady: boolean
  topLevelRegexError: string | null
  shapesInclude: string[]
  shapesExclude: string[]
  ratingsInclude: number[]
  ratingsExclude: number[]
  toggleShape: (key: string, include: boolean) => void
  toggleRating: (r: number, include: boolean) => void
}>()
</script>
