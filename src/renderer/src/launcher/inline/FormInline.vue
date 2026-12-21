<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  EVENT_DURATIONS,
  INLINE_FORM_KINDS,
  formatDurationLabel,
  normalizeEventDraft,
  normalizeNoteDraft,
  normalizeReminderDraft,
  normalizeSnippetDraft,
  todayLocalDate
} from '@shared/frond/inlineForm'
import type { InlineFormKind } from '@shared/frond/inlineForm'
import { addQuickLink, parseQuickLinks } from '@shared/frond/quicklinks'

/**
 * 启动器内联页「表单」：胶囊内结构化新建片段 / 提醒 / 笔记 / 日程 / 快捷链接。
 * 透明窗不适合原生日期选择器，日期与时间改用文本框 + 快捷按钮，统一走本地时区解析。
 */
const emit = defineEmits<{ openRoute: [route: string] }>()

const kind = ref<InlineFormKind>('snippet')
const name = ref('')
const content = ref('')
const trigger = ref('')
const title = ref('')
const notes = ref('')
const dateStr = ref(todayLocalDate())
const timeStr = ref('09:00')
const duration = ref<number>(60)
const urlTemplate = ref('https://')
const busy = ref(false)
const feedback = ref<{ ok: boolean; text: string } | null>(null)

const fullPageRoute = computed(() => {
  switch (kind.value) {
    case 'snippet':
      return '/snippets'
    case 'reminder':
      return '/reminders'
    case 'note':
      return '/notes'
    case 'event':
      return '/calendar'
    default:
      return ''
  }
})

function resetFields(): void {
  name.value = ''
  content.value = ''
  trigger.value = ''
  title.value = ''
  notes.value = ''
  dateStr.value = todayLocalDate()
  timeStr.value = '09:00'
  duration.value = 60
  urlTemplate.value = 'https://'
}

function selectKind(next: InlineFormKind): void {
  if (kind.value === next) return
  kind.value = next
  feedback.value = null
  resetFields()
}

function setQuickDate(offsetDays: number): void {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  dateStr.value = todayLocalDate(d)
}

function fail(text: string): void {
  feedback.value = { ok: false, text }
}

function succeed(text: string): void {
  feedback.value = { ok: true, text }
}

async function submit(): Promise<void> {
  if (busy.value) return
  busy.value = true
  feedback.value = null
  try {
    switch (kind.value) {
      case 'snippet': {
        const draft = normalizeSnippetDraft(name.value, content.value, trigger.value)
        if (!draft.ok) return fail(draft.error)
        await window.api.frond.snippets.add({
          name: draft.value.name,
          contents: [
            {
              id: `c-${Date.now()}`,
              label: '内容',
              value: draft.value.content,
              language: 'plaintext'
            }
          ],
          ...(draft.value.trigger ? { trigger: draft.value.trigger } : {}),
          tagIds: [],
          isDeleted: false,
          isFavorites: false
        })
        succeed(`已创建片段：${draft.value.name}`)
        resetFields()
        return
      }
      case 'reminder': {
        const draft = normalizeReminderDraft(title.value, notes.value, dateStr.value, timeStr.value)
        if (!draft.ok) return fail(draft.error)
        await window.api.frond.reminders.create({
          title: draft.value.title,
          notes: draft.value.notes,
          remindAt: draft.value.remindAt
        })
        succeed(
          draft.value.remindAt
            ? `已创建提醒：${draft.value.title}（${new Date(draft.value.remindAt).toLocaleString()}）`
            : `已创建提醒：${draft.value.title}（无提醒时间）`
        )
        resetFields()
        return
      }
      case 'note': {
        const draft = normalizeNoteDraft(title.value, content.value)
        if (!draft.ok) return fail(draft.error)
        await window.api.frond.notes.add({
          title: draft.value.title,
          content: draft.value.content
        })
        succeed(`已创建笔记：${draft.value.title || '未命名笔记'}`)
        resetFields()
        return
      }
      case 'event': {
        const draft = normalizeEventDraft(title.value, dateStr.value, timeStr.value, duration.value)
        if (!draft.ok) return fail(draft.error)
        const res = await window.api.frond.calendar.createEvent({
          title: draft.value.title,
          startMs: draft.value.startMs,
          endMs: draft.value.endMs,
          isAllDay: false,
          location: '',
          notes: notes.value.trim(),
          url: ''
        })
        if (!res.ok) return fail(res.error ?? '创建日程失败')
        succeed(`已创建日程：${draft.value.title}`)
        resetFields()
        return
      }
      case 'quicklink': {
        const existing = parseQuickLinks(await window.api.frond.prefs.get('frond.quicklinks'))
        const added = addQuickLink(existing, name.value, urlTemplate.value)
        if (!added.ok) {
          const reason =
            added.reason === 'empty-name'
              ? '请填写链接名称'
              : added.reason === 'invalid-template'
                ? 'URL 模板需以 http:// 或 https:// 开头'
                : '已存在同名或相同模板的快捷链接'
          return fail(reason)
        }
        const saved = await window.api.frond.prefs.set(
          'frond.quicklinks',
          JSON.stringify(added.next)
        )
        if (!saved) return fail('保存快捷链接失败')
        succeed(`已添加快捷链接：${name.value.trim()}`)
        resetFields()
        return
      }
    }
  } catch (e) {
    fail(`保存失败：${e instanceof Error ? e.message : String(e)}`)
  } finally {
    busy.value = false
  }
}

function onFormKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    void submit()
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto" @keydown="onFormKeydown">
    <div class="flex shrink-0 flex-wrap gap-1">
      <button
        v-for="item in INLINE_FORM_KINDS"
        :key="item.id"
        class="rounded-md px-2 py-1 text-2xs font-medium transition-colors"
        :class="
          kind === item.id
            ? 'bg-brand-500 text-white'
            : 'border border-line-subtle text-fg-secondary hover:bg-surface-hover'
        "
        :title="item.hint"
        @click="selectKind(item.id)"
      >
        {{ item.label }}
      </button>
    </div>

    <div class="space-y-2">
      <template v-if="kind === 'snippet'">
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">片段名称</span>
          <input
            v-model="name"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="例如：邮件签名"
            spellcheck="false"
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">片段内容</span>
          <textarea
            v-model="content"
            rows="3"
            class="w-full resize-none rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="片段正文，创建后可在启动器搜索并复制"
            spellcheck="false"
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">文本扩展触发词（可选）</span>
          <input
            v-model="trigger"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="例如 ;sig"
            spellcheck="false"
          />
        </label>
      </template>

      <template v-else-if="kind === 'reminder'">
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">提醒标题</span>
          <input
            v-model="title"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="例如：喝水"
            spellcheck="false"
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">备注（可选）</span>
          <textarea
            v-model="notes"
            rows="2"
            class="w-full resize-none rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            spellcheck="false"
          />
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="block">
            <span class="mb-1 block text-2xs text-fg-muted">日期（YYYY-MM-DD，留空为无时间）</span>
            <input
              v-model="dateStr"
              class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
              placeholder="2026-12-21"
              spellcheck="false"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-2xs text-fg-muted">时间（HH:mm）</span>
            <input
              v-model="timeStr"
              class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
              placeholder="09:00"
              spellcheck="false"
            />
          </label>
        </div>
        <div class="flex gap-1.5">
          <button
            class="rounded-md border border-line-subtle px-2 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover"
            @click="setQuickDate(0)"
          >
            今天
          </button>
          <button
            class="rounded-md border border-line-subtle px-2 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover"
            @click="setQuickDate(1)"
          >
            明天
          </button>
        </div>
      </template>

      <template v-else-if="kind === 'note'">
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">笔记标题（可选）</span>
          <input
            v-model="title"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="未命名笔记"
            spellcheck="false"
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">正文</span>
          <textarea
            v-model="content"
            rows="3"
            class="w-full resize-none rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            spellcheck="false"
          />
        </label>
      </template>

      <template v-else-if="kind === 'event'">
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">日程标题</span>
          <input
            v-model="title"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="例如：与团队同步"
            spellcheck="false"
          />
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="block">
            <span class="mb-1 block text-2xs text-fg-muted">日期（YYYY-MM-DD）</span>
            <input
              v-model="dateStr"
              class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
              placeholder="2026-12-21"
              spellcheck="false"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-2xs text-fg-muted">开始时间（HH:mm）</span>
            <input
              v-model="timeStr"
              class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
              placeholder="09:00"
              spellcheck="false"
            />
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-2xs text-fg-muted">时长</span>
          <button
            v-for="d in EVENT_DURATIONS"
            :key="d"
            class="rounded-md px-2 py-0.5 text-2xs"
            :class="
              duration === d
                ? 'bg-brand-500 text-white'
                : 'border border-line-subtle text-fg-secondary hover:bg-surface-hover'
            "
            @click="duration = d"
          >
            {{ formatDurationLabel(d) }}
          </button>
        </div>
        <div class="flex gap-1.5">
          <button
            class="rounded-md border border-line-subtle px-2 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover"
            @click="setQuickDate(0)"
          >
            今天
          </button>
          <button
            class="rounded-md border border-line-subtle px-2 py-0.5 text-2xs text-fg-secondary hover:bg-surface-hover"
            @click="setQuickDate(1)"
          >
            明天
          </button>
        </div>
      </template>

      <template v-else>
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">链接名称</span>
          <input
            v-model="name"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="例如：GitHub"
            spellcheck="false"
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-2xs text-fg-muted">URL 模板（可用 {q} 占位搜索词）</span>
          <input
            v-model="urlTemplate"
            class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
            placeholder="https://github.com/search?q={q}"
            spellcheck="false"
          />
        </label>
      </template>
    </div>

    <div
      v-if="feedback"
      class="rounded-lg px-2.5 py-2 text-xs"
      :class="feedback.ok ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-500'"
    >
      {{ feedback.text }}
    </div>

    <div class="flex shrink-0 items-center gap-1.5 border-t border-line-subtle pt-2">
      <button
        class="rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
        :disabled="busy"
        @click="submit"
      >
        {{ busy ? '保存中…' : '创建' }}
      </button>
      <button
        v-if="fullPageRoute"
        class="rounded-lg border border-line-subtle px-2 py-1.5 text-2xs text-fg-secondary hover:bg-surface-hover"
        @click="emit('openRoute', fullPageRoute)"
      >
        打开完整页面
      </button>
      <span class="ml-auto text-2xs text-fg-muted">Ctrl/⌘ + Enter 提交</span>
    </div>
  </div>
</template>
