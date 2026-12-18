<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <!-- 条件组编辑器：组内连接词/组级取反在各组的头部行。旧规则没有 groups 时这里为空，形状不变 -->
  <div>
    <div class="mb-1 flex items-center justify-between">
      <label class="block text-xs text-fg-muted">条件组</label>
      <NButton
        class="rounded border border-line-default px-2 py-0.5 text-xs text-fg-secondary hover:border-brand-400 disabled:opacity-50"
        :disabled="groups.length >= MAX_GROUPS"
        :title="groups.length >= MAX_GROUPS ? `最多 ${MAX_GROUPS} 个条件组` : ''"
        @click="addGroup"
      >
        + 添加条件组
      </NButton>
    </div>

    <fieldset
      v-for="(g, gi) in groups"
      :key="gi"
      class="mb-2 rounded-md border border-line-default p-2"
    >
      <div class="mb-2 flex items-center gap-2">
        <span class="shrink-0 text-xs text-fg-muted">组 {{ gi + 1 }}</span>
        <NSelect
          v-model:value="g.match"
          size="small"
          title="组内连接词"
          :options="[
            { label: '组内全部满足', value: 'all' },
            { label: '组内任一满足', value: 'any' }
          ]"
          class="w-36"
        />
        <label
          class="flex items-center gap-1 text-xs text-fg-secondary"
          title="整组取反：这组条件都不满足才算命中"
        >
          <NCheckbox v-model:checked="g.not" />
          不满足此组
        </label>
        <NButton
          class="ml-auto rounded border border-line-default px-2 py-0.5 text-xs text-fg-muted hover:border-danger hover:text-danger-500"
          @click="removeGroup(gi)"
        >
          删除组
        </NButton>
      </div>

      <div class="space-y-1.5">
        <div v-for="(row, ri) in g.rows" :key="ri" class="flex flex-wrap items-center gap-1.5">
          <NSelect
            :value="row.key"
            size="small"
            :options="GROUP_RULE_DEFS.map((d) => ({ label: d.label, value: d.key }))"
            class="w-36 shrink-0"
            @update:value="
              (v: string) => {
                row.key = v as typeof row.key
                onRowKeyChange(row)
              }
            "
          />
          <!-- 值控件按键型分发：bool 勾选 / num 数字 / enum 下拉 / between 双输入 / text、list 文本（逗号分隔） -->
          <NCheckbox
            v-if="rowDef(row.key)?.kind === 'bool'"
            :checked="row.value === true"
            @update:checked="(v: boolean) => (row.value = v)"
          />
          <NInputNumber
            v-else-if="rowDef(row.key)?.kind === 'num'"
            :value="typeof row.value === 'number' ? row.value : null"
            :min="0"
            :placeholder="rowDef(row.key)?.placeholder ?? ''"
            class="h-7 w-28 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
            @update:value="(v: number | null) => (row.value = v ?? 0)"
          />
          <NSelect
            v-else-if="rowDef(row.key)?.kind === 'enum'"
            :value="
              typeof row.value === 'string' || typeof row.value === 'number' ? row.value : null
            "
            size="small"
            :options="
              (rowDef(row.key)?.options ?? []).map((o) => ({ label: o.label, value: o.value }))
            "
            class="w-36"
            @update:value="(v: string | number) => (row.value = v)"
          />
          <template v-else-if="rowDef(row.key)?.kind === 'between'">
            <NInputNumber
              :min="0"
              :value="toNumOrNull(betweenParts(row)[0])"
              class="h-7 w-20 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
              placeholder="最小"
              @update:value="
                (v: number | null) => setBetweenPart(row, 0, v === null ? '' : String(v))
              "
            />
            <span class="text-xs text-fg-muted">~</span>
            <NInputNumber
              :min="0"
              :value="toNumOrNull(betweenParts(row)[1])"
              class="h-7 w-20 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
              placeholder="最大"
              @update:value="
                (v: number | null) => setBetweenPart(row, 1, v === null ? '' : String(v))
              "
            />
          </template>
          <NInput
            v-else
            :value="row.value === null || row.value === undefined ? '' : String(row.value)"
            :placeholder="rowDef(row.key)?.placeholder ?? ''"
            class="h-7 min-w-0 flex-1 rounded border border-line-default bg-surface-1 px-2 text-xs text-fg-primary"
            @update:value="(v: string) => (row.value = v)"
          />
          <NButton
            class="shrink-0 rounded px-1 text-xs text-fg-muted hover:text-danger-500"
            title="删除这条条件"
            @click="g.rows.splice(ri, 1)"
          >
            删除
          </NButton>
          <!-- D-023：正则行即时校验，行内报错（禁保存在 handleSave / 保存按钮双兜底） -->
          <p v-if="rowRegexError(row)" class="w-full text-[11px] text-danger-500">
            {{ rowRegexError(row) }}
          </p>
        </div>
      </div>

      <NButton
        class="mt-1.5 text-xs text-fg-muted hover:text-brand-500 disabled:opacity-50"
        :disabled="g.rows.length >= MAX_GROUP_ROWS"
        @click="addRow(g)"
      >
        + 添加条件
      </NButton>
      <p v-if="groupExtraKeys(g).length > 0" class="mt-1 text-[11px] text-warning-500">
        组内还有暂不支持编辑的条件，将原样保留：{{ groupExtraKeys(g).join('、') }}
      </p>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { NButton, NCheckbox, NInputNumber, NInput, NSelect } from 'naive-ui'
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
/** between 区间两端的字符串值 → NInputNumber 可接受的 number | null */
function toNumOrNull(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = Number(raw)
  return Number.isNaN(n) ? null : n
}
</script>
