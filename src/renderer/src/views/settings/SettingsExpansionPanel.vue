<script setup lang="ts">
/**
 * 设置 · 效率模块 · 片段文本扩展 + Hyper Key
 *
 * - 文本扩展：全局监听键入触发词 + 分隔符后自动展开片段（仅开启且确有触发词时才挂 uiohook）
 * - Hyper Key：macOS hidutil Caps Lock → F18 重映射与快按行为（非 macOS 明确标注不支持）
 */
import { computed, onMounted, ref } from 'vue'
import { NButton, NSelect, NSwitch, NTag } from 'naive-ui'
import { useToast } from '@composables/useToast'
import type {
  ExpansionStatus,
  HyperKeyStatus,
  QuickPressAction
} from '@shared/frond/wire/expansion'

const toast = useToast()

const expansion = ref<ExpansionStatus | null>(null)
const expansionBusy = ref(false)
const probing = ref(false)
const probeFailed = ref(false)

async function loadExpansion(): Promise<void> {
  try {
    expansion.value = await window.api.frond.expansion.getConfig()
  } catch (error) {
    toast.error('读取文本扩展配置失败', { description: (error as Error).message })
  }
}

async function toggleExpansion(enabled: boolean): Promise<void> {
  expansionBusy.value = true
  try {
    expansion.value = await window.api.frond.expansion.setConfig({ enabled })
  } catch (error) {
    toast.error('保存文本扩展开关失败', { description: (error as Error).message })
    await loadExpansion()
  } finally {
    expansionBusy.value = false
  }
}

async function toggleSound(soundOn: boolean): Promise<void> {
  try {
    expansion.value = await window.api.frond.expansion.setConfig({ soundOn })
  } catch (error) {
    toast.error('保存提示音设置失败', { description: (error as Error).message })
    await loadExpansion()
  }
}

async function probe(): Promise<void> {
  probing.value = true
  try {
    toast.info('请在 4 秒内按下任意键（如空格）…')
    const result = await window.api.frond.expansion.probe()
    if (result.received) {
      probeFailed.value = false
      toast.success('全局按键监听正常，文本扩展可用')
    } else {
      probeFailed.value = true
      toast.error('未捕获到按键：需要「辅助功能」授权', {
        description: '把 Leaf 加入系统辅助功能列表后重试'
      })
    }
    await loadExpansion()
  } catch (error) {
    toast.error('按键探测失败', { description: (error as Error).message })
  } finally {
    probing.value = false
  }
}

async function openAccessibility(): Promise<void> {
  try {
    await window.api.frond.expansion.openAccessibility()
  } catch (error) {
    toast.error('无法打开辅助功能设置', { description: (error as Error).message })
  }
}

// ── Hyper Key ──
const hyper = ref<HyperKeyStatus | null>(null)
const hyperBusy = ref(false)

const quickPressOptions = [
  { label: '切换启动器', value: 'toggle' },
  { label: '发送 ESC', value: 'escape' },
  { label: '发送 Caps Lock', value: 'caps' },
  { label: '不执行任何操作', value: 'nothing' }
]

const hyperSummary = computed(() => {
  const st = hyper.value
  if (!st) return '读取中…'
  if (!st.supported) return '当前平台不支持（Hyper Key 依赖 macOS hidutil 重映射）'
  return st.active ? '已启用：Caps Lock 已重映射为 F18，快按生效' : '未启用'
})

async function loadHyper(): Promise<void> {
  try {
    hyper.value = await window.api.frond.hyperKey.getConfig()
  } catch (error) {
    toast.error('读取 Hyper Key 配置失败', { description: (error as Error).message })
  }
}

async function toggleHyper(enabled: boolean): Promise<void> {
  hyperBusy.value = true
  try {
    const res = await window.api.frond.hyperKey.setEnabled(enabled)
    if (!res.ok) {
      toast.error('Hyper Key 启用失败', { description: res.error ?? '未知错误' })
    } else {
      toast.success(enabled ? 'Hyper Key 已启用' : 'Hyper Key 已停用，Caps Lock 已还原')
    }
    await loadHyper()
  } catch (error) {
    toast.error('保存 Hyper Key 开关失败', { description: (error as Error).message })
    await loadHyper()
  } finally {
    hyperBusy.value = false
  }
}

async function setQuickPress(action: string): Promise<void> {
  try {
    const res = await window.api.frond.hyperKey.setQuickPress(action as QuickPressAction)
    if (!res.ok) {
      toast.error('保存快按行为失败', { description: res.error ?? '未知错误' })
    }
    await loadHyper()
  } catch (error) {
    toast.error('保存快按行为失败', { description: (error as Error).message })
  }
}

onMounted(() => {
  void loadExpansion()
  void loadHyper()
})
</script>

<template>
  <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
    <div class="mb-3 flex items-start justify-between gap-3">
      <div>
        <h3 class="text-sm font-semibold text-fg-primary">片段文本扩展</h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          在任意应用里键入片段触发词（如 ;log）加空格 / 回车 / Tab 即自动展开。支持 {date} / {time}
          / {datetime} / {clipboard} / {cursor} 占位符；仅在开启且存在触发词时启动全局按键监听。
        </p>
      </div>
      <NSwitch
        v-if="expansion"
        :value="expansion.enabled"
        :loading="expansionBusy"
        @update:value="toggleExpansion"
      />
      <NSwitch v-else :value="false" disabled />
    </div>

    <div v-if="expansion" class="space-y-3">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <NTag size="small" :bordered="false" type="info">
          {{ expansion.triggerCount }} 个触发词
        </NTag>
        <NTag size="small" :bordered="false" :type="expansion.listening ? 'success' : 'default'">
          {{ expansion.listening ? '全局监听中' : '未监听' }}
        </NTag>
        <NTag size="small" :bordered="false" :type="expansion.hookAvailable ? 'success' : 'error'">
          {{ expansion.hookAvailable ? '全局键钩子正常' : '全局键钩子未就绪' }}
        </NTag>
        <span class="text-fg-muted">{{
          expansion.supported ? '当前平台支持注入' : '当前平台不支持注入'
        }}</span>
      </div>

      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2"
      >
        <span class="text-xs text-fg-secondary">扩展完成后播放系统提示音</span>
        <NSwitch :value="expansion.soundOn" size="small" @update:value="toggleSound" />
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <NButton size="small" :loading="probing" @click="probe">检测按键监听</NButton>
        <NButton v-if="probeFailed" size="small" secondary @click="openAccessibility">
          打开辅助功能设置
        </NButton>
      </div>
      <p class="text-2xs text-fg-muted">
        提示：触发词在「代码片段」中按片段单独设置（编辑片段 →
        触发词）。键入方向键、功能键或切换窗口会清空输入缓冲；中文输入法组合输入暂不参与匹配。
      </p>
    </div>
    <p v-else class="text-xs text-fg-muted">读取中…</p>
  </section>

  <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
    <div class="mb-3 flex items-start justify-between gap-3">
      <div>
        <h3 class="flex items-center gap-2 text-sm font-semibold text-fg-primary">
          Hyper Key
          <NTag
            v-if="hyper"
            size="tiny"
            :bordered="false"
            :type="hyper.supported ? 'success' : 'warning'"
          >
            {{ hyper.supported ? 'macOS' : '当前平台不支持' }}
          </NTag>
        </h3>
        <p class="mt-0.5 text-xs text-fg-muted">
          将 Caps Lock 系统级重映射为
          F18：单按执行快按行为，按住可配合字母触发快捷命令（需后续配置两段式绑定）。实验性功能：uiohook
          只观察不拦截，按住 Hyper+字母时字母仍会输入到前台应用。
        </p>
      </div>
      <NSwitch
        v-if="hyper"
        :value="hyper.config.enabled && hyper.supported"
        :disabled="!hyper.supported"
        :loading="hyperBusy"
        @update:value="toggleHyper"
      />
      <NSwitch v-else :value="false" disabled />
    </div>

    <div v-if="hyper" class="space-y-3">
      <p class="text-xs text-fg-secondary">{{ hyperSummary }}</p>
      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2"
      >
        <span class="text-xs text-fg-secondary">Caps Lock 单按行为</span>
        <NSelect
          class="w-44"
          size="small"
          :disabled="!hyper.supported"
          :value="hyper.config.quickPress"
          :options="quickPressOptions"
          @update:value="setQuickPress"
        />
      </div>
      <p class="text-2xs text-fg-muted">
        停用或退出应用时会还原系统键位映射；应用异常崩溃时映射可能残留，重新启用/停用一次即可恢复。
      </p>
    </div>
    <p v-else class="text-xs text-fg-muted">读取中…</p>
  </section>
</template>
