<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { NButton, NCheckbox, NEmpty, NInput, NTag } from 'naive-ui'
import FrondPageLayout from '@components/frond/FrondPageLayout.vue'
import { useToast } from '@composables/useToast'
import type { Reminder } from '@shared/frond/wire/data'

const toast = useToast()

const reminders = ref<Reminder[]>([])
const showCompleted = ref(false)
const loading = ref(true)

const title = ref('')
const notes = ref('')
const dueLocal = ref('')
const remindLocal = ref('')
const creating = ref(false)

const activeCount = computed(
  () => reminders.value.filter((r) => !r.isCompleted && !r.isDeleted).length
)

function toTimestamp(local: string): number | null {
  if (!local) return null
  const t = new Date(local).getTime()
  return Number.isFinite(t) ? t : null
}

function fmt(ts: number | null): string {
  if (!ts) return '无时间'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function load(): Promise<void> {
  loading.value = true
  try {
    reminders.value = await window.api.frond.reminders.list({ isDeleted: false })
  } catch (error) {
    toast.error('提醒加载失败', { description: (error as Error).message })
  } finally {
    loading.value = false
  }
}

async function createReminder(): Promise<void> {
  const t = title.value.trim()
  if (!t) return
  creating.value = true
  try {
    await window.api.frond.reminders.create({
      title: t,
      notes: notes.value.trim(),
      dueAt: toTimestamp(dueLocal.value),
      remindAt: toTimestamp(remindLocal.value)
    })
    title.value = ''
    notes.value = ''
    dueLocal.value = ''
    remindLocal.value = ''
    toast.success('提醒已创建')
    await load()
  } catch (error) {
    toast.error('创建提醒失败', { description: (error as Error).message })
  } finally {
    creating.value = false
  }
}

async function toggleComplete(r: Reminder): Promise<void> {
  try {
    if (r.isCompleted) await window.api.frond.reminders.uncomplete(r.id)
    else await window.api.frond.reminders.complete(r.id)
    await load()
  } catch (error) {
    toast.error('更新提醒失败', { description: (error as Error).message })
  }
}

async function remove(r: Reminder): Promise<void> {
  try {
    await window.api.frond.reminders.remove(r.id)
    await load()
  } catch (error) {
    toast.error('删除提醒失败', { description: (error as Error).message })
  }
}

const visible = computed(() => reminders.value.filter((r) => showCompleted.value || !r.isCompleted))

const unsubs: Array<() => void> = []
onMounted(() => {
  void load()
  unsubs.push(window.api.frond.reminders.onChanged(() => void load()))
})
onBeforeUnmount(() => {
  for (const off of unsubs) off()
})
</script>

<template>
  <FrondPageLayout title="提醒" subtitle="待办提醒 · 截止时间 · 提醒时间" icon="ic-toolbar-action">
    <div class="app-scroll h-full overflow-y-auto p-6">
      <div class="mx-auto max-w-[860px] space-y-4">
        <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
          <h2 class="mb-3 text-sm font-semibold text-fg-primary">新建提醒</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs text-fg-secondary">标题</label>
              <NInput
                v-model:value="title"
                placeholder="例如：发布 1.2.0 版本"
                @keyup.enter="createReminder"
              />
            </div>
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs text-fg-secondary">备注（可选）</label>
              <NInput v-model:value="notes" placeholder="补充说明" />
            </div>
            <div>
              <label class="mb-1 block text-xs text-fg-secondary">截止时间（可选）</label>
              <input
                v-model="dueLocal"
                type="datetime-local"
                class="w-full rounded-md border border-line-default bg-surface-1 px-3 py-2 text-sm text-fg-primary outline-none focus:border-brand-500"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs text-fg-secondary">提醒时间（可选）</label>
              <input
                v-model="remindLocal"
                type="datetime-local"
                class="w-full rounded-md border border-line-default bg-surface-1 px-3 py-2 text-sm text-fg-primary outline-none focus:border-brand-500"
              />
            </div>
          </div>
          <div class="mt-3 flex justify-end">
            <NButton
              type="primary"
              :loading="creating"
              :disabled="!title.trim()"
              @click="createReminder"
            >
              创建提醒
            </NButton>
          </div>
        </section>

        <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
          <div class="mb-3 flex items-center justify-between">
            <h2 class="text-sm font-semibold text-fg-primary">
              提醒列表
              <span class="ml-1 text-xs font-normal text-fg-muted">{{ activeCount }} 个未完成</span>
            </h2>
            <NCheckbox v-model:checked="showCompleted">显示已完成</NCheckbox>
          </div>

          <div v-if="loading" class="py-6 text-center text-xs text-fg-muted">加载中…</div>
          <NEmpty
            v-else-if="visible.length === 0"
            size="small"
            description="暂无提醒"
            class="py-8"
          />
          <div v-else class="space-y-2">
            <div
              v-for="r in visible"
              :key="r.id"
              class="group flex items-start gap-3 rounded-lg border border-line-subtle bg-surface-0 px-3 py-2.5"
            >
              <NCheckbox
                :checked="r.isCompleted"
                class="mt-0.5"
                @update:checked="toggleComplete(r)"
              />
              <div class="min-w-0 flex-1">
                <div
                  class="text-sm font-medium"
                  :class="r.isCompleted ? 'text-fg-muted line-through' : 'text-fg-primary'"
                >
                  {{ r.title }}
                </div>
                <p v-if="r.notes" class="mt-0.5 whitespace-pre-wrap text-xs text-fg-secondary">
                  {{ r.notes }}
                </p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-2xs text-fg-muted">
                  <NTag size="tiny" :bordered="false">截止 {{ fmt(r.dueAt) }}</NTag>
                  <NTag size="tiny" :bordered="false">提醒 {{ fmt(r.remindAt) }}</NTag>
                  <NTag v-if="r.isCompleted" size="tiny" type="success" :bordered="false"
                    >已完成</NTag
                  >
                </div>
              </div>
              <NButton
                size="tiny"
                quaternary
                type="error"
                class="opacity-0 group-hover:opacity-100"
                @click="remove(r)"
              >
                删除
              </NButton>
            </div>
          </div>
        </section>
      </div>
    </div>
  </FrondPageLayout>
</template>
