import { safeHandle } from '../../ipc/utils'
import { notesRepository } from '../db/repos/NotesRepository'
import { reminderRepository } from '../db/repos/ReminderRepository'
import type { NoteFilter, ReminderFilter } from '@shared/frond/wire/data'
import { broadcastFrond, FROND_EVENTS } from './broadcast'
import { closeFloatingNote, openFloatingNote } from '../windows/FloatingNoteWindowManager'
import {
  asRecord,
  optBool,
  optNullableId,
  optNumber,
  optString,
  optionalRecord,
  reqString
} from './sanitize'

function parseNoteFilter(raw: unknown): NoteFilter | undefined {
  const o = optionalRecord(raw)
  if (!o) return undefined
  const filter: NoteFilter = {}
  if ('folderId' in o) filter.folderId = optNullableId(o.folderId, 'folderId') ?? null
  if (o.isPinned !== undefined) filter.isPinned = optBool(o.isPinned, 'isPinned')
  if (o.isDeleted !== undefined) filter.isDeleted = optBool(o.isDeleted, 'isDeleted')
  if (o.search !== undefined) filter.search = optString(o.search, 'search', 200)
  return filter
}

function parseReminderFilter(raw: unknown): ReminderFilter {
  const o = optionalRecord(raw) ?? {}
  const filter: ReminderFilter = {}
  if (o.isCompleted !== undefined) filter.isCompleted = optBool(o.isCompleted, 'isCompleted')
  if (o.isDeleted !== undefined) filter.isDeleted = optBool(o.isDeleted, 'isDeleted')
  if (o.search !== undefined) filter.search = optString(o.search, 'search', 200)
  if (o.dueBefore !== undefined) filter.dueBefore = optNumber(o.dueBefore, 'dueBefore')
  return filter
}

export function registerNotesIpcHandlers(): void {
  safeHandle('frond:notes:list', (_e, filter: unknown) =>
    notesRepository.getNotes(parseNoteFilter(filter))
  )

  safeHandle('frond:notes:openFloating', (_e, id: unknown) => {
    const noteId = reqString(id, 'id', 200)
    if (!notesRepository.getNoteById(noteId)) return false
    return openFloatingNote(noteId)
  })

  safeHandle('frond:notes:closeFloating', (_e, id: unknown) =>
    closeFloatingNote(reqString(id, 'id', 200))
  )

  safeHandle(
    'frond:notes:get',
    (_e, id: unknown) => notesRepository.getNoteById(reqString(id, 'id', 200)) ?? null
  )

  safeHandle('frond:notes:add', (_e, raw: unknown) => {
    const o = optionalRecord(raw) ?? {}
    const created = notesRepository.addNote({
      title: optString(o.title, 'title', 200),
      content: optString(o.content, 'content', 1_000_000) ?? '',
      folderId: optNullableId(o.folderId, 'folderId') ?? null
    })
    broadcastFrond(FROND_EVENTS.notes)
    return created
  })

  safeHandle('frond:notes:update', (_e, id: unknown, raw: unknown) => {
    const o = asRecord(raw, 'updates')
    const updates: {
      title?: string
      content?: string
      folderId?: string | null
      isPinned?: boolean
    } = {}
    if (o.title !== undefined) updates.title = optString(o.title, 'title', 200) ?? ''
    if (o.content !== undefined) updates.content = optString(o.content, 'content', 1_000_000) ?? ''
    if (o.folderId !== undefined) updates.folderId = optNullableId(o.folderId, 'folderId') ?? null
    if (o.isPinned !== undefined) updates.isPinned = optBool(o.isPinned, 'isPinned')
    const updated = notesRepository.updateNote(reqString(id, 'id', 200), updates) ?? null
    if (updated) broadcastFrond(FROND_EVENTS.notes)
    return updated
  })

  safeHandle('frond:notes:trash', (_e, id: unknown) => {
    const ok = notesRepository.trashNote(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.notes)
    return ok
  })

  safeHandle('frond:notes:restore', (_e, id: unknown) => {
    const ok = notesRepository.restoreNote(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.notes)
    return ok
  })

  safeHandle('frond:notes:permanentDelete', (_e, id: unknown) => {
    const ok = notesRepository.permanentlyDeleteNote(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.notes)
    return ok
  })

  safeHandle('frond:notes:emptyTrash', () => {
    const n = notesRepository.emptyTrash()
    if (n > 0) broadcastFrond(FROND_EVENTS.notes)
    return n
  })

  safeHandle('frond:notes:togglePin', (_e, id: unknown) => {
    const updated = notesRepository.togglePin(reqString(id, 'id', 200)) ?? null
    if (updated) broadcastFrond(FROND_EVENTS.notes)
    return updated
  })

  safeHandle('frond:notes:statistics', () => notesRepository.getStatistics())
  safeHandle('frond:notes:folders', () => notesRepository.getFolders())

  safeHandle('frond:notes:addFolder', (_e, name: unknown) => {
    const created = notesRepository.addFolder(reqString(name, '文件夹名称', 80))
    broadcastFrond(FROND_EVENTS.notes)
    return created
  })

  safeHandle('frond:notes:updateFolder', (_e, id: unknown, name: unknown) => {
    const updated =
      notesRepository.updateFolder(reqString(id, 'id', 200), reqString(name, '文件夹名称', 80)) ??
      null
    if (updated) broadcastFrond(FROND_EVENTS.notes)
    return updated
  })

  safeHandle('frond:notes:deleteFolder', (_e, id: unknown) => {
    const ok = notesRepository.deleteFolder(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.notes)
    return ok
  })

  // ── 提醒 ──
  safeHandle('frond:reminders:list', (_e, filter: unknown) =>
    reminderRepository.list(parseReminderFilter(filter))
  )

  safeHandle('frond:reminders:get', (_e, id: unknown) =>
    reminderRepository.get(reqString(id, 'id', 200))
  )

  safeHandle('frond:reminders:create', (_e, raw: unknown) => {
    const o = asRecord(raw, 'reminder')
    const created = reminderRepository.create({
      title: reqString(o.title, '提醒标题', 200),
      notes: optString(o.notes, 'notes', 4000) ?? '',
      dueAt: o.dueAt === null ? null : (optNumber(o.dueAt, 'dueAt') ?? null),
      remindAt: o.remindAt === null ? null : (optNumber(o.remindAt, 'remindAt') ?? null)
    })
    broadcastFrond(FROND_EVENTS.reminders)
    return created
  })

  safeHandle('frond:reminders:update', (_e, id: unknown, raw: unknown) => {
    const o = asRecord(raw, 'updates')
    const patch: {
      title?: string
      notes?: string
      dueAt?: number | null
      remindAt?: number | null
    } = {}
    if (o.title !== undefined) patch.title = reqString(o.title, '提醒标题', 200)
    if (o.notes !== undefined) patch.notes = optString(o.notes, 'notes', 4000) ?? ''
    if (o.dueAt !== undefined)
      patch.dueAt = o.dueAt === null ? null : (optNumber(o.dueAt, 'dueAt') ?? null)
    if (o.remindAt !== undefined)
      patch.remindAt = o.remindAt === null ? null : (optNumber(o.remindAt, 'remindAt') ?? null)
    const updated = reminderRepository.update(reqString(id, 'id', 200), patch)
    if (updated) broadcastFrond(FROND_EVENTS.reminders)
    return updated
  })

  safeHandle('frond:reminders:complete', (_e, id: unknown) => {
    const updated = reminderRepository.complete(reqString(id, 'id', 200))
    if (updated) broadcastFrond(FROND_EVENTS.reminders)
    return updated
  })

  safeHandle('frond:reminders:uncomplete', (_e, id: unknown) => {
    const updated = reminderRepository.uncomplete(reqString(id, 'id', 200))
    if (updated) broadcastFrond(FROND_EVENTS.reminders)
    return updated
  })

  safeHandle('frond:reminders:remove', (_e, id: unknown) => {
    const ok = reminderRepository.remove(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.reminders)
    return ok
  })

  safeHandle('frond:reminders:permanentDelete', (_e, id: unknown) => {
    const ok = reminderRepository.permanentDelete(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.reminders)
    return ok
  })

  safeHandle('frond:reminders:countActive', () => reminderRepository.countActive())
}
