/**
 * G-07：统一错误 toast。标题用业务动作，正文给原因 + 下一步，动作可复制原始详情。
 */
import { useToast } from '@composables/useToast'
import { humanizeError } from '@renderer/utils/humanError'

export function toastError(fallbackTitle: string, error: unknown): void {
  const human = humanizeError(error, fallbackTitle)
  const toast = useToast()
  toast.error(human.title, {
    description: `${human.reason}。下一步：${human.next}`,
    duration: 9000,
    action: {
      label: '复制详情',
      onClick: () => {
        void window.api.photos.copyText(
          `[Leaf] ${human.title}\n原因：${human.reason}\n下一步：${human.next}\n代码：${human.code ?? '-'}\n原始错误：${human.detail}`
        )
      }
    }
  })
}
