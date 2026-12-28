import { afterEach, describe, expect, it, vi } from 'vitest'
import { cancelConfirm, confirmDialog, useDialogs } from '../useDialogs'

describe('useDialogs · Promise 风格 confirmDialog', () => {
  const { pendingConfirm, runConfirmed } = useDialogs()

  afterEach(() => {
    pendingConfirm.value = null
  })

  it('确认后 resolve(true) 并关闭确认框', async () => {
    const p = confirmDialog('标题', '正文', '继续')
    expect(pendingConfirm.value?.title).toBe('标题')
    expect(pendingConfirm.value?.confirmLabel).toBe('继续')

    await runConfirmed()
    await expect(p).resolves.toBe(true)
    expect(pendingConfirm.value).toBeNull()
  })

  it('取消（取消按钮 / 遮罩 / ESC）后 resolve(false)', async () => {
    const p = confirmDialog('标题', '正文', '继续')
    cancelConfirm()
    await expect(p).resolves.toBe(false)
    expect(pendingConfirm.value).toBeNull()
  })

  it('普通 requestConfirm 被取消时不执行 action', async () => {
    const action = vi.fn(async () => {})
    useDialogs().requestConfirm('标题', '正文', '确定', action)
    cancelConfirm()
    expect(action).not.toHaveBeenCalled()
    expect(pendingConfirm.value).toBeNull()
  })
})
