import { beforeEach, describe, expect, it, vi } from 'vitest'

const { shown, fake } = vi.hoisted(() => {
  type Row = {
    title?: string
    body?: string
    icon?: string
    silent?: boolean
    urgency?: string
    handlers: Record<string, () => void>
    closed: boolean
  }
  const rows: Row[] = []
  class Fake {
    static supported = true
    static isSupported(): boolean {
      return Fake.supported
    }
    private record: Row
    constructor(options: Record<string, unknown>) {
      this.record = {
        title: options.title as string,
        body: options.body as string,
        icon: options.icon as string | undefined,
        silent: options.silent as boolean,
        urgency: options.urgency as string,
        handlers: {},
        closed: false
      }
      rows.push(this.record)
    }
    on(event: string, cb: () => void): this {
      this.record.handlers[event] = cb
      return this
    }
    show(): void {
      // 测试只关心构造参数与 close 行为，不触发系统通知
    }
    close(): void {
      this.record.closed = true
      this.record.handlers.close?.()
    }
  }
  return { shown: rows, fake: Fake }
})

vi.mock('electron', () => ({ Notification: fake }))
vi.mock('../../utils/assetPath', () => ({ assetPath: () => '/tmp/leaf-icon.png' }))

const FakeNotification = fake

import { NotificationService, NotificationType } from '../NotificationService'

function service(): NotificationService {
  ;(NotificationService as unknown as { instance?: NotificationService }).instance = undefined
  return NotificationService.getInstance()
}

describe('NotificationService', () => {
  beforeEach(() => {
    shown.length = 0
    FakeNotification.supported = true
    vi.useFakeTimers()
  })

  it('show 创建通知并返回递增 id，错误/警告走 critical', () => {
    const svc = service()
    const a = svc.show(NotificationType.INFO, '标题', '正文')
    const b = svc.show(NotificationType.ERROR, '失败', '详情', { sound: true })
    expect(b).toBe(a + 1)
    expect(shown[0].urgency).toBe('normal')
    expect(shown[0].silent).toBe(true)
    expect(shown[1].urgency).toBe('critical')
    expect(shown[1].silent).toBe(false)
  })

  it('click / close 事件广播，取消订阅后不再收到', () => {
    const svc = service()
    const events: Array<{ id: number; kind: string }> = []
    const off = svc.onNotificationEvent((e) => events.push(e))
    svc.show(NotificationType.SUCCESS, '完成', 'ok')
    const record = shown[0]
    record.handlers.click?.()
    record.handlers.close?.()
    expect(events).toEqual([
      { id: 1, kind: 'click' },
      { id: 1, kind: 'close' }
    ])
    off()
    record.handlers.click?.()
    expect(events).toHaveLength(2)
  })

  it('超时自动关闭；timeout=0 不自动关闭', () => {
    const svc = service()
    svc.show(NotificationType.INFO, '三秒', 'x', { timeout: 3000 })
    svc.show(NotificationType.INFO, '常驻', 'x', { timeout: 0 })
    vi.advanceTimersByTime(3000)
    expect(shown[0].closed).toBe(true)
    expect(shown[1].closed).toBe(false)
  })

  it('close / closeAll 幂等关闭', () => {
    const svc = service()
    const id = svc.show(NotificationType.INFO, 'a', 'a')
    svc.close(id)
    svc.close(id)
    expect(shown[0].closed).toBe(true)

    svc.show(NotificationType.INFO, 'b', 'b')
    svc.show(NotificationType.INFO, 'c', 'c')
    svc.closeAll()
    expect(shown[1].closed).toBe(true)
    expect(shown[2].closed).toBe(true)
  })

  it('系统不支持时只返回 id，不创建通知', () => {
    FakeNotification.supported = false
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const svc = service()
    const id = svc.show(NotificationType.INFO, 'x', 'y')
    expect(id).toBe(1)
    expect(shown).toHaveLength(0)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('番茄钟与录屏通知的默认文案/声音/超时', () => {
    const svc = service()
    svc.showPomodoroNotification('start')
    svc.showPomodoroNotification('break', '休息', { sound: false })
    svc.showPomodoroNotification('complete')
    svc.showPomodoroNotification('remind', '提醒')
    svc.showRecordingNotification('start')
    svc.showRecordingNotification('stop')
    svc.showRecordingNotification('error')
    expect(shown.map((s) => s.title)).toEqual([
      '🍅 番茄钟开始',
      '☕ 休息时间',
      '✅ 任务完成',
      '番茄钟',
      '🔴 录制开始',
      '⏹️ 录制完成',
      '❌ 录制错误'
    ])
    expect(shown[1].silent).toBe(true)
    expect(shown[6].silent).toBe(true)
  })

  it('info/success/warning/error 包装', () => {
    const svc = service()
    svc.showInfo('i', 'i')
    svc.showSuccess('s', 's')
    svc.showWarning('w', 'w')
    svc.showError('e', 'e')
    expect(shown.map((s) => s.urgency)).toEqual(['normal', 'normal', 'critical', 'critical'])
    expect(shown[3].silent).toBe(true)
  })
})
