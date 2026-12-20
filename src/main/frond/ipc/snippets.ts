import { BrowserWindow, dialog } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { safeHandle } from '../../ipc/utils'
import { snippetRepository } from '../db/repos/SnippetRepository'
import {
  buildExportPayload,
  parseImportPayload,
  partitionForImport
} from '../services/SnippetTransferService'
import {
  espansoItemsToSnippets,
  parseEspansoYaml,
  type EspansoParseOutcome
} from '../services/EspansoImportService'
import { folderRepository } from '../db/repos/FolderRepository'
import { tagRepository } from '../db/repos/TagRepository'
import type { Folder, Snippet, SnippetContent, SnippetFilter } from '@shared/frond/wire/data'
import { broadcastFrond, FROND_EVENTS } from './broadcast'
import {
  asRecord,
  optBool,
  optNullableId,
  optString,
  optionalRecord,
  reqPositiveInt,
  reqString,
  stringArray
} from './sanitize'

function parseFilter(raw: unknown): SnippetFilter | undefined {
  const o = optionalRecord(raw)
  if (!o) return undefined
  const filter: SnippetFilter = {}
  if ('folderId' in o) {
    const f = optNullableId(o.folderId, 'folderId')
    if (f !== undefined) filter.folderId = f
  }
  if (o.tagId !== undefined) filter.tagId = String(o.tagId)
  if (o.isFavorites !== undefined) filter.isFavorites = optBool(o.isFavorites, 'isFavorites')
  if (o.isDeleted !== undefined) filter.isDeleted = optBool(o.isDeleted, 'isDeleted')
  if (o.isInbox !== undefined) filter.isInbox = optBool(o.isInbox, 'isInbox')
  if (o.search !== undefined) filter.search = optString(o.search, 'search', 200)
  return filter
}

function parseContents(raw: unknown): SnippetContent[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) throw new Error('contents 必须是数组')
  return raw.slice(0, 50).map((item) => {
    const o = asRecord(item, 'contents[]')
    const label = optString(o.label, 'label', 120) ?? '文本'
    const value = optString(o.value, 'value', 200_000) ?? ''
    const language = optString(o.language, 'language', 40) ?? 'plaintext'
    const contentType = o.contentType === 'rich' ? 'rich' : 'text'
    return {
      id: typeof o.id === 'string' ? o.id : '',
      label,
      value,
      language,
      contentType
    }
  })
}

function parseSnippetInput(raw: unknown): Omit<Snippet, 'id' | 'createdAt' | 'updatedAt'> {
  const o = asRecord(raw, 'snippet')
  const contents = parseContents(o.contents) ?? []
  return {
    name: reqString(o.name, '片段名称', 200),
    description: optString(o.description, '描述', 2000),
    contents,
    trigger: optString(o.trigger, '触发词', 40)?.trim() ?? '',
    folderId: optNullableId(o.folderId, 'folderId') ?? null,
    tagIds: stringArray(o.tagIds, 'tagIds'),
    isDeleted: o.isDeleted === true,
    isFavorites: o.isFavorites === true
  }
}

function parseSnippetUpdates(raw: unknown): Partial<Snippet> {
  const o = asRecord(raw, 'updates')
  const updates: Partial<Snippet> = {}
  if (o.name !== undefined) updates.name = reqString(o.name, '片段名称', 200)
  if (o.description !== undefined) updates.description = optString(o.description, '描述', 2000)
  if (o.contents !== undefined) updates.contents = parseContents(o.contents) ?? []
  if (o.trigger !== undefined) updates.trigger = optString(o.trigger, '触发词', 40)?.trim() ?? ''
  if (o.folderId !== undefined) updates.folderId = optNullableId(o.folderId, 'folderId') ?? null
  if (o.tagIds !== undefined) updates.tagIds = stringArray(o.tagIds, 'tagIds')
  if (o.isFavorites !== undefined) updates.isFavorites = optBool(o.isFavorites, 'isFavorites')
  return updates
}

/** 导入文件大小上限：超大 JSON/YAML 在主进程同步解析会冻结全应用 */
const SNIPPET_IMPORT_MAX_BYTES = 20 * 1024 * 1024

export function registerSnippetIpcHandlers(): void {
  safeHandle('frond:snippets:list', (_e, rawFilter: unknown) =>
    snippetRepository.getSnippets(parseFilter(rawFilter))
  )

  safeHandle(
    'frond:snippets:page',
    (_e, rawFilter: unknown, rawLimit: unknown, rawOffset: unknown) => {
      const all = snippetRepository.getSnippets(parseFilter(rawFilter))
      const limit = reqPositiveInt(rawLimit, 'limit', 50, 500)
      const offset =
        typeof rawOffset === 'number' && Number.isFinite(rawOffset)
          ? Math.max(0, Math.floor(rawOffset))
          : 0
      return { items: all.slice(offset, offset + limit), total: all.length }
    }
  )

  safeHandle('frond:snippets:quickSearch', (_e, query: unknown, limit: unknown) => {
    const q = optString(query, 'query', 120) ?? ''
    if (!q.trim()) return []
    return snippetRepository.quickSearch(q, reqPositiveInt(limit, 'limit', 8, 30))
  })

  safeHandle('frond:snippets:get', (_e, id: unknown) =>
    snippetRepository.getSnippetById(reqString(id, 'id', 200))
  )

  safeHandle('frond:snippets:add', (_e, raw: unknown) => {
    const created = snippetRepository.addSnippet(parseSnippetInput(raw))
    broadcastFrond(FROND_EVENTS.snippets)
    return created
  })

  safeHandle('frond:snippets:update', (_e, id: unknown, raw: unknown) => {
    const updated = snippetRepository.updateSnippet(
      reqString(id, 'id', 200),
      parseSnippetUpdates(raw)
    )
    if (updated) broadcastFrond(FROND_EVENTS.snippets)
    return updated ?? null
  })

  safeHandle('frond:snippets:delete', (_e, id: unknown) => {
    const ok = snippetRepository.deleteSnippet(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.snippets)
    return ok
  })

  safeHandle('frond:snippets:restore', (_e, id: unknown) => {
    const ok = snippetRepository.restoreSnippet(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.snippets)
    return ok
  })

  safeHandle('frond:snippets:permanentDelete', (_e, id: unknown) => {
    const ok = snippetRepository.permanentlyDeleteSnippet(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.snippets)
    return ok
  })

  safeHandle('frond:snippets:duplicate', (_e, id: unknown) => {
    const dup = snippetRepository.duplicateSnippet(reqString(id, 'id', 200)) ?? null
    if (dup) broadcastFrond(FROND_EVENTS.snippets)
    return dup
  })

  safeHandle('frond:snippets:statistics', () => snippetRepository.getStatistics())

  safeHandle('frond:snippets:emptyTrash', () => {
    const n = snippetRepository.emptyTrash()
    if (n > 0) broadcastFrond(FROND_EVENTS.snippets)
    return n
  })

  // ── 片段导入导出（对话框绑定发起方窗口）──
  safeHandle('frond:snippets:exportAll', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const snippets = snippetRepository.getSnippets({ isDeleted: false })
    const payload = buildExportPayload(snippets)
    const opts = {
      title: '导出代码片段',
      defaultPath: `leaf-snippets-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return { ok: false, canceled: true }
    try {
      await writeFile(res.filePath, JSON.stringify(payload, null, 2), 'utf-8')
    } catch (error) {
      return { ok: false, error: `写入文件失败：${(error as Error).message}` }
    }
    return { ok: true, filePath: res.filePath, count: snippets.length }
  })

  safeHandle('frond:snippets:importFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const fail = (error: string): Record<string, unknown> => ({
      ok: false,
      error,
      imported: 0,
      skipped: 0,
      total: 0
    })
    const opts = {
      title: '导入代码片段',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile' as const]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: false, canceled: true, imported: 0, skipped: 0, total: 0 }
    }
    let jsonText: string
    try {
      const filePath = res.filePaths[0]!
      const info = await stat(filePath)
      if (info.size > SNIPPET_IMPORT_MAX_BYTES) {
        return fail(`文件超过 ${SNIPPET_IMPORT_MAX_BYTES / 1024 / 1024}MB 上限`)
      }
      jsonText = await readFile(filePath, 'utf-8')
    } catch (error) {
      return fail(`读取文件失败：${(error as Error).message}`)
    }
    const parsed = parseImportPayload(jsonText)
    if (!parsed.ok) return fail(parsed.error)
    const existingIds = new Set(snippetRepository.getSnippets().map((s) => s.id))
    const { toImport, skipped } = partitionForImport(parsed.snippets, existingIds)
    if (toImport.length > 0) {
      const imported = snippetRepository.importMany(toImport as unknown as Snippet[])
      broadcastFrond(FROND_EVENTS.snippets)
      return { ok: true, imported, skipped, total: parsed.snippets.length }
    }
    return { ok: true, imported: 0, skipped, total: parsed.snippets.length }
  })

  safeHandle('frond:snippets:importEspanso', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const fail = (error: string): Record<string, unknown> => ({
      ok: false,
      error,
      imported: 0,
      skipped: 0,
      total: 0,
      warnings: []
    })
    const opts = {
      title: '从 Espanso 导入片段',
      filters: [{ name: 'YAML', extensions: ['yml', 'yaml'] }],
      properties: ['openFile' as const]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: false, canceled: true, imported: 0, skipped: 0, total: 0, warnings: [] }
    }
    let yamlText: string
    try {
      const filePath = res.filePaths[0]!
      const info = await stat(filePath)
      if (info.size > SNIPPET_IMPORT_MAX_BYTES) {
        return fail(`文件超过 ${SNIPPET_IMPORT_MAX_BYTES / 1024 / 1024}MB 上限`)
      }
      yamlText = await readFile(filePath, 'utf-8')
    } catch (error) {
      return fail(`读取文件失败：${(error as Error).message}`)
    }
    let parsed: EspansoParseOutcome
    try {
      parsed = parseEspansoYaml(yamlText)
    } catch (error) {
      return fail((error as Error).message)
    }
    const existingTriggers = new Set(
      snippetRepository
        .getSnippets()
        .map((s) => s.trigger)
        .filter((t): t is string => !!t)
    )
    const seen = new Set<string>()
    const toImport = parsed.items.filter((item) => {
      if (existingTriggers.has(item.trigger) || seen.has(item.trigger)) return false
      seen.add(item.trigger)
      return true
    })
    if (toImport.length > 0) {
      snippetRepository.importMany(
        espansoItemsToSnippets(toImport, Date.now()) as unknown as Snippet[]
      )
      broadcastFrond(FROND_EVENTS.snippets)
    }
    return {
      ok: true,
      imported: toImport.length,
      skipped: parsed.items.length - toImport.length,
      total: parsed.items.length,
      warnings: parsed.warnings
    }
  })

  // ── 片段文件夹 ──
  safeHandle('frond:folders:list', () => folderRepository.getAllFolders())
  safeHandle('frond:folders:tree', () => folderRepository.getFolderTree())

  safeHandle('frond:folders:add', (_e, raw: unknown) => {
    const o = asRecord(raw, 'folder')
    const created = folderRepository.addFolder({
      name: reqString(o.name, '文件夹名称', 120),
      parentId: optNullableId(o.parentId, 'parentId') ?? null,
      icon: optNullableId(o.icon, 'icon') ?? null,
      defaultLanguage: optString(o.defaultLanguage, 'defaultLanguage', 40) ?? 'plaintext',
      isOpen: o.isOpen === true,
      orderIndex:
        typeof o.orderIndex === 'number' && Number.isFinite(o.orderIndex) ? o.orderIndex : 0
    })
    broadcastFrond(FROND_EVENTS.folders)
    return created
  })

  safeHandle('frond:folders:update', (_e, id: unknown, raw: unknown) => {
    const o = asRecord(raw, 'updates')
    const updates: Partial<Folder> = {}
    if (o.name !== undefined) updates.name = reqString(o.name, '文件夹名称', 120)
    if (o.icon !== undefined) updates.icon = optNullableId(o.icon, 'icon') ?? null
    if (o.defaultLanguage !== undefined)
      updates.defaultLanguage = optString(o.defaultLanguage, 'defaultLanguage', 40) ?? 'plaintext'
    if (o.isOpen !== undefined) updates.isOpen = optBool(o.isOpen, 'isOpen')
    const updated = folderRepository.updateFolder(reqString(id, 'id', 200), updates)
    if (updated) broadcastFrond(FROND_EVENTS.folders)
    return updated ?? null
  })

  safeHandle('frond:folders:delete', (_e, id: unknown) => {
    const ok = folderRepository.deleteFolder(reqString(id, 'id', 200))
    if (ok) {
      broadcastFrond(FROND_EVENTS.folders)
      broadcastFrond(FROND_EVENTS.snippets)
    }
    return ok
  })

  safeHandle('frond:folders:canMove', (_e, id: unknown, targetParentId: unknown) =>
    folderRepository.canMoveFolder(
      reqString(id, 'id', 200),
      optNullableId(targetParentId, 'targetParentId') ?? null
    )
  )

  safeHandle(
    'frond:folders:updateOrder',
    (_e, id: unknown, newParentId: unknown, orderIndex: unknown) => {
      folderRepository.updateFolderOrder(
        reqString(id, 'id', 200),
        optNullableId(newParentId, 'newParentId') ?? null,
        typeof orderIndex === 'number' && Number.isFinite(orderIndex)
          ? Math.max(0, Math.floor(orderIndex))
          : 0
      )
      broadcastFrond(FROND_EVENTS.folders)
      return true
    }
  )

  // ── 标签 ──
  safeHandle('frond:tags:list', () => tagRepository.all())

  safeHandle('frond:tags:add', (_e, name: unknown, opts: unknown) => {
    const o = optionalRecord(opts) ?? {}
    const created = tagRepository.create(reqString(name, '标签名称', 80), {
      color: optString(o.color, 'color', 20),
      icon: optString(o.icon, 'icon', 40),
      parentId: optString(o.parentId, 'parentId', 200)
    })
    broadcastFrond(FROND_EVENTS.tags)
    return created
  })

  safeHandle('frond:tags:update', (_e, id: unknown, raw: unknown) => {
    const o = asRecord(raw, 'updates')
    const updated = tagRepository.update(reqString(id, 'id', 200), {
      name: o.name !== undefined ? reqString(o.name, '标签名称', 80) : undefined,
      color: o.color !== undefined ? optNullableId(o.color, 'color') : undefined,
      icon: o.icon !== undefined ? optNullableId(o.icon, 'icon') : undefined,
      parentId: o.parentId !== undefined ? optNullableId(o.parentId, 'parentId') : undefined
    })
    if (updated) broadcastFrond(FROND_EVENTS.tags)
    return updated ?? null
  })

  safeHandle('frond:tags:delete', (_e, id: unknown) => {
    const ok = tagRepository.softDelete(reqString(id, 'id', 200))
    if (ok) {
      broadcastFrond(FROND_EVENTS.tags)
      broadcastFrond(FROND_EVENTS.snippets)
    }
    return ok
  })
}
