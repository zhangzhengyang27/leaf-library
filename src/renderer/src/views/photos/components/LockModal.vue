<template>
  <NModal
    :show="true"
    preset="card"
    :bordered="false"
    :style="{ width: '400px' }"
    @update:show="
      (v: boolean) => {
        if (!v) $emit('close')
      }
    "
  >
    <template #header>
      <span class="flex items-center gap-2">
        <span>🔒</span>
        素材库密码
      </span>
    </template>

    <div class="space-y-3">
      <template v-if="!enabled">
        <div>
          <label class="mb-1 block text-xs text-fg-muted">设置密码</label>
          <NInput
            v-model:value="password"
            type="password"
            placeholder="下次打开素材库需输入"
            class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">确认密码</label>
          <NInput
            v-model:value="confirm"
            type="password"
            class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
            @keyup.enter="handleSet"
          />
        </div>
        <p class="text-xs text-fg-muted">
          密码经系统钥匙串（Keychain/DPAPI）加密存储；锁定后素材预览协议、剪藏与 MCP
          接口也会拒绝读取。素材文件本身不加密。
        </p>
      </template>
      <template v-else>
        <div>
          <label class="mb-1 block text-xs text-fg-muted">输入当前密码以移除密码锁</label>
          <NInput
            v-model:value="current"
            type="password"
            class="w-full h-8 px-3 text-sm rounded-md border border-line-default bg-surface-1 text-fg-primary"
            @keyup.enter="handleRemove"
          />
        </div>
        <div class="flex items-center gap-2">
          <NButton type="primary" size="small" @click="$emit('lock')">立即锁定</NButton>
          <NButton type="error" ghost size="small" :loading="busy" @click="handleRemove"
            >移除密码锁</NButton
          >
        </div>
        <div
          data-test="touch-id-setting"
          class="rounded-lg border border-line-subtle bg-surface-1 p-3"
        >
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="text-xs text-fg-primary">使用 Touch ID 解锁素材库</p>
              <p class="mt-0.5 text-2xs text-fg-tertiary">
                <template v-if="!touchId.supported">Touch ID 解锁仅在 macOS 可用。</template>
                <template v-else-if="!touchId.available"
                  >当前 Mac 未配备 Touch ID 或 Touch ID 不可用，请使用密码解锁。</template
                >
                <template v-else>锁屏时可用指纹快速解锁，无需输入密码。</template>
              </p>
            </div>
            <NSwitch
              :value="touchId.enabled"
              :disabled="!touchId.supported || !touchId.available || touchIdBusy"
              :loading="touchIdBusy"
              aria-label="使用 Touch ID 解锁"
              @update:value="handleToggleTouchId"
            />
          </div>
        </div>
      </template>
    </div>

    <template #footer>
      <NButton quaternary @click="$emit('close')">关闭</NButton>
      <NButton
        v-if="!enabled"
        type="primary"
        :disabled="!password || password !== confirm"
        :loading="busy"
        @click="handleSet"
      >
        启用
      </NButton>
    </template>
  </NModal>
</template>

<script setup lang="ts">
import { NButton, NModal, NInput, NSwitch } from 'naive-ui'
import { ref, onMounted } from 'vue'
import { useToast } from '@composables/useToast'
import type { TouchIdStatus } from '@shared/touchId'

const emit = defineEmits<{
  close: []
  changed: []
  /** 已启用密码锁时请求立即锁定（宿主关弹窗并进入锁屏） */
  lock: []
  /** Touch ID 解锁开关变化（不关闭弹窗、不重新锁定素材库） */
  'touch-id-changed': []
}>()

const toast = useToast()
const enabled = ref(false)
const password = ref('')
const confirm = ref('')
const current = ref('')
const busy = ref(false)
const touchIdBusy = ref(false)
const touchId = ref<TouchIdStatus>({
  platform: '',
  supported: false,
  available: false,
  enabled: false
})

async function refreshTouchIdStatus(): Promise<void> {
  try {
    touchId.value = await window.api.photos.lockTouchIdStatus()
  } catch {
    /* 读取失败保持默认禁用态 */
  }
}

async function handleToggleTouchId(next: boolean): Promise<void> {
  touchIdBusy.value = true
  try {
    const result = await window.api.photos.lockTouchIdSetEnabled(next)
    touchId.value = result.status
    if (result.ok) {
      toast.success(next ? '已开启 Touch ID 解锁' : '已关闭 Touch ID 解锁')
      emit('touch-id-changed')
    } else {
      toast.warning(result.error ?? 'Touch ID 设置未保存')
    }
  } catch (error) {
    toast.error('设置 Touch ID 失败', { description: (error as Error).message })
  } finally {
    touchIdBusy.value = false
  }
}

onMounted(async () => {
  enabled.value = await window.api.photos.lockIsEnabled()
  await refreshTouchIdStatus()
})

async function handleSet(): Promise<void> {
  if (!password.value || password.value !== confirm.value) return
  busy.value = true
  try {
    await window.api.photos.lockSetPassword(password.value)
    toast.success('密码锁已启用')
    emit('changed')
    emit('close')
  } catch (error) {
    toast.error('启用失败', { description: (error as Error).message })
  } finally {
    busy.value = false
  }
}

async function handleRemove(): Promise<void> {
  busy.value = true
  try {
    const ok = await window.api.photos.lockClear(current.value)
    if (!ok) {
      toast.error('密码不正确')
      return
    }
    toast.success('密码锁已移除')
    emit('changed')
    emit('close')
  } catch (error) {
    toast.error('移除失败', { description: (error as Error).message })
  } finally {
    busy.value = false
  }
}
</script>
