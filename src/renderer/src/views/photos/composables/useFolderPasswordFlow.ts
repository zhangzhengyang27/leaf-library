/**
 * 文件夹密码保护弹窗流程（设置/更改/移除）：子文件夹卡片右键菜单使用。
 * 行为与侧栏 openFolderMenu 的密码分支一致：更改密码先验旧密码，再开第二个输入框。
 */
import { useDialogs } from './useDialogs'
import { useToast } from '@composables/useToast'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useFolderPasswordFlow() {
  const { requestPrompt } = useDialogs()
  const toast = useToast()

  function setOrChangePassword(
    fid: string,
    hasPassword: boolean,
    reload: () => Promise<void> | void
  ): void {
    if (!hasPassword) {
      requestPrompt({
        title: '设置文件夹密码',
        label: '输入文件夹密码',
        initialValue: '',
        confirmLabel: '保存',
        onSubmit: async (pw) => {
          if (!pw) return
          await window.api.photos.setFolderPassword(fid, pw)
          await reload()
          toast.success('文件夹密码已设置', { description: '打开该文件夹需输入密码' })
        }
      })
      return
    }
    requestPrompt({
      title: '更改文件夹密码',
      label: '输入当前密码',
      initialValue: '',
      confirmLabel: '下一步',
      onSubmit: async (oldPw) => {
        if (!oldPw) return
        const ok = await window.api.photos.verifyFolderPassword(fid, oldPw).catch(() => false)
        if (!ok) {
          toast.error('当前密码不正确')
          return
        }
        setTimeout(() => {
          requestPrompt({
            title: '更改文件夹密码',
            label: '输入新密码',
            initialValue: '',
            confirmLabel: '保存',
            onSubmit: async (pw) => {
              if (!pw) return
              await window.api.photos.setFolderPassword(fid, pw, oldPw)
              await reload()
              toast.success('文件夹密码已更新')
            }
          })
        }, 0)
      }
    })
  }

  function removePassword(fid: string, reload: () => Promise<void> | void): void {
    requestPrompt({
      title: '移除文件夹密码',
      label: '输入原密码',
      initialValue: '',
      confirmLabel: '移除',
      onSubmit: async (pw) => {
        const ok = await window.api.photos.removeFolderPassword(fid, pw)
        if (ok) {
          await reload()
          toast.success('已移除文件夹密码')
        } else {
          toast.error('密码错误，移除失败')
        }
      }
    })
  }

  return { setOrChangePassword, removePassword }
}
