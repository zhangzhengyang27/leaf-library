import { BrowserWindow } from 'electron'
import { textExpansion } from '../modules/textExpansion'

/** 向所有存活的渲染窗口广播 Frond 数据变化事件（主窗口与胶囊都会收到） */
export function broadcastFrond(channel: string, payload?: unknown): void {
  // 片段增删改/导入后立即刷新文本扩展触发词缓存并重评估全局键订阅
  if (channel === FROND_EVENTS.snippets) {
    try {
      textExpansion.invalidateTriggers()
    } catch {
      /* 数据库尚未就绪（如单测环境）时忽略 */
    }
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    try {
      win.webContents.send(channel, payload)
    } catch {
      /* ignore destroyed webContents race */
    }
  }
}

export const FROND_EVENTS = {
  snippets: 'frond:snippets:changed',
  folders: 'frond:folders:changed',
  tags: 'frond:tags:changed',
  pomodoro: 'frond:pomodoro:changed',
  notes: 'frond:notes:changed',
  reminders: 'frond:reminders:changed',
  calendar: 'frond:calendar:changed',
  plugins: 'frond:plugins:changed',
  preferences: 'frond:preferences:changed',
  importDone: 'frond:import:done'
} as const
