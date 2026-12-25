<script setup lang="ts">
/**
 * 设置 › 常用 › 网络代理（应用级，保存后即时生效）。
 * 模式：跟随系统 / 不使用代理 / 自定义 HTTP(S) / SOCKS5。
 */
import { NButton, NInput, NInputNumber, NRadio, NRadioGroup, NSelect } from 'naive-ui'
import { computed, onMounted, ref } from 'vue'
import {
  DEFAULT_PROXY_SETTINGS,
  proxySettingsSummary,
  validateProxySettings,
  type ProxyProtocol,
  type ProxySettings
} from '@shared/proxySettings'

const mode = ref<ProxySettings['mode']>('system')
const protocol = ref<ProxyProtocol>('http')
const host = ref('')
const port = ref<number | null>(7890)
const bypass = ref('')
const saved = ref<ProxySettings>({ ...DEFAULT_PROXY_SETTINGS })
const saving = ref(false)
const loaded = ref(false)
const feedback = ref<{ type: 'ok' | 'error'; message: string } | null>(null)

const protocolOptions = [
  { label: 'HTTP / HTTPS', value: 'http' },
  { label: 'HTTPS（TLS 到代理）', value: 'https' },
  { label: 'SOCKS5', value: 'socks5' }
]

const summary = computed(() => proxySettingsSummary(saved.value))

function syncFields(next: ProxySettings): void {
  mode.value = next.mode
  protocol.value = next.protocol
  host.value = next.host
  port.value = next.port || null
  bypass.value = next.bypass
}

async function load(): Promise<void> {
  try {
    const data = await window.api.proxy.getSettings()
    saved.value = data
    syncFields(data)
  } catch {
    feedback.value = { type: 'error', message: '读取代理设置失败' }
  } finally {
    loaded.value = true
  }
}

async function save(): Promise<void> {
  if (saving.value) return
  feedback.value = null
  const draft: ProxySettings = {
    mode: mode.value,
    protocol: protocol.value,
    host: host.value.trim(),
    port: port.value ?? 0,
    bypass: bypass.value.trim()
  }
  const validationError = validateProxySettings(draft)
  if (validationError) {
    feedback.value = { type: 'error', message: validationError }
    return
  }
  saving.value = true
  try {
    const result = await window.api.proxy.setSettings(draft)
    if (!result.ok) {
      feedback.value = { type: 'error', message: result.error ?? '保存代理设置失败' }
      return
    }
    saved.value = result.settings
    syncFields(result.settings)
    feedback.value = { type: 'ok', message: '已保存并即时生效' }
  } catch (error) {
    feedback.value = {
      type: 'error',
      message: `保存代理设置失败：${(error as Error).message}`
    }
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <section
    data-test="proxy-section"
    class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4"
  >
    <div class="flex items-center justify-between gap-3">
      <h3 class="text-xs font-medium text-fg-primary">网络代理</h3>
      <span class="text-2xs text-fg-tertiary">{{ summary }}</span>
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      作用于应用内网络请求与内置迷你浏览器，保存后即时生效、无需重启；Node
      侧直接发起的下载/更新探测不经过该代理。
    </p>
    <div v-if="loaded" class="mt-3 flex flex-col gap-2.5">
      <NRadioGroup v-model:value="mode" size="small" aria-label="代理模式">
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <NRadio value="system">跟随系统代理</NRadio>
          <NRadio value="direct">不使用代理（直连）</NRadio>
          <NRadio value="custom">自定义代理</NRadio>
        </div>
      </NRadioGroup>

      <div
        v-if="mode === 'custom'"
        class="grid grid-cols-[96px_1fr] items-center gap-x-3 gap-y-2.5 rounded-lg border border-line-subtle bg-surface-1 p-3"
      >
        <span class="text-2xs text-fg-secondary">代理协议</span>
        <NSelect v-model:value="protocol" size="small" :options="protocolOptions" class="w-44" />

        <span class="text-2xs text-fg-secondary">服务器地址</span>
        <NInput
          v-model:value="host"
          size="small"
          placeholder="127.0.0.1"
          :input-props="{ 'aria-label': '代理服务器地址' }"
          class="max-w-xs"
        />

        <span class="text-2xs text-fg-secondary">端口</span>
        <NInputNumber
          v-model:value="port"
          size="small"
          :min="1"
          :max="65535"
          :show-button="false"
          placeholder="7890"
          :input-props="{ 'aria-label': '代理端口' }"
          class="w-32"
        />

        <span class="text-2xs text-fg-secondary">绕过列表</span>
        <div class="min-w-0">
          <NInput
            v-model:value="bypass"
            size="small"
            placeholder="<local>, *.local, 192.168.0.0/16"
            :input-props="{ 'aria-label': '代理绕过列表' }"
            class="max-w-md"
          />
          <p class="mt-1 text-3xs text-fg-tertiary">可选，逗号/分号/空格分隔；这些地址将不走代理</p>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <NButton size="small" type="primary" :loading="saving" @click="save"> 保存并应用 </NButton>
        <span
          v-if="feedback"
          data-test="proxy-feedback"
          class="text-2xs"
          :class="feedback.type === 'ok' ? 'text-emerald-600' : 'text-danger-600'"
        >
          {{ feedback.message }}
        </span>
      </div>
    </div>
  </section>
</template>
