import type { MessageApi } from 'naive-ui'

/**
 * Naive UI 反馈能力桥（D-034）
 *
 * Naive 的 useMessage() 只能在 NMessageProvider 子树内的 setup 中调用；
 * 而项目里大量提示调用发生在事件回调 / 模块级单例 composable 中（无组件实例）。
 * NaiveFeedbackBridge 在 App.vue 的 Provider 内挂载时把 message 实例注册到这里，
 * useToast() 等适配层再通过 getNaiveMessage() 取用——真正渲染的是 Naive 的全局消息。
 */
let messageApi: MessageApi | null = null

export function installNaiveMessage(api: MessageApi): void {
  messageApi = api
}

/** Provider 未挂载（如只挂载业务组件的单测）时返回 null，由调用方降级 */
export function getNaiveMessage(): MessageApi | null {
  return messageApi
}
