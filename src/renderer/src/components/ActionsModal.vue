<script setup lang="ts">
/**
 * ActionsModal · 素材动作宏弹层（十五轮批5，Eagle ✦ 动作系统的 Leaf 自研 MVP）
 *
 * 主体 UI 在 AssetActionsPanel，工具箱页内嵌同一组件，避免两套动作编辑逻辑。
 */
import { NModal } from 'naive-ui'
import AssetActionsPanel from './AssetActionsPanel.vue'

defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [boolean] }>()

const close = (): void => emit('update:modelValue', false)
</script>

<template>
  <NModal
    :show="modelValue"
    preset="card"
    title="素材动作"
    :bordered="false"
    :style="{ width: '512px' }"
    @update:show="
      (v: boolean) => {
        if (!v) close()
      }
    "
  >
    <AssetActionsPanel @done="close" />
  </NModal>
</template>
