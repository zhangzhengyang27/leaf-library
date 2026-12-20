<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { McpToolArg, McpToolCommand } from '@shared/frond/mcp'
import type { McpCallResult } from '@shared/frond/wire/mcp'

const props = defineProps<{
  tool: McpToolCommand
  values: Record<string, string>
  error: string
  loading: boolean
  result: McpCallResult | null
}>()

const emit = defineEmits<{
  (e: 'update:value', name: string, value: string): void
  (e: 'submit'): void
  (e: 'close'): void
}>()

const rootEl = ref<HTMLElement | null>(null)
const resultEl = ref<HTMLElement | null>(null)
const copied = ref(false)

const policyAsk = computed(() => props.tool.policy === 'ask')

const resultText = computed(() => {
  const r = props.result
  if (!r) return ''
  if (r.ok) return r.text || '（工具返回空内容）'
  return r.error || r.text || '执行失败'
})

const resultLabel = computed(() => {
  const r = props.result
  if (!r) return ''
  if (r.ok) return '成功'
  return /取消/.test(r.error ?? '') ? '已取消' : '失败'
})

function readValue(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement).value
}

function argInputType(arg: McpToolArg): string {
  return arg.type === 'number' || arg.type === 'integer' ? 'number' : 'text'
}

function argStep(arg: McpToolArg): string {
  return arg.type === 'integer' ? '1' : 'any'
}

async function copyResult(): Promise<void> {
  if (!resultText.value) return
  try {
    await navigator.clipboard.writeText(resultText.value)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 1200)
  } catch {
    copied.value = false
  }
}

onMounted(() => {
  void nextTick(() => {
    rootEl.value?.querySelector<HTMLElement>('input, select')?.focus()
  })
})

watch(
  () => props.result,
  (next) => {
    if (!next) return
    void nextTick(() => resultEl.value?.scrollIntoView({ block: 'nearest' }))
  }
)
</script>

<template>
  <div
    ref="rootEl"
    data-testid="launcher-mcp-panel"
    class="rounded-xl border border-line-subtle bg-surface-1 p-3"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <div class="mb-2 flex items-start gap-2.5">
      <span
        class="mt-0.5 shrink-0 rounded-md bg-brand-500/15 px-1.5 py-0.5 text-2xs font-medium text-brand-600"
      >
        MCP
      </span>
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold text-fg-primary">{{ tool.tool }}</div>
        <div class="mt-0.5 truncate text-xs text-fg-muted">{{ tool.serverLabel }}</div>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-md border border-line-subtle px-2 py-1 text-2xs text-fg-muted hover:bg-surface-hover"
        @click="emit('close')"
      >
        返回
      </button>
    </div>

    <div class="mb-2 flex flex-wrap items-center gap-1.5">
      <span
        v-if="policyAsk"
        class="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-2xs font-medium text-amber-600"
      >
        执行前需系统确认
      </span>
      <span
        v-else
        class="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-2xs font-medium text-emerald-600"
      >
        按当前策略直接执行
      </span>
      <span class="text-2xs text-fg-muted">
        {{ tool.args.length > 0 ? `${tool.args.length} 个标量参数` : '无需参数' }}
      </span>
    </div>

    <p v-if="tool.description" class="mb-2 text-xs leading-relaxed text-fg-secondary">
      {{ tool.description }}
    </p>

    <p
      v-if="tool.droppedArgs > 0"
      class="mb-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-2xs text-amber-600"
    >
      另有 {{ tool.droppedArgs }} 个非标量参数不支持在此填写，将按未传处理。
    </p>

    <form class="space-y-2" @submit.prevent="emit('submit')">
      <div v-if="tool.args.length > 0" class="grid gap-2 sm:grid-cols-2">
        <label
          v-for="arg in tool.args"
          :key="arg.name"
          class="block min-w-0"
          :class="tool.args.length === 1 ? 'sm:col-span-2' : ''"
        >
          <span class="mb-1 flex items-center gap-1.5 text-2xs">
            <span class="truncate font-medium text-fg-secondary">{{ arg.name }}</span>
            <span v-if="arg.required" class="text-red-500">*</span>
            <span class="text-fg-muted"
              >{{ arg.type }}{{ arg.required ? ' · 必填' : ' · 可选' }}</span
            >
          </span>
          <select
            v-if="arg.type === 'boolean'"
            class="h-8 w-full rounded-lg border border-line-subtle bg-surface-2 px-2 text-xs text-fg-primary outline-none focus:border-brand-500"
            :value="values[arg.name] ?? ''"
            :aria-label="arg.name"
            @change="emit('update:value', arg.name, readValue($event))"
          >
            <option value="">未填写</option>
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
          <input
            v-else
            class="h-8 w-full rounded-lg border border-line-subtle bg-surface-2 px-2 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            :type="argInputType(arg)"
            :step="argStep(arg)"
            :value="values[arg.name] ?? ''"
            :placeholder="arg.description || arg.name"
            :aria-label="arg.name"
            @input="emit('update:value', arg.name, readValue($event))"
          />
          <span v-if="arg.description" class="mt-1 block truncate text-2xs text-fg-muted">
            {{ arg.description }}
          </span>
        </label>
      </div>

      <p
        v-if="error"
        data-testid="launcher-mcp-error"
        class="rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-600"
      >
        {{ error }}
      </p>
      <p v-if="loading && policyAsk" class="text-2xs text-amber-600">
        若弹出系统确认框，请查看服务器与参数后选择「允许执行」。
      </p>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          class="rounded-md bg-brand-500 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-60"
          :disabled="loading"
        >
          {{ loading ? '执行中…' : policyAsk ? '确认并执行' : '执行工具' }}
        </button>
        <button
          type="button"
          class="rounded-md border border-line-subtle px-2.5 py-1.5 text-xs text-fg-secondary hover:bg-surface-hover"
          :disabled="loading"
          @click="emit('close')"
        >
          取消
        </button>
        <span class="ml-auto text-2xs text-fg-muted">Enter 执行 · Esc 返回</span>
      </div>
    </form>

    <div
      v-if="result"
      ref="resultEl"
      data-testid="launcher-mcp-result"
      class="mt-3 rounded-lg border border-line-subtle bg-surface-2/60 p-2.5"
    >
      <div class="mb-1.5 flex items-center gap-2">
        <span class="text-xs font-medium text-fg-primary">执行结果</span>
        <span
          class="rounded-md px-1.5 py-0.5 text-2xs font-medium"
          :class="result.ok ? 'bg-emerald-500/15 text-emerald-600' : 'bg-red-500/15 text-red-600'"
        >
          {{ resultLabel }}
        </span>
        <span v-if="result.ignoredContent > 0" class="text-2xs text-fg-muted">
          另有 {{ result.ignoredContent }} 个非文本内容块已忽略
        </span>
        <button
          type="button"
          class="ml-auto rounded-md border border-line-subtle px-2 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover"
          @click="copyResult"
        >
          {{ copied ? '已复制' : '复制结果' }}
        </button>
      </div>
      <pre
        class="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-fg-secondary"
        >{{ resultText }}</pre>
    </div>
  </div>
</template>
