import { csvCell } from '@shared/csv'
import type { SmartAlbumRules } from '../db/smartAlbumRules'
import {
  folderPathOf,
  isDryRun,
  smartAlbumRules,
  stringIds,
  type ToolDef
} from './mcpTypes'

/** E-16/E-17：文件夹、智能夹、标注、软删除、撤销与 CSV 导出 */
export const MCP_TOOLS_ORGANIZE: ToolDef[] = [
  // —— E-16：文件夹 / 智能夹 / 标注 / 批量归组与导出 ——
  {
    name: 'leaf_list_folders',
    description: '列出素材库文件夹（id、名称、父级、素材数、层级路径），用于归组前选择目标。',
    inputSchema: { type: 'object', properties: {} },
    run: (_args, ctx) => {
      if (!ctx.folders) throw new Error('folders unavailable in this build')
      const folders = ctx.folders.list()
      return {
        total: folders.length,
        items: folders.map((f) => ({
          id: f.id,
          name: f.name,
          parentId: f.parentId,
          photoCount: f.photoCount,
          path: folderPathOf(folders, f.id)
        }))
      }
    }
  },
  {
    name: 'leaf_create_folder',
    write: true,
    description: '创建文件夹（可指定父文件夹）。dryRun=true 只校验名称/父级，不写库。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '文件夹名称，最长 200 字' },
        parentId: { type: 'string', description: '可选父文件夹 id；缺省为根级' },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['name']
    },
    run: (args, ctx) => {
      if (!ctx.folders) throw new Error('folders unavailable in this build')
      const name = String(args.name ?? '')
        .trim()
        .slice(0, 200)
      if (!name) throw new Error('name is required')
      const parentId = args.parentId == null || args.parentId === '' ? null : String(args.parentId)
      if (parentId && !ctx.folders.list().some((f) => f.id === parentId)) {
        throw new Error(`parent folder not found: ${parentId}`)
      }
      if (isDryRun(args)) return { dryRun: true, wouldCreate: { name, parentId } }
      return ctx.folders.create(name, parentId)
    }
  },
  {
    name: 'leaf_move_to_folder',
    write: true,
    description:
      '把一个或多个素材归入文件夹（folderId 传 null/空串 = 移出到未分组）。返回实际变更条数。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: '素材 id 列表' },
        folderId: { type: 'string', description: '目标文件夹 id；null 或空串 = 未分组' },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['ids', 'folderId']
    },
    run: (args, ctx) => {
      if (!ctx.folders) throw new Error('folders unavailable in this build')
      const ids = stringIds(args.ids)
      const folderId = args.folderId == null || args.folderId === '' ? null : String(args.folderId)
      if (folderId && !ctx.folders.list().some((f) => f.id === folderId)) {
        throw new Error(`folder not found: ${folderId}`)
      }
      const photos = ctx.photos.getPhotosByIds(ids)
      const affected = photos.filter((p) => (p.folderId ?? null) !== folderId).length
      if (isDryRun(args)) {
        return { dryRun: true, affected, ids: ids.length, folderId }
      }
      const before = photos.map((p) => ({ id: p.id, from: p.folderId ?? null }))
      const moved = ctx.folders.assignPhotos(
        folderId,
        photos.map((p) => p.id)
      )
      const undoId = ctx.recordUndo?.({
        tool: 'leaf_move_to_folder',
        label: `移动 ${moved} 个素材到文件夹`,
        data: { moves: before }
      })
      return { moved, ids: ids.length, folderId, dryRun: false, undoId: undoId ?? null }
    }
  },
  {
    name: 'leaf_list_smart_albums',
    description: '列出智能收藏夹（id、名称、父级与规则 JSON）。规则可用于检索前了解库内自动分组。',
    inputSchema: { type: 'object', properties: {} },
    run: (_args, ctx) => {
      if (!ctx.smartAlbums) throw new Error('smart albums unavailable in this build')
      const albums = ctx.smartAlbums.list()
      return {
        total: albums.length,
        items: albums.map((a) => ({
          id: a.id,
          name: a.name,
          parentId: a.parentId,
          rules: a.rules
        }))
      }
    }
  },
  {
    name: 'leaf_create_smart_album',
    write: true,
    description:
      '创建智能收藏夹。rules 与桌面端智能夹规则同构（conditions/groups 等）；只保存规则，不复制素材。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '智能夹名称，最长 200 字' },
        rules: { type: 'object', description: '规则对象（与桌面端导出的规则 JSON 同构）' },
        parentId: { type: 'string', description: '父智能夹 id；省略为根级' },
        dryRun: { type: 'boolean', description: '仅校验，不写库' }
      },
      required: ['name', 'rules']
    },
    run: (args, ctx) => {
      if (!ctx.smartAlbums?.create) throw new Error('smart albums unavailable in this build')
      const name = String(args.name ?? '').trim()
      if (!name) throw new Error('name 不能为空')
      const rules = smartAlbumRules(args.rules)
      if (isDryRun(args)) return { dryRun: true, name, rules }
      const album = ctx.smartAlbums.create(
        name,
        rules,
        args.parentId == null ? null : String(args.parentId)
      )
      return { dryRun: false, album }
    }
  },
  {
    name: 'leaf_update_smart_album',
    write: true,
    description: '更新智能收藏夹名称、规则或父级；只传需要变更的字段。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '智能夹 id' },
        name: { type: 'string', description: '新名称' },
        rules: { type: 'object', description: '新规则对象' },
        parentId: { type: ['string', 'null'], description: '新父级；null 移到根级' },
        dryRun: { type: 'boolean', description: '仅校验，不写库' }
      },
      required: ['id']
    },
    run: (args, ctx) => {
      if (!ctx.smartAlbums?.update) throw new Error('smart albums unavailable in this build')
      const id = String(args.id ?? '').trim()
      if (!id) throw new Error('id 不能为空')
      const updates: { name?: string; rules?: SmartAlbumRules; parentId?: string | null } = {}
      if (args.name !== undefined) {
        const name = String(args.name).trim()
        if (!name) throw new Error('name 不能为空')
        updates.name = name
      }
      if (args.rules !== undefined) updates.rules = smartAlbumRules(args.rules)
      if (args.parentId !== undefined)
        updates.parentId = args.parentId === null ? null : String(args.parentId)
      if (isDryRun(args)) return { dryRun: true, id, updates }
      const album = ctx.smartAlbums.update(id, updates)
      if (!album) throw new Error(`not found: ${id}`)
      return { dryRun: false, album }
    }
  },
  {
    name: 'leaf_delete_smart_album',
    write: true,
    destructive: true,
    description: '软删除智能收藏夹（只删规则，不动素材）；dryRun=true 只确认存在。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '智能夹 id' },
        dryRun: { type: 'boolean', description: '仅确认，不写库' }
      },
      required: ['id']
    },
    run: (args, ctx) => {
      if (!ctx.smartAlbums?.remove) throw new Error('smart albums unavailable in this build')
      const id = String(args.id ?? '').trim()
      const exists = ctx.smartAlbums.list().some((a) => a.id === id)
      if (!exists) throw new Error(`not found: ${id}`)
      if (isDryRun(args)) return { dryRun: true, id, wouldDelete: true }
      const ok = ctx.smartAlbums.remove(id)
      if (!ok) throw new Error(`not found: ${id}`)
      return { dryRun: false, id, deleted: true }
    }
  },
  {
    name: 'leaf_create_annotation',
    write: true,
    description: '给素材新增一条标注（正文、可选区域框 x/y/w/h、可选视频时间点 atMs）。',
    inputSchema: {
      type: 'object',
      properties: {
        photoId: { type: 'string', description: '素材 id' },
        body: { type: 'string', description: '标注正文（最长 2000 字）', maxLength: 2000 },
        rect: {
          type: 'object',
          description: '区域框（源图像素坐标，x/y/w/h 必填，最小 10×10，最大 100000）',
          properties: {
            x: { type: 'number', minimum: 0, maximum: 100000 },
            y: { type: 'number', minimum: 0, maximum: 100000 },
            w: { type: 'number', minimum: 10, maximum: 100000 },
            h: { type: 'number', minimum: 10, maximum: 100000 }
          },
          required: ['x', 'y', 'w', 'h']
        },
        atMs: { type: 'number', minimum: 0, description: '视频时间点（毫秒）' },
        dryRun: { type: 'boolean', description: '仅校验，不写库' }
      },
      required: ['photoId', 'body']
    },
    run: (args, ctx) => {
      if (!ctx.annotations?.create) throw new Error('annotations unavailable in this build')
      const photoId = String(args.photoId ?? '').trim()
      if (!ctx.photos.getPhotoById(photoId)) throw new Error(`not found: ${photoId}`)
      const input = { body: args.body, rect: args.rect, atMs: args.atMs }
      if (isDryRun(args)) return { dryRun: true, photoId, input }
      const result = ctx.annotations.create(photoId, input)
      if (!result.ok) throw new Error(result.error ?? '创建标注失败')
      return { dryRun: false, id: result.id, photoId }
    }
  },
  {
    name: 'leaf_delete_annotation',
    write: true,
    destructive: true,
    description: '删除一条标注（按标注 id，不删素材）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '标注 id' },
        dryRun: { type: 'boolean', description: '仅确认，不写库' }
      },
      required: ['id']
    },
    run: (args, ctx) => {
      if (!ctx.annotations?.remove) throw new Error('annotations unavailable in this build')
      const id = String(args.id ?? '').trim()
      if (isDryRun(args)) return { dryRun: true, id, wouldDelete: true }
      const result = ctx.annotations.remove(id)
      if (!result.ok) throw new Error(result.error ?? '删除标注失败')
      return { dryRun: false, id, deleted: true }
    }
  },
  {
    name: 'leaf_list_annotations',
    description: '读取单个素材的全部标注（批注正文、区域框、时间点与时间戳）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: '素材 id' } },
      required: ['id']
    },
    run: (args, ctx) => {
      if (!ctx.annotations) throw new Error('annotations unavailable in this build')
      const id = String(args.id ?? '')
      if (!ctx.photos.getPhotoById(id)) throw new Error(`not found: ${id}`)
      const items = ctx.annotations.listByPhotoId(id)
      return { total: items.length, items }
    }
  },
  {
    name: 'leaf_delete_photos',
    write: true,
    destructive: true,
    description:
      '把一个或多个素材移入回收站（软删除，可恢复；不是永久删除）。dryRun=true 只返回将影响的条数。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: '素材 id 列表' },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['ids']
    },
    run: (args, ctx) => {
      const ids = stringIds(args.ids)
      const existing = ctx.photos.getPhotosByIds(ids)
      if (isDryRun(args)) return { dryRun: true, wouldDelete: existing.length, ids: ids.length }
      const deleted = ctx.photos.deletePhotos(existing.map((p) => p.id))
      const undoId = ctx.recordUndo?.({
        tool: 'leaf_delete_photos',
        label: `移入回收站 ${deleted} 个素材`,
        data: { ids: existing.map((p) => p.id) }
      })
      return { deleted, ids: ids.length, dryRun: false, undoId: undoId ?? null }
    }
  },
  {
    name: 'leaf_undo',
    write: true,
    destructive: true,
    description: '撤销最近一次可撤销的 MCP 写操作（当前覆盖归组与移入回收站）。',
    inputSchema: {
      type: 'object',
      properties: {
        undoId: { type: 'string', description: '可选：指定撤销点 id；缺省撤销最近一次' }
      }
    },
    run: (args, ctx) => {
      const wanted = typeof args.undoId === 'string' ? args.undoId : ''
      const entry = ctx.undoLast?.()
      if (!entry) return { undone: false, reason: 'no undoable operation' }
      if (wanted && wanted !== entry.id) {
        throw new Error(`latest undo id is ${entry.id}; requested ${wanted}`)
      }
      if (entry.tool === 'leaf_move_to_folder') {
        const moves =
          (entry.data as { moves?: Array<{ id: string; from: string | null }> }).moves ?? []
        if (!ctx.folders) throw new Error('folders unavailable in this build')
        let restored = 0
        for (const m of moves) {
          restored += ctx.folders.assignPhotos(m.from, [m.id])
        }
        return { undone: true, tool: entry.tool, restored }
      }
      if (entry.tool === 'leaf_delete_photos') {
        const ids = (entry.data as { ids?: string[] }).ids ?? []
        const restored = ctx.photos.restorePhotos(ids)
        return { undone: true, tool: entry.tool, restored }
      }
      return { undone: false, reason: `unsupported undo tool: ${entry.tool}` }
    }
  },
  {
    name: 'leaf_list_undo',
    description: '列出最近可撤销的 MCP 写操作（最多 20 条，需在应用重启前使用）。',
    inputSchema: { type: 'object', properties: {} },
    run: (_args, ctx) => ({ items: ctx.listUndo?.() ?? [] })
  },
  {
    name: 'leaf_export_manifest',
    description:
      '导出选中素材（缺省为库内前 N 条）的 CSV 清单（文件名/文件夹/标签/评分/描述/来源），便于交付或外部处理。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: '可选素材 id 列表' },
        limit: { type: 'number', description: '未传 ids 时的条数上限，默认 200，最大 1000' }
      }
    },
    run: (args, ctx) => {
      const ids = stringIds(args.ids, 1000)
      const limit = Math.min(Math.max(Number(args.limit) || 200, 1), 1000)
      const photos =
        ids.length > 0 ? ctx.photos.getPhotosByIds(ids) : ctx.photos.getPhotos().slice(0, limit)
      const folders = ctx.folders?.list() ?? []
      const header = [
        'id',
        'fileName',
        'kind',
        'folder',
        'tags',
        'rating',
        'description',
        'sourceUrl'
      ]
      const rows = photos.map((p) => [
        p.id,
        p.fileName,
        p.kind,
        p.folderId ? folderPathOf(folders, p.folderId) : '',
        p.tags.join(';'),
        p.rating,
        p.description ?? '',
        p.sourceUrl ?? ''
      ])
      const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')
      return { count: photos.length, format: 'csv', csv, items: rows.length }
    }
  }
]
