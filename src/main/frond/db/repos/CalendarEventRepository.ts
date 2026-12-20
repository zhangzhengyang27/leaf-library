/**
 * Frond · CalendarEventRepository（本地日历事件，应用域 leaf-app.db）
 */
import { v4 as uuidv4 } from 'uuid'
import type Database from 'better-sqlite3'
import { database } from '../database'
import { sqlFacade, type SqlDb } from '../typedSql'
import { now } from '../repo'

export interface LocalCalendarEvent {
  id: string
  title: string
  startMs: number
  endMs: number
  isAllDay: boolean
  location: string
  notes: string
  url: string
  createdAt: number
  updatedAt: number
}

interface CalendarEventRow {
  id: string
  title: string
  start_ms: number
  end_ms: number
  is_all_day: number
  location: string
  notes: string
  url: string
  created_at: number
  updated_at: number
}

export interface LocalCalendarEventInput {
  title: string
  startMs: number
  endMs: number
  isAllDay: boolean
  location: string
  notes: string
  url: string
}

export class CalendarEventRepository {
  constructor(private readonly _db?: Database.Database) {}

  private get db(): SqlDb {
    return sqlFacade(this._db ?? database.handle)
  }

  private fromRow(row: CalendarEventRow): LocalCalendarEvent {
    return {
      id: row.id,
      title: row.title,
      startMs: row.start_ms,
      endMs: row.end_ms,
      isAllDay: row.is_all_day === 1,
      location: row.location,
      notes: row.notes,
      url: row.url,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  /** 返回与 [fromMs, toMs) 有交集的本地事件，按开始时间升序 */
  listRange(fromMs: number, toMs: number): LocalCalendarEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM frond_calendar_events
          WHERE start_ms < @toMs AND end_ms > @fromMs
          ORDER BY start_ms ASC, end_ms ASC`
      )
      .all({ fromMs, toMs }) as CalendarEventRow[]
    return rows.map((r) => this.fromRow(r))
  }

  listFuture(nowMs: number, limit = 20): LocalCalendarEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM frond_calendar_events
          WHERE end_ms > @nowMs
          ORDER BY start_ms ASC, end_ms ASC
          LIMIT @limit`
      )
      .all({ nowMs, limit }) as CalendarEventRow[]
    return rows.map((r) => this.fromRow(r))
  }

  get(id: string): LocalCalendarEvent | null {
    const row = this.db
      .prepare('SELECT * FROM frond_calendar_events WHERE id = ?')
      .get(id) as CalendarEventRow | undefined
    return row ? this.fromRow(row) : null
  }

  create(input: LocalCalendarEventInput): LocalCalendarEvent {
    const ts = now()
    const event: LocalCalendarEvent = {
      id: uuidv4(),
      ...input,
      createdAt: ts,
      updatedAt: ts
    }
    this.db
      .prepare(
        `INSERT INTO frond_calendar_events
           (id, title, start_ms, end_ms, is_all_day, location, notes, url, created_at, updated_at)
         VALUES
           (@id, @title, @startMs, @endMs, @isAllDay, @location, @notes, @url, @createdAt, @updatedAt)`
      )
      .run({
        id: event.id,
        title: event.title,
        startMs: event.startMs,
        endMs: event.endMs,
        isAllDay: event.isAllDay ? 1 : 0,
        location: event.location,
        notes: event.notes,
        url: event.url,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt
      })
    return event
  }

  update(id: string, input: LocalCalendarEventInput): LocalCalendarEvent | null {
    const existing = this.get(id)
    if (!existing) return null
    const updatedAt = now()
    this.db
      .prepare(
        `UPDATE frond_calendar_events
            SET title = @title, start_ms = @startMs, end_ms = @endMs, is_all_day = @isAllDay,
                location = @location, notes = @notes, url = @url, updated_at = @updatedAt
          WHERE id = @id`
      )
      .run({
        id,
        title: input.title,
        startMs: input.startMs,
        endMs: input.endMs,
        isAllDay: input.isAllDay ? 1 : 0,
        location: input.location,
        notes: input.notes,
        url: input.url,
        updatedAt
      })
    return { ...existing, ...input, updatedAt }
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM frond_calendar_events WHERE id = ?').run(id)
    return Number(result.changes) > 0
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM frond_calendar_events').get() as
      | { n: number }
      | undefined
    return row?.n ?? 0
  }
}

export const calendarEventRepository = new CalendarEventRepository()