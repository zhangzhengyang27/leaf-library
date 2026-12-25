import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoRepository } from '../repos/PhotoRepository'
import { PhotoFolderRepository } from '../repos/PhotoFolderRepository'
import { SmartAlbumRepository } from '../repos/SmartAlbumRepository'
import { PhotoAnnotationRepository } from '../repos/PhotoAnnotationRepository'
import {
  handleMcpJsonRpc,
  type McpContext,
  type McpAuditEvent,
  type McpUndoEntry
} from '../../services/McpHandler'

/**
 * MCP 接入点单测（纯 JSON-RPC 分发，不依赖 HTTP/Electron）。
 * 阶段 5.2 起含可写工具：add_tags / import_paths / add_bookmark（create_album 已随
 * D-027 撤销手动相册移除）。
 */

function rpc(
  id: number | string,
  method: string,
  params?: Record<string, unknown>
): { jsonrpc: string; id: number | string; method: string; params?: Record<string, unknown> } {
  return { jsonrpc: '2.0', id, method, params }
}

describe('McpHandler', () => {
  let db: Database.Database
  let repo: PhotoRepository
  let folders: PhotoFolderRepository
  let smartAlbums: SmartAlbumRepository
  let annotations: PhotoAnnotationRepository
  let ctx: McpContext
  let resolveImage: Mock<[photoId: string, size: 'thumb' | 'original'], Promise<string | null>>
  const enqueued: string[] = []
  const addBookmark = vi.fn()
  const auditEvents: McpAuditEvent[] = []
  const undoStack: McpUndoEntry[] = []

  beforeEach(() => {
    db = createTestDb()
    repo = new PhotoRepository(db)
    folders = new PhotoFolderRepository(db)
    smartAlbums = new SmartAlbumRepository(db)
    annotations = new PhotoAnnotationRepository(db)
    enqueued.length = 0
    auditEvents.length = 0
    undoStack.length = 0
    addBookmark.mockReset()
    addBookmark.mockImplementation(async (url: string, _title?: string) =>
      repo.addPhoto(`/tmp/bookmark-${Date.now()}.png`, {
        kind: 'bookmark',
        source: 'bookmark',
        sourceUrl: url
      })
    )
    resolveImage = vi.fn(
      async (_photoId: string, _size: 'thumb' | 'original'): Promise<string | null> => null
    )
    ctx = {
      photos: repo,
      addBookmark,
      enqueue: (id) => enqueued.push(id),
      resolveImage,
      folders,
      smartAlbums,
      annotations,
      audit: (event) => auditEvents.push(event),
      recordUndo: (entry) => {
        const id = `undo-${undoStack.length + 1}`
        undoStack.unshift({ ...entry, id, at: Date.now() })
        return id
      },
      undoLast: () => undoStack.shift(),
      listUndo: () => undoStack.slice()
    }
  })

  afterEach(() => {
    closeTestDb(db)
  })

  function seed(): string {
    const photo = repo.addPhoto('/tmp/a.png', { kind: 'image' })
    const video = repo.addPhoto('/tmp/meeting-recording.mp4', { kind: 'video' })
    return `${photo.id},${video.id}`
  }

  it('initialize 返回协议版本与工具能力', async () => {
    const res = await handleMcpJsonRpc(rpc(1, 'initialize', {}), ctx)
    expect(res.status).toBe(200)
    const result = res.body!.result as Record<string, unknown>
    expect(result.protocolVersion).toBe('2025-06-18')
    expect(result.serverInfo).toMatchObject({ name: 'leaf-photos-mcp' })
  })

  it('notifications/initialized 为通知：body=null 且 202', async () => {
    const res = await handleMcpJsonRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx)
    expect(res.status).toBe(202)
    expect(res.body).toBeNull()
  })

  it('tools/list 列出 25 个工具（10 只读 + 15 可写）', async () => {
    const res = await handleMcpJsonRpc(rpc(2, 'tools/list'), ctx)
    const tools = (res.body!.result as { tools: Array<{ name: string }> }).tools
    expect(tools.map((t) => t.name)).toEqual([
      'leaf_photos_search',
      'leaf_photo_detail',
      'leaf_library_stats',
      'leaf_get_image',
      'leaf_list_tags',
      'leaf_remove_tags',
      'leaf_set_rating',
      'leaf_update_description',
      'leaf_add_tags',
      'leaf_import_paths',
      'leaf_add_bookmark',
      'leaf_list_folders',
      'leaf_create_folder',
      'leaf_move_to_folder',
      'leaf_list_smart_albums',
      'leaf_create_smart_album',
      'leaf_update_smart_album',
      'leaf_delete_smart_album',
      'leaf_create_annotation',
      'leaf_delete_annotation',
      'leaf_list_annotations',
      'leaf_delete_photos',
      'leaf_undo',
      'leaf_list_undo',
      'leaf_export_manifest'
    ])
  })

  it('I-10：只读 token 的 tools/list 只暴露只读工具，写调用被拒并记审计', async () => {
    const readCtx: McpContext = {
      ...ctx,
      principal: { tokenId: 't-read', name: '只读', scopes: ['read'] }
    }
    const listRes = await handleMcpJsonRpc(rpc(20, 'tools/list'), readCtx)
    const names = (listRes.body!.result as { tools: Array<{ name: string }> }).tools.map(
      (t) => t.name
    )
    expect(names).toContain('leaf_photos_search')
    expect(names).not.toContain('leaf_add_tags')
    expect(names).not.toContain('leaf_import_paths')

    const callRes = await handleMcpJsonRpc(
      rpc(21, 'tools/call', {
        name: 'leaf_add_tags',
        arguments: { ids: ['x'], tags: ['t'] }
      }),
      readCtx
    )
    const result = callRes.body!.result as { isError: boolean; content: Array<{ text: string }> }
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('PERMISSION_DENIED')
    expect(auditEvents.at(-1)).toMatchObject({
      tool: 'leaf_add_tags',
      ok: false,
      tokenId: 't-read',
      resultSummary: 'PERMISSION_DENIED: requires write'
    })
  })

  it('I-10：导入/整理 token 只看得到对应写工具，admin 不受限', async () => {
    const importCtx: McpContext = {
      ...ctx,
      principal: { tokenId: 't-import', name: '导入', scopes: ['read', 'import'] }
    }
    const importNames = (
      (await handleMcpJsonRpc(rpc(22, 'tools/list'), importCtx)).body!.result as {
        tools: Array<{ name: string }>
      }
    ).tools.map((t) => t.name)
    expect(importNames).toContain('leaf_import_paths')
    expect(importNames).not.toContain('leaf_create_folder')
    expect(importNames).not.toContain('leaf_add_tags')

    const adminNames = (
      (
        await handleMcpJsonRpc(rpc(23, 'tools/list'), {
          ...ctx,
          principal: { tokenId: 'master', name: '主 Token', scopes: ['admin'] }
        })
      ).body!.result as { tools: Array<{ name: string }> }
    ).tools.map((t) => t.name)
    expect(adminNames).toHaveLength(25)
  })

  it('tools/call search：keyword + kind 过滤', async () => {
    const [imgId, videoId] = seed().split(',')
    const res = await handleMcpJsonRpc(
      rpc(3, 'tools/call', {
        name: 'leaf_photos_search',
        arguments: { keyword: 'meeting', kind: 'video' }
      }),
      ctx
    )
    const result = res.body!.result as { content: Array<{ text: string }> }
    const data = JSON.parse(result.content[0].text) as { items: Array<{ id: string }> }
    expect(data.items).toHaveLength(1)
    expect(data.items[0].id).toBe(videoId)
    expect(data.items[0].id).not.toBe(imgId)
  })

  it('锁定时 tools/call 返回 403，不进入工具执行', async () => {
    seed()
    const lockedCtx: McpContext = { ...ctx, isLocked: () => true }
    const res = await handleMcpJsonRpc(
      rpc(16, 'tools/call', {
        name: 'leaf_photos_search',
        arguments: { keyword: 'a' }
      }),
      lockedCtx
    )
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({
      error: { code: -32001, message: 'Library is locked' }
    })
    // 元数据接口仍可用于探活/能力协商
    const listed = await handleMcpJsonRpc(rpc(17, 'tools/list'), lockedCtx)
    expect(listed.status).toBe(200)
  })

  it('tools/call detail：完整元数据；未知 id 报 not found', async () => {
    const [imgId] = seed().split(',')
    const res = await handleMcpJsonRpc(
      rpc(4, 'tools/call', { name: 'leaf_photo_detail', arguments: { id: imgId } }),
      ctx
    )
    const result = res.body!.result as { content: Array<{ text: string }> }
    const data = JSON.parse(result.content[0].text) as Record<string, unknown>
    expect(data.filePath).toBe('/tmp/a.png')

    const res2 = await handleMcpJsonRpc(
      rpc(5, 'tools/call', { name: 'leaf_photo_detail', arguments: { id: 'nope' } }),
      ctx
    )
    const result2 = res2.body!.result as { content: Array<{ text: string }> }
    expect(JSON.parse(result2.content[0].text)).toEqual({ error: 'not found' })
  })

  it('tools/call stats：按类型统计', async () => {
    seed()
    const res = await handleMcpJsonRpc(rpc(6, 'tools/call', { name: 'leaf_library_stats' }), ctx)
    const result = res.body!.result as { content: Array<{ text: string }> }
    const data = JSON.parse(result.content[0].text) as {
      byKind: Record<string, number>
      total: number
    }
    expect(data.total).toBe(2)
    expect(data.byKind).toMatchObject({ image: 1, video: 1 })
  })

  it('leaf_list_tags / remove_tags / set_rating / update_description 写回生效', async () => {
    const p = repo.addPhoto('/tmp/tagme.png', { kind: 'image' })
    repo.addTag(p.id, '风景')
    repo.addTag(p.id, '夜景')

    const listed = await handleMcpJsonRpc(
      rpc(20, 'tools/call', { name: 'leaf_list_tags', arguments: { prefix: '夜' } }),
      ctx
    )
    const tags = JSON.parse(
      (listed.body!.result as { content: Array<{ text: string }> }).content[0].text
    ) as { total: number; items: string[] }
    expect(tags.items).toEqual(['夜景'])

    const removed = await handleMcpJsonRpc(
      rpc(21, 'tools/call', {
        name: 'leaf_remove_tags',
        arguments: { ids: [p.id], tags: ['风景'] }
      }),
      ctx
    )
    expect(
      JSON.parse((removed.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ removed: 1 })
    expect(repo.getPhotoById(p.id)?.tags).toEqual(['夜景'])

    const rated = await handleMcpJsonRpc(
      rpc(22, 'tools/call', {
        name: 'leaf_set_rating',
        arguments: { ids: [p.id], rating: 4.6 }
      }),
      ctx
    )
    expect(
      JSON.parse((rated.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ applied: 1, rating: 5 })
    expect(repo.getPhotoById(p.id)?.rating).toBe(5)

    const described = await handleMcpJsonRpc(
      rpc(23, 'tools/call', {
        name: 'leaf_update_description',
        arguments: { id: p.id, description: '雨夜街景' }
      }),
      ctx
    )
    expect(
      JSON.parse((described.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ description: '雨夜街景' })
  })

  it('resources/prompts：stats/tags 资源、photo 模板与两条提示', async () => {
    seed()
    const init = await handleMcpJsonRpc(rpc(30, 'initialize'), ctx)
    const caps = (init.body!.result as { capabilities: Record<string, unknown> }).capabilities
    expect(caps).toHaveProperty('resources')
    expect(caps).toHaveProperty('prompts')

    const list = await handleMcpJsonRpc(rpc(31, 'resources/list'), ctx)
    expect((list.body!.result as { resources: unknown[] }).resources).toHaveLength(2)

    const stats = await handleMcpJsonRpc(
      rpc(32, 'resources/read', { uri: 'leaf://library/stats' }),
      ctx
    )
    const contents = (stats.body!.result as { contents: Array<{ text: string }> }).contents
    expect(JSON.parse(contents[0].text)).toMatchObject({ total: 2 })

    const prompts = await handleMcpJsonRpc(rpc(33, 'prompts/list'), ctx)
    expect(
      (prompts.body!.result as { prompts: Array<{ name: string }> }).prompts.map((p) => p.name)
    ).toEqual(['library_overview', 'find_and_tag'])

    const got = await handleMcpJsonRpc(
      rpc(34, 'prompts/get', {
        name: 'find_and_tag',
        arguments: { keyword: 'meeting', tag: '会议' }
      }),
      ctx
    )
    const messages = (got.body!.result as { messages: Array<{ content: { text: string } }> })
      .messages
    expect(messages[0].content.text).toContain('leaf_photos_search')
    expect(messages[0].content.text).toContain('会议')
  })

  it('leaf_get_image original：返回 image content（base64 解回 PNG 魔数，mimeType 按扩展名）', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'leaf-mcp-img-'))
    const pngPath = join(tmp, 'pic.png')
    // 只关心魔数与管道：8 字节 PNG 签名 + 任意尾部
    const pngBytes = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('rest')
    ])
    writeFileSync(pngPath, pngBytes)
    const photo = repo.addPhoto(pngPath, { kind: 'image' })
    resolveImage.mockResolvedValue(pngPath)

    const res = await handleMcpJsonRpc(
      rpc(11, 'tools/call', {
        name: 'leaf_get_image',
        arguments: { id: photo.id, size: 'original' }
      }),
      ctx
    )
    const result = res.body!.result as {
      content: Array<{ type: string; data: string; mimeType: string }>
    }
    expect(result.content[0].type).toBe('image')
    expect(result.content[0].mimeType).toBe('image/png')
    const decoded = Buffer.from(result.content[0].data, 'base64')
    expect(decoded.subarray(0, 4)).toEqual(pngBytes.subarray(0, 4))
    expect(resolveImage).toHaveBeenCalledWith(photo.id, 'original')
    rmSync(tmp, { recursive: true, force: true })
  })

  it('leaf_get_image 缺省 size=thumb：mimeType 固定 image/jpeg（缩略图恒为落盘 jpg）', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'leaf-mcp-img-'))
    const thumbPath = join(tmp, '256.jpg')
    writeFileSync(thumbPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    const photo = repo.addPhoto(join(tmp, 'pic.png'), { kind: 'image' })
    resolveImage.mockResolvedValue(thumbPath)

    const res = await handleMcpJsonRpc(
      rpc(12, 'tools/call', { name: 'leaf_get_image', arguments: { id: photo.id } }),
      ctx
    )
    const result = res.body!.result as {
      content: Array<{ type: string; data: string; mimeType: string }>
    }
    expect(result.content[0].mimeType).toBe('image/jpeg')
    expect(resolveImage).toHaveBeenCalledWith(photo.id, 'thumb')
    rmSync(tmp, { recursive: true, force: true })
  })

  it('leaf_get_image：素材不存在 / id 形状非法 / 非位图 original 均 isError', async () => {
    // 合法 uuid 但库里没有
    const missing = await handleMcpJsonRpc(
      rpc(13, 'tools/call', {
        name: 'leaf_get_image',
        arguments: { id: '00000000-0000-4000-8000-000000000000' }
      }),
      ctx
    )
    expect((missing.body!.result as { isError: boolean }).isError).toBe(true)

    // 形状不是 uuid：连 SQL 都不落
    const badShape = await handleMcpJsonRpc(
      rpc(14, 'tools/call', { name: 'leaf_get_image', arguments: { id: '../../etc/passwd' } }),
      ctx
    )
    expect((badShape.body!.result as { isError: boolean }).isError).toBe(true)
    expect(resolveImage).not.toHaveBeenCalled()

    // 非位图（.mp4）请求 original：明确报错而不是把字节当图回
    const video = repo.addPhoto('/tmp/meeting-recording.mp4', { kind: 'video' })
    resolveImage.mockResolvedValue('/tmp/meeting-recording.mp4')
    const notImage = await handleMcpJsonRpc(
      rpc(15, 'tools/call', {
        name: 'leaf_get_image',
        arguments: { id: video.id, size: 'original' }
      }),
      ctx
    )
    const result = notImage.body!.result as { isError: boolean; content: Array<{ text: string }> }
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('not an image asset')
  })

  it('可写 add_tags：批量加标签（同名去重由仓储保证）', async () => {
    const [imgId, videoId] = seed().split(',')
    const res = await handleMcpJsonRpc(
      rpc(8, 'tools/call', {
        name: 'leaf_add_tags',
        arguments: { ids: [imgId, videoId], tags: ['待办', '评审'] }
      }),
      ctx
    )
    const result = res.body!.result as { content: Array<{ text: string }> }
    const data = JSON.parse(result.content[0].text) as { applied: number }
    expect(data.applied).toBe(4)
    const updated = repo.getPhotoById(imgId)!
    expect(updated.tags).toEqual(expect.arrayContaining(['待办', '评审']))
  })

  it('可写 import_paths：入库新文件并触发后台处理', async () => {
    // 代码审查 P1：import_paths 现在要求绝对路径且文件真实存在（防灌库/读任意路径）
    const tmp = mkdtempSync(join(tmpdir(), 'leaf-mcp-'))
    const p1 = join(tmp, 'new-photo.png')
    const p2 = join(tmp, 'another.jpg')
    writeFileSync(p1, 'fake')
    writeFileSync(p2, 'fake')
    const res = await handleMcpJsonRpc(
      rpc(9, 'tools/call', {
        name: 'leaf_import_paths',
        arguments: { paths: [p1, p2, '/no/such/file.png'] }
      }),
      ctx
    )
    const result = res.body!.result as { content: Array<{ text: string }> }
    const data = JSON.parse(result.content[0].text) as {
      added: number
      skipped: number
      items: Array<{ id: string }>
    }
    expect(data.added).toBe(2)
    expect(data.skipped).toBe(1) // 不存在的路径被跳过
    expect(data.items).toHaveLength(2)
    expect(enqueued).toEqual(expect.arrayContaining(data.items.map((i) => i.id)))
    rmSync(tmp, { recursive: true, force: true })
  })

  it('可写 add_bookmark：调用 BookmarkService 并返回书签素材', async () => {
    const res = await handleMcpJsonRpc(
      rpc(10, 'tools/call', {
        name: 'leaf_add_bookmark',
        arguments: { url: 'https://example.com/leaf', title: 'Leaf 官网' }
      }),
      ctx
    )
    const result = res.body!.result as { content: Array<{ text: string }> }
    const data = JSON.parse(result.content[0].text) as { id: string; sourceUrl: string }
    expect(data.sourceUrl).toBe('https://example.com/leaf')
    expect(addBookmark).toHaveBeenCalledWith('https://example.com/leaf', 'Leaf 官网')
    expect(repo.getPhotoById(data.id)?.kind).toBe('bookmark')
  })

  it('E-16：文件夹创建/归组/列举与标注读取', async () => {
    const [imgId] = seed().split(',')
    const created = await handleMcpJsonRpc(
      rpc(40, 'tools/call', {
        name: 'leaf_create_folder',
        arguments: { name: '客户交付' }
      }),
      ctx
    )
    const folder = JSON.parse(
      (created.body!.result as { content: Array<{ text: string }> }).content[0].text
    ) as { id: string; name: string }
    expect(folder.name).toBe('客户交付')

    const moved = await handleMcpJsonRpc(
      rpc(41, 'tools/call', {
        name: 'leaf_move_to_folder',
        arguments: { ids: [imgId], folderId: folder.id }
      }),
      ctx
    )
    expect(
      JSON.parse((moved.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ moved: 1, folderId: folder.id })
    expect(repo.getPhotoById(imgId)?.folderId).toBe(folder.id)

    const listed = await handleMcpJsonRpc(rpc(42, 'tools/call', { name: 'leaf_list_folders' }), ctx)
    const foldersData = JSON.parse(
      (listed.body!.result as { content: Array<{ text: string }> }).content[0].text
    ) as { total: number; items: Array<{ id: string; path: string; photoCount: number }> }
    expect(foldersData.items.find((f) => f.id === folder.id)?.path).toBe('客户交付')
    expect(foldersData.items.find((f) => f.id === folder.id)?.photoCount).toBe(1)

    annotations.create(imgId, { body: '客户要求留白' })
    const anno = await handleMcpJsonRpc(
      rpc(43, 'tools/call', { name: 'leaf_list_annotations', arguments: { id: imgId } }),
      ctx
    )
    const annoData = JSON.parse(
      (anno.body!.result as { content: Array<{ text: string }> }).content[0].text
    ) as { total: number; items: Array<{ body: string }> }
    expect(annoData.total).toBe(1)
    expect(annoData.items[0].body).toBe('客户要求留白')
  })

  it('E-16 智能夹 CRUD：创建/改规则/软删，dryRun 不写库，坏规则拒绝', async () => {
    const created = await handleMcpJsonRpc(
      rpc(44, 'tools/call', {
        name: 'leaf_create_smart_album',
        arguments: { name: '夜景', rules: { match: 'all', minRating: 4 } }
      }),
      ctx
    )
    const album = JSON.parse(
      (created.body!.result as { content: Array<{ text: string }> }).content[0].text
    ) as { album: { id: string; name: string } }
    expect(album.album.name).toBe('夜景')
    expect(smartAlbums.list().some((a) => a.id === album.album.id)).toBe(true)

    const bad = await handleMcpJsonRpc(
      rpc(441, 'tools/call', {
        name: 'leaf_create_smart_album',
        arguments: { name: '坏规则', rules: { groups: 'not-an-array' } }
      }),
      ctx
    )
    expect((bad.body!.result as { isError: boolean }).isError).toBe(true)

    const updated = await handleMcpJsonRpc(
      rpc(45, 'tools/call', {
        name: 'leaf_update_smart_album',
        arguments: { id: album.album.id, name: '夜景精选', rules: { match: 'any', minRating: 5 } }
      }),
      ctx
    )
    expect(
      JSON.parse((updated.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ album: { id: album.album.id, name: '夜景精选' } })

    const dry = await handleMcpJsonRpc(
      rpc(46, 'tools/call', {
        name: 'leaf_delete_smart_album',
        arguments: { id: album.album.id, dryRun: true }
      }),
      ctx
    )
    expect(
      JSON.parse((dry.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ dryRun: true, id: album.album.id })
    expect(smartAlbums.list().some((a) => a.id === album.album.id)).toBe(true)

    const removed = await handleMcpJsonRpc(
      rpc(47, 'tools/call', {
        name: 'leaf_delete_smart_album',
        arguments: { id: album.album.id }
      }),
      ctx
    )
    expect(
      JSON.parse((removed.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ deleted: true })
    expect(smartAlbums.list().some((a) => a.id === album.album.id)).toBe(false)
  })

  it('E-16 标注写入/删除：写入后可按素材列出，删除后为空', async () => {
    const [imgId] = seed().split(',')
    const created = await handleMcpJsonRpc(
      rpc(48, 'tools/call', {
        name: 'leaf_create_annotation',
        arguments: { photoId: imgId, body: '这里要留白', rect: { x: 10, y: 10, w: 100, h: 100 } }
      }),
      ctx
    )
    const createdData = JSON.parse(
      (created.body!.result as { content: Array<{ text: string }> }).content[0].text
    ) as { id: string }
    expect(createdData.id).toBeTruthy()
    expect(annotations.listByPhotoId(imgId)).toHaveLength(1)

    const removed = await handleMcpJsonRpc(
      rpc(49, 'tools/call', {
        name: 'leaf_delete_annotation',
        arguments: { id: createdData.id }
      }),
      ctx
    )
    expect(
      JSON.parse((removed.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ deleted: true })
    expect(annotations.listByPhotoId(imgId)).toHaveLength(0)
  })

  it('E-16/E-17：删除 dryRun 不移库、导出 CSV、写调用留审计', async () => {
    const [imgId, videoId] = seed().split(',')
    repo.addTag(imgId, '交付')

    const dry = await handleMcpJsonRpc(
      rpc(50, 'tools/call', {
        name: 'leaf_delete_photos',
        arguments: { ids: [imgId], dryRun: true }
      }),
      ctx
    )
    expect(
      JSON.parse((dry.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ dryRun: true, wouldDelete: 1 })
    expect(repo.getPhotoById(imgId)).toBeTruthy()

    const exported = await handleMcpJsonRpc(
      rpc(51, 'tools/call', {
        name: 'leaf_export_manifest',
        arguments: { ids: [imgId] }
      }),
      ctx
    )
    const csv = (
      JSON.parse(
        (exported.body!.result as { content: Array<{ text: string }> }).content[0].text
      ) as { csv: string }
    ).csv
    expect(csv).toContain('fileName')
    expect(csv).toContain('交付')

    // 审计：dryRun 与成功调用都留痕，参数只记摘要
    expect(auditEvents.some((e) => e.tool === 'leaf_delete_photos' && e.dryRun)).toBe(true)
    expect(auditEvents.some((e) => e.tool === 'leaf_export_manifest' && e.ok)).toBe(true)
    expect(JSON.stringify(auditEvents)).not.toContain('交付')
    expect(repo.getPhotoById(videoId)).toBeTruthy()
  })

  it('E-17：归组与移入回收站可撤销', async () => {
    const [imgId] = seed().split(',')
    const folder = folders.create('临时归组')
    const moved = await handleMcpJsonRpc(
      rpc(60, 'tools/call', {
        name: 'leaf_move_to_folder',
        arguments: { ids: [imgId], folderId: folder.id }
      }),
      ctx
    )
    expect(
      JSON.parse((moved.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ moved: 1, undoId: 'undo-1' })
    expect(repo.getPhotoById(imgId)?.folderId).toBe(folder.id)

    const undone = await handleMcpJsonRpc(
      rpc(61, 'tools/call', { name: 'leaf_undo', arguments: {} }),
      ctx
    )
    expect(
      JSON.parse((undone.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ undone: true, restored: 1 })
    expect(repo.getPhotoById(imgId)?.folderId ?? null).toBeNull()

    await handleMcpJsonRpc(
      rpc(62, 'tools/call', {
        name: 'leaf_delete_photos',
        arguments: { ids: [imgId] }
      }),
      ctx
    )
    expect(repo.getPhotoById(imgId)).toBeUndefined()
    const restored = await handleMcpJsonRpc(
      rpc(63, 'tools/call', { name: 'leaf_undo', arguments: {} }),
      ctx
    )
    expect(
      JSON.parse((restored.body!.result as { content: Array<{ text: string }> }).content[0].text)
    ).toMatchObject({ undone: true, restored: 1 })
    expect(repo.getPhotoById(imgId)).toBeTruthy()
  })

  it('未知工具 → -32602；未知方法 → -32601', async () => {
    const badTool = await handleMcpJsonRpc(rpc(11, 'tools/call', { name: 'nope' }), ctx)
    expect((badTool.body!.error as { code: number }).code).toBe(-32602)
    const badMethod = await handleMcpJsonRpc(rpc(12, 'unknown/method'), ctx)
    expect((badMethod.body!.error as { code: number }).code).toBe(-32601)
  })
})
