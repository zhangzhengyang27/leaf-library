<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <!-- 条件组编辑器：组内连接词/组级取反在各组的头部行。旧规则没有 groups 时这里为空，形状不变 -->
  <div>
    <div class="mb-1 flex items-center justify-between">
      <label class="block text-xs text-fg-muted">条件组</label>
      <button
        type="button"
        class="rounded border border-line-default px-2 py-0.5 text-xs text-fg-secondary hover:border-brand-400 disabled:opacity-50"
        :disabled="groups.length >= MAX_GROUPS"
        :title="groups.length >= MAX_GROUPS ? `最多 ${MAX_GROUPS} 个条件组` : ''"
        @click="addGroup"
      >
        + 添加条件组
      </button>
    </div>

    <fieldset
      v-for="(g, gi) in groups"
      :key="gi"
      class="mb-2 rounded-md border border-line-default p-2"
    >
      <div class="mb-2 flex items-center gap-2">
        <span class="shrink-0 text-xs text-fg-muted">组 {{ gi + 1 }}</span>
        <select
          v-model="g.match"
          title="组内连接词"
          class="h-7 rounded border border-line-default bg-surface-1 px-1 text-xs text-fg-primary"
        >
          <option value="all">组内全部满足</option>
          <option value="any">组内任一满足</option>
        </select>
        <label
          class="flex items-center gap-1 text-xs text-fg-secondary"
          title="整组取反：这组条件都不满足才算命中"
        >
          <input v-model="g.not" type="checkbox" class="accent-brand-500" />
          不满足此组
        </label>
        <button
          type="button"
          class="ml-auto rounded border border-line-default px-2 py-0.5 text-xs text-fg-muted hover:border-danger hover:text-danger-500"
          @click="removeGroup(gi)"
        >
          删除组
        </button>
      </div>

      <div class="space-y-1.5">
        <div v-for="(row, ri) in g.rows" :key="ri" class="flex flex-wrap items-center gap-1.5">
          <select
            v-model="row.key"
            class="h-7 w-36 shrink-0 rounded border border-line-default bg-surface-1 px-1 text-xs text-fg-primary"
            @change="onRowKeyChange(row)"
          >
            <option v-for="d in GROUP_RULE_DEFS" :key="d.key" :value="d.key">
              {{ d.label }}
            </option>
          </select>
          <!-- 值控件按键型分发：bool 勾选 / num 数字 / enum 下拉 / between 双输入 / text、list 文本（逗号分隔） -->
          <input
            v-if="rowDef(row.key)?.kind === 'bool'"
            v-model="row.value"
            type="checkbox"
            class="accent-brand-500"
          />
          <input
            v-else-if="rowDef(row.key)?.kind === 'num'"
            v-model.number="row.value"
            type="number"
            min="0"
            :placeholder="rowDef(row.key)?.placeholder ?? ''"
            class="h-7 w-28 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
          />
          <select
            v-else-if="rowDef(row.key)?.kind === 'enum'"
            v-model="row.value"
            class="h-7 w-36 rounded border border-line-default bg-surface-1 px-1 text-xs text-fg-primary"
          >
            <option
              v-for="o in rowDef(row.key)?.options ?? []"
              :key="String(o.value)"
              :value="o.value"
            >
              {{ o.label }}
            </option>
          </select>
          <template v-else-if="rowDef(row.key)?.kind === 'between'">
            <input
              type="number"
              min="0"
              :value="betweenParts(row)[0]"
              class="h-7 w-20 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
              placeholder="最小"
              @input="setBetweenPart(row, 0, ($event.target as HTMLInputElement).value)"
            />
            <span class="text-xs text-fg-muted">~</span>
            <input
              type="number"
              min="0"
              :value="betweenParts(row)[1]"
              class="h-7 w-20 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
              placeholder="最大"
              @input="setBetweenPart(row, 1, ($event.target as HTMLInputElement).value)"
            />
          </template>
          <input
            v-else
            v-model="row.value"
            type="text"
            :placeholder="rowDef(row.key)?.placeholder ?? ''"
            class="h-7 min-w-0 flex-1 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
          />
          <button
            type="button"
            class="shrink-0 rounded px-1 text-xs text-fg-muted hover:text-danger-500"
            title="删除这条条件"
            @click="g.rows.splice(ri, 1)"
          >
            删除
          </button>
          <!-- D-023：正则行即时校验，行内报错（禁保存在 handleSave / 保存按钮双兜底） -->
          <p v-if="rowRegexError(row)" class="w-full text-[11px] text-danger-500">
            {{ rowRegexError(row) }}
          </p>
        </div>
      </div>

      <button
        type="button"
        class="mt-1.5 text-xs text-fg-muted hover:text-brand-500 disabled:opacity-50"
        :disabled="g.rows.length >= MAX_GROUP_ROWS"
        @click="addRow(g)"
      >
        + 添加条件
      </button>
      <p v-if="groupExtraKeys(g).length > 0" class="mt-1 text-[11px] text-warning-500">
        组内还有暂不支持编辑的条件，将原样保留：{{ groupExtraKeys(g).join('、') }}
      </p>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
/* eslint-disable vue/no-mutating-props -- 组内增删直接操作父级传入的响应式草稿数组 */
import {
  GROUP_RULE_DEFS,
  MAX_GROUPS,
  MAX_GROUP_ROWS,
  DEFAULT_ROW_KEY,
  rowDef,
  groupExtraKeys,
  defaultValueFor,
  betweenParts,
  setBetweenPart,
  type GroupDraft
} from './smartAlbumDraft'

const props = defineProps<{
  groups: GroupDraft[]
  rowRegexError: (row: GroupDraft['rows'][number]) => string | null
}>()

function addGroup(): void {
  if (props.groups.length < MAX_GROUPS)
    props.groups.push({ match: 'all', not: false, rows: [], extra: {} })
}
function removeGroup(index: number): void {
  props.groups.splice(index, 1)
}
function addRow(g: GroupDraft): void {
  if (g.rows.length < MAX_GROUP_ROWS) g.rows.push({ key: DEFAULT_ROW_KEY, value: '' })
}
function onRowKeyChange(row: GroupDraft['rows'][number]): void {
  const def = rowDef(row.key)
  row.value = def ? defaultValueFor(def) : ''
}
</script>
