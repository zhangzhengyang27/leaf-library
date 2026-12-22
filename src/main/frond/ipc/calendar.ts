/**
 * Leaf × Frond · 日历 IPC（frond:calendar:*）
 */
import { ipcMain } from 'electron'
import type { CalendarProvider } from '@shared/frond/calendar'
import { calendarService } from '../services/CalendarService'
import { broadcastFrond, FROND_EVENTS } from './broadcast'

function asProvider(value: unknown): CalendarProvider {
  return value === 'system' ? 'system' : 'local'
}

export function registerCalendarIpcHandlers(): void {
  ipcMain.handle('frond:calendar:status', () => calendarService.getStatus())

  ipcMain.handle('frond:calendar:requestAccess', () => calendarService.requestAccess())

  ipcMain.handle('frond:calendar:next', () => calendarService.getNextEvent())

  ipcMain.handle('frond:calendar:schedule', (_e, days?: number) =>
    calendarService.getSchedule(typeof days === 'number' ? days : 7)
  )

  ipcMain.handle('frond:calendar:range', (_e, fromMs: number, toMs: number) => {
    const from = Number(fromMs)
    const to = Number(toMs)
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      return { auth: 'unsupported', events: [] }
    }
    return calendarService.getRange(from, to)
  })

  ipcMain.handle('frond:calendar:createEvent', async (_e, input: unknown, provider?: unknown) => {
    const result = await calendarService.createEvent(input, asProvider(provider))
    if (result.ok) broadcastFrond(FROND_EVENTS.calendar)
    return result
  })

  ipcMain.handle('frond:calendar:updateEvent', async (_e, id: string, input: unknown) => {
    const result = await calendarService.updateEvent(id, input)
    if (result.ok) broadcastFrond(FROND_EVENTS.calendar)
    return result
  })

  ipcMain.handle('frond:calendar:deleteEvent', async (_e, id: string) => {
    const result = await calendarService.deleteEvent(id)
    if (result.ok) broadcastFrond(FROND_EVENTS.calendar)
    return result
  })

  ipcMain.handle('frond:calendar:setAutoJoin', (_e, enabled: boolean) => {
    const next = calendarService.setAutoJoinEnabled(enabled === true)
    broadcastFrond(FROND_EVENTS.calendar)
    return next
  })
}
