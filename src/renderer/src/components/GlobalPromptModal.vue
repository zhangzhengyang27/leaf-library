<script setup lang="ts">
/**
 * GlobalPromptModal · 全局单输入弹窗（D-034，Naive UI 版）
 * 替代散落的 window.prompt；状态源 useDialogs().pendingPrompt。
 */
import { nextTick, ref, watch } from 'vue'
import { NButton, NInput, NModal, NSpace } from 'naive-ui'
import { useDialogs } from '../views/photos/composables/useDialogs'
import { useToast } from '@composables/useToast'

const { pendingPrompt } = useDialogs()

const inputRef = ref<InstanceType<typeof NInput> | null>(null)
const value = ref('')
const submitting = ref(false)

function focusInput(): void {
  inputRef.value?.focus()
  inputRef.value?.select()
}

watch(pendingPrompt, async (req) => {
  if (req) {
    value.value = req.initialValue
    await nextTick()
    focusInput()
  }
})

async function submit(): Promise<void> {
  const req = pendingPrompt.value
  if (!req || submitting.value) return
  submitting.value = true
  try {
    await req.onSubmit(value.value)
    pendingPrompt.value = null
  } catch (error) {
    // 统一兜底（审查 P2-15）：调用方未自带 try/catch 时，IPC 失败曾导致
    // unhandled rejection 且弹窗永久卡在打开态。保留弹窗让用户可重试/取消
    useToast().error('操作失败', { description: (error as Error).message })
  } finally {
    submitting.value = false
  }
}

function cancel(): void {
  pendingPrompt.value = null
}
</script>

<template>
  <NModal
    :show="pendingPrompt !== null"
    preset="card"
    :title="pendingPrompt?.title"
    :bordered="false"
    :mask-closable="true"
    :style="{ width: '400px' }"
    @update:show="(v: boolean) => { if (!v) cancel() }"
  >
    <div class="flex flex-col gap-2">
      <label class="text-xs text-fg-secondary">{{ pendingPrompt?.label }}</label>
      <NInput
        ref="inputRef"
        v-model:value="value"
        type="text"
        @keydown.enter.prevent="submit"
      />
    </div>
    <template #footer>
      <NSpace justify="end">
        <NButton @click="cancel">取消</NButton>
        <NButton type="primary" :loading="submitting" @click="submit">
          {{ pendingPrompt?.confirmLabel }}
        </NButton>
      </NSpace>
    </template>
  </NModal>
</template>