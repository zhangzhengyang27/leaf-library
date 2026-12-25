<script setup lang="ts">
import { useMessage } from 'naive-ui'
import { installNaiveMessage } from '@composables/naiveFeedback'

/**
 * NaiveFeedbackBridge · 把 NMessageProvider 的 message 实例注册到模块桥（D-034）
 *
 * 自身不渲染任何界面，只负责让组件树外（事件回调 / 单例 composable）的
 * useToast() 也能复用 Naive 的全局消息组件。
 */
const message = useMessage()
installNaiveMessage(message)
</script>

<template>
  <slot />
</template>
