import { existsSync, statSync, promises as fsp } from 'fs'
import { isAbsolute } from 'path'
import { isAnnotationIdLike } from '@shared/annotations'
import { extensionOf, IMAGE_EXTENSIONS, RASTER_EXTENSIONS } from '@shared/assetTypes'
import type { Photo } from '../db/repos/PhotoRepository'
import {
  IMAGE_MIME_BY_EXT,
  MAX_IMPORT_PATHS,
  MAX_ORIGINAL_BYTES,
  isDryRun,
  photoSummary,
  stringIds,
  type ToolDef
} from './mcpTypes'

/** 核心读写工具：检索、详情、统计、看图、标签/评分/描述、导入、书签 */
export const MCP_TOOLS_CORE: ToolDef[] = [
  {
    name: 'leaf_photos_search',
    description: '检索 Leaf 素材库（文件名/描述关键词 + 素材类型过滤）。返回摘要列表。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '文件名/描述关键词，可空' },
        kind: {
          type: 'string',
          enum: ['image', 'video', 'audio', 'font', 'file', 'bookmark'],
          description: '按素材类型过滤，可空'
        },
        limit: { type: 'number', description: '返回条数上限，默认 20，最大 100' }
      }
    },
    run: (args, ctx) => {
      const keyword = typeof args.keyword === 'string' ? args.keyword : ''
      const kind = typeof args.kind === 'string' ? args.kind : ''
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
      let list: Photo[] = keyword ? ctx.photos.searchPhotos(keyword) : ctx.photos.getPhotos()
      if (kind) list = list.filter((p) => p.kind === kind)
      return {
        total: list.length,
        items: list.slice(0, limit).map(photoSummary)
      }
    }
  },
  {
    name: 'leaf_photo_detail',
    description: '按 id 取单个素材的完整元数据（含 EXIF/GPS/来源 URL）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: '素材 id' } },
      required: ['id']
    },
    run: (args, ctx) => {
      const p = ctx.photos.getPhotoById(String(args.id ?? ''))
      if (!p) return { error: 'not found' }
      return {
        ...photoSummary(p),
        filePath: p.filePath,
        cameraModel: p.cameraModel ?? null,
        lensModel: p.lensModel ?? null,
        iso: p.iso ?? null,
        aperture: p.aperture ?? null,
        shutter: p.shutter ?? null,
        focalLength: p.focalLength ?? null,
        latitude: p.latitude ?? null,
        longitude: p.longitude ?? null,
        phash: p.phash ?? null,
        colorDominant: p.colorDominant ?? null
      }
    }
  },
  {
    name: 'leaf_library_stats',
    description: '素材库统计：各类型数量、收藏数、库内最早/最晚导入时间。',
    inputSchema: { type: 'object', properties: {} },
    // 审查改 SQL 聚合：全量 getPhotos 在大库只为计数太重
    run: (_args, ctx) => ctx.photos.getLibraryStats()
  },
  {
    name: 'leaf_get_image',
    // AI 看图工作流 M1：把图片内容真正暴露给 MCP 客户端——没有这一步，
    // 无文字信号的图片对 Agent 就是黑盒，打标只能瞎猜（同 D-017 的理由）。
    returnsContent: true,
    description:
      '按 id 返回素材图片内容（MCP image content，base64）。看图打标工作流：' +
      '先 leaf_photos_search 检索 → 用本工具看图 → leaf_add_tags 写回标签。' +
      'size=thumb 返回缩略图（默认，快且小）；size=original 返回库内原文件（仅位图，≤8MB，超限请用 thumb）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '素材 id' },
        size: {
          type: 'string',
          enum: ['thumb', 'original'],
          description: 'thumb=缩略图（默认）；original=原文件'
        }
      },
      required: ['id']
    },
    run: async (args, ctx) => {
      // id 先过 uuid 形状校验（与标注链 isAnnotationIdLike 同款守卫）：
      // 库里都是 uuid，形状不对的东西没有别的含义，也不必落一次 SQL
      const rawId: unknown = args.id
      if (!isAnnotationIdLike(rawId)) throw new Error(`invalid id: ${String(rawId).slice(0, 64)}`)
      const id: string = rawId
      const size = args.size == null ? 'thumb' : String(args.size)
      if (size !== 'thumb' && size !== 'original') {
        throw new Error(`invalid size: ${size.slice(0, 32)} (expected 'thumb' | 'original')`)
      }
      const photo = ctx.photos.getPhotoById(id)
      if (!photo) throw new Error(`not found: ${id}`)
      // original 只给位图（kindOfExt 判 image 的那两组扩展名）：把 mp3/ttf 的字节
      // 当图片回给 Agent 没有意义。thumb 不设这道门——视频封面/PDF 首页的缩略图同样可看。
      const ext = extensionOf(photo.fileName)
      if (
        size === 'original' &&
        !IMAGE_EXTENSIONS.includes(ext) &&
        !RASTER_EXTENSIONS.includes(ext)
      ) {
        throw new Error(
          `not an image asset: ${photo.fileName} (original serves bitmaps only; use size=thumb for the cover)`
        )
      }
      const path = await ctx.resolveImage(id, size)
      if (!path) throw new Error(`file missing or unreadable: ${photo.filePath}`)
      if (size === 'original') {
        // 读前 stat 卡字节上限（超限回明确错误而不是把消息撑爆）
        const bytes = statSync(path).size
        if (bytes > MAX_ORIGINAL_BYTES) {
          throw new Error(
            `original too large: ${bytes} bytes (limit ${MAX_ORIGINAL_BYTES}); use size=thumb`
          )
        }
      }
      const buf = await fsp.readFile(path)
      // thumb 是 ThumbnailService 落盘的 .jpg；original 按扩展名映射，兜底 image/png
      const mimeType = size === 'thumb' ? 'image/jpeg' : (IMAGE_MIME_BY_EXT[ext] ?? 'image/png')
      return [{ type: 'image', data: buf.toString('base64'), mimeType }]
    }
  },
  {
    name: 'leaf_list_tags',
    description:
      '列出库内正在使用的标签名（去重排序）。可按 prefix 过滤前 N 个，便于选择后再写回。',
    inputSchema: {
      type: 'object',
      properties: {
        prefix: { type: 'string', description: '可选前缀（不区分大小写）' },
        limit: { type: 'number', description: '返回条数上限，默认 200，最大 1000' }
      }
    },
    run: (args, ctx) => {
      const prefix = typeof args.prefix === 'string' ? args.prefix.trim().toLowerCase() : ''
      const limit = Math.min(Math.max(Number(args.limit) || 200, 1), 1000)
      const all = ctx.photos.getAllTags()
      const list = prefix ? all.filter((t) => t.toLowerCase().startsWith(prefix)) : all
      return { total: list.length, items: list.slice(0, limit) }
    }
  },
  {
    name: 'leaf_remove_tags',
    write: true,
    destructive: true,
    description: '从一个或多个素材移除标签（标签名不区分大小写）。返回实际移除的条目数。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: '素材 id 列表' },
        tags: { type: 'array', items: { type: 'string' }, description: '要移除的标签名列表' },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['ids', 'tags']
    },
    run: (args, ctx) => {
      const ids = stringIds(args.ids)
      const tags = Array.isArray(args.tags)
        ? args.tags
            .map(String)
            .map((t) => t.trim())
            .filter(Boolean)
        : []
      const dryRun = isDryRun(args)
      let removed = 0
      for (const id of ids) {
        const before = ctx.photos.getPhotoById(id)
        if (!before) continue
        const beforeCount = before.tags.length
        if (dryRun) {
          removed += before.tags.filter((t) =>
            tags.some((x) => x.toLowerCase() === t.toLowerCase())
          ).length
          continue
        }
        let current = before
        for (const tag of tags) current = ctx.photos.removeTag(id, tag) ?? current
        removed += Math.max(0, beforeCount - current.tags.length)
      }
      return { removed, ids: ids.length, tags: tags.length, dryRun }
    }
  },
  {
    name: 'leaf_set_rating',
    write: true,
    description: '设置一个或多个素材的评分（0-5，0 为清除评分）。返回命中素材数。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: '素材 id 列表' },
        rating: { type: 'number', description: '0-5 的整数' },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['ids', 'rating']
    },
    run: (args, ctx) => {
      const ids = stringIds(args.ids)
      const raw = Number(args.rating)
      if (!Number.isFinite(raw)) throw new Error('rating must be a number 0-5')
      const rating = Math.max(0, Math.min(5, Math.round(raw)))
      const dryRun = isDryRun(args)
      let applied = 0
      for (const id of ids) {
        const before = ctx.photos.getPhotoById(id)
        if (!before) continue
        if (before.rating !== rating) applied += 1
        if (!dryRun) ctx.photos.setRating(id, rating)
      }
      return { applied, rating, dryRun }
    }
  },
  {
    name: 'leaf_update_description',
    write: true,
    description: '更新单个素材的描述（纯文本；传空串清除）。返回更新后的摘要。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '素材 id' },
        description: { type: 'string', description: '新描述，最长 5000 字' },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['id', 'description']
    },
    run: (args, ctx) => {
      const id = String(args.id ?? '')
      const description = String(args.description ?? '').slice(0, 5000)
      const before = ctx.photos.getPhotoById(id)
      if (!before) throw new Error(`not found: ${id}`)
      if (isDryRun(args)) {
        return { dryRun: true, id, changed: before.description !== description }
      }
      const updated = ctx.photos.setDescription(id, description)
      if (!updated) throw new Error(`not found: ${id}`)
      return photoSummary(updated)
    }
  },
  // —— 阶段 5.2 可写工具 ——
  {
    name: 'leaf_add_tags',
    write: true,
    description: '给一个或多个素材添加标签（同名标签自动复用）。返回实际添加的条目数。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: '素材 id 列表'
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: '要添加的标签名列表'
        },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['ids', 'tags']
    },
    run: (args, ctx) => {
      const ids = stringIds(args.ids)
      const tags = Array.isArray(args.tags)
        ? args.tags
            .map(String)
            .map((t) => t.trim())
            .filter(Boolean)
        : []
      const dryRun = isDryRun(args)
      let applied = 0
      for (const id of ids) {
        const before = ctx.photos.getPhotoById(id)
        if (!before) continue
        for (const tag of tags) {
          if (before.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) continue
          applied += 1
          if (!dryRun) ctx.photos.addTag(id, tag)
        }
      }
      return { applied, ids: ids.length, tags: tags.length, dryRun }
    }
  },
  {
    name: 'leaf_import_paths',
    write: true,
    description: '导入本地文件路径到素材库（按路径去重，缩略图/EXIF 后台处理）。返回新入库素材。',
    inputSchema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: '要导入的本地文件绝对路径列表'
        },
        dryRun: { type: 'boolean', description: '仅预演，不写库' }
      },
      required: ['paths']
    },
    run: (args, ctx) => {
      const raw = Array.isArray(args.paths)
        ? args.paths
            .map(String)
            .map((p) => p.trim())
            .filter(Boolean)
            .slice(0, MAX_IMPORT_PATHS)
        : []
      // 代码审查 P1：仅接受「绝对路径 + 存在」的路径，拒绝相对路径/不存在项
      const paths = raw.filter((p) => isAbsolute(p) && existsSync(p) && statSync(p).isFile())
      if (isDryRun(args)) {
        return {
          added: 0,
          wouldImport: paths.length,
          skipped: raw.length - paths.length,
          dryRun: true,
          items: []
        }
      }
      const added = ctx.photos.addPhotos(paths)
      for (const p of added) ctx.enqueue(p.id)
      return {
        added: added.length,
        skipped: raw.length - paths.length,
        items: added.map(photoSummary)
      }
    }
  },
  {
    name: 'leaf_add_bookmark',
    write: true,
    description: '添加书签素材（抓取页面标题 + 截图存档，异步生成缩略图）。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '书签 URL（http/https）' },
        title: { type: 'string', description: '可选标题，缺省抓取页面 og:title' },
        dryRun: { type: 'boolean', description: '仅预演，不抓取不入库' }
      },
      required: ['url']
    },
    run: async (args, ctx) => {
      const url = String(args.url ?? '')
      const title = typeof args.title === 'string' ? args.title : undefined
      if (isDryRun(args)) return { dryRun: true, wouldAdd: { url, title: title ?? null } }
      const p = await ctx.addBookmark(url, title)
      return { id: p.id, fileName: p.fileName, sourceUrl: p.sourceUrl ?? null }
    }
  },
]
