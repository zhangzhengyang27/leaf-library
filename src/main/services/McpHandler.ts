import { existsSync, statSync, promises as fsp } from 'fs'
import { isAbsolute } from 'path'
import { isAnnotationIdLike } from '@shared/annotations'
import type { SmartAlbumRules } from '../db/smartAlbumRules'
import { extensionOf, IMAGE_EXTENSIONS, RASTER_EXTENSIONS } from '@shared/assetTypes'
import type { PhotoRepository, Photo } from '../db/repos/PhotoRepository'

/** 代码审查 P1：单次 MCP 导入上限（防 token 泄漏后被拿去批量灌库） */
const MAX_IMPORT_PATHS = 200

/**
 * leaf_get_image 的原图字节上限（D-023 安全边界的一部分）：base64 后体积 ×4/3，
 * 再大就会撑爆 MCP 消息与 Agent 上下文；超限返回明确错误提示改用 thumb。
 * 缩略图是 256px 的 JPEG（几十 KB 量级），不设限。
 */
const MAX_ORIGINAL_BYTES = 8 * 1024 * 1024

/**
 * original 的扩展名 → MIME。缩略图永远是 ThumbnailService 落盘的 .jpg，
 * 不走这张表；映射不到的位图扩展（heic/tiff 等）按 image/png 兜底——
 * 客户端渲染不了时会自己报错，而 thumb 档永远可看。
 */
const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff'
}

function hasScope(principal: McpPrincipal | undefined, scope: McpScope): boolean {
  // 未注入 principal = 旧调用方（单测/本地进程内调用），按主 token 全权处理
  if (!principal) return true
  return principal.scopes.includes('admin') || principal.scopes.includes(scope)
}

/** I-10：工具 → 最小 scope。写标签/评分/描述/书签属于 write，导入与归组单列。 */
const WRITE_TOOL_NAMES = new Set([
  'leaf_add_tags',
  'leaf_remove_tags',
  'leaf_set_rating',
  'leaf_update_description',
  'leaf_add_bookmark'
])
const ORGANIZE_TOOL_NAMES = new Set([
  'leaf_create_folder',
  'leaf_move_to_folder',
  'leaf_delete_photos',
  'leaf_undo'
])

function requiredScopeFor(toolName: string): McpScope {
  if (toolName === 'leaf_import_paths') return 'import'
  if (ORGANIZE_TOOL_NAMES.has(toolName)) return 'organize'
  if (WRITE_TOOL_NAMES.has(toolName)) return 'write'
  return 'read'
}

/**
 * McpHandler — Model Context Protocol 接入点（六期基建 + 阶段 5.2 可写扩展）。
 *
 * 让 Claude 等 Agent 通过 MCP 检索/写入素材库。传输为 Streamable HTTP 的
 * 「POST + JSON 单响应」模式（无 SSE 流），挂在 ClipServer 的 /mcp 路由上，
 * 复用其 x-leaf-token 鉴权（Agent 配置方式与浏览器插件一致）。
 *
 * 实现为纯 JSON-RPC 分发函数（不碰 http 对象），可脱离 Electron 单测。
 * 协议版本 2025-06-18；未支持的方法按规范回 -32601。
 * 可写能力（D-014 阶段 5.2）：add_tags / import_paths / add_bookmark，
 * 均通过注入的 McpContext 访问仓储与服务（与 AI 能力解耦，不依赖本地模型）。
 * 图片内容暴露（AI 看图工作流 M1）：get_image 返回 MCP image content，
 * 缩略图/原图的磁盘解析经 McpContext.resolveImage 注入（实现挂 ClipServer，
 * 照 thumb:// 协议同语义），本文件保持不依赖 Electron。
 */

export interface McpRpcResult {
  status: number
  /** null = 通知（不回包，HTTP 层回 202） */
  body: Record<string, unknown> | null
}

/** I-10：MCP 最小权限范围；admin 为主 token 保留（全部权限） */
export type McpScope = 'read' | 'write' | 'import' | 'organize' | 'admin'

export interface McpPrincipal {
  tokenId: string
  name: string
  scopes: McpScope[]
}

/** E-17：一次工具调用的审计事件（只记摘要，不落描述/路径正文） */
export interface McpAuditEvent {
  at: number
  tool: string
  ok: boolean
  dryRun: boolean
  durationMs: number
  argsSummary: Record<string, unknown>
  resultSummary?: string
  /** I-10：调用方 token（主 token 记为 master） */
  tokenId?: string
  tokenName?: string
}

/** E-16：MCP 只依赖仓储的窄接口，便于脱离 Electron 单测 */
interface McpFolder {
  id: string
  name: string
  parentId: string | null
  photoCount: number
}

interface McpSmartAlbum {
  id: string
  name: string
  parentId: string | null
  rules: unknown
}

interface McpAnnotation {
  id: string
  body: string
  rect?: unknown
  atMs?: number
  createdAt: number
  updatedAt: number
}

/** E-17：可撤销操作（当前覆盖归组与移入回收站） */
export interface McpUndoEntry {
  id: string
  at: number
  tool: string
  label: string
  data: unknown
}

/** 可写工具依赖注入（ClipServer 组装；测试可注入 mock） */
export interface McpContext {
  photos: PhotoRepository
  addBookmark: (url: string, title?: string) => Promise<Photo>
  enqueue: (photoId: string) => void
  /** E-16：文件夹/智能夹/标注只读与归组能力（缺省时对应工具返回明确不可用） */
  folders?: {
    list: () => McpFolder[]
    create: (name: string, parentId?: string | null) => McpFolder
    assignPhotos: (folderId: string | null, photoIds: string[]) => number
  }
  smartAlbums?: {
    list: () => McpSmartAlbum[]
    create?: (name: string, rules: SmartAlbumRules, parentId?: string | null) => McpSmartAlbum
    update?: (
      id: string,
      updates: { name?: string; rules?: SmartAlbumRules; parentId?: string | null }
    ) => McpSmartAlbum | undefined
    remove?: (id: string) => boolean
  }
  annotations?: {
    listByPhotoId: (photoId: string) => McpAnnotation[]
    create?: (photoId: string, input: unknown) => { ok: boolean; id?: string; error?: string }
    remove?: (id: string) => { ok: boolean; error?: string }
  }
  /** E-17：工具调用审计（ClipServer 落 JSONL；失败不影响调用） */
  audit?: (event: McpAuditEvent) => void
  /** E-17：写操作前登记撤销点；返回可展示的 undoId */
  recordUndo?: (entry: Omit<McpUndoEntry, 'id' | 'at'>) => string
  undoLast?: () => McpUndoEntry | undefined
  listUndo?: () => McpUndoEntry[]
  /**
   * 按 id 解析图片文件的磁盘路径（get_image 专用；ClipServer 注入真实实现）。
   * - 'thumb'：缩略图缓存（未命中现场生成，照 thumb:// 协议「按需生成保证永不缺图」语义）
   * - 'original'：库里登记的原文件路径——客户端只传 id，绝不接受外部传来的任意路径
   * 素材不存在 / 文件已丢失时回 null，由工具侧转成 isError。
   */
  resolveImage: (photoId: string, size: 'thumb' | 'original') => Promise<string | null>
  /**
   * I-01：库锁启用且未解锁时返回 true。tools/call 在进入工具前统一拒绝，
   * 避免 MCP 绕过 UI 锁读取素材；initialize/ping/tools/list 仍可用。
   */
  isLocked?: () => boolean
  /**
   * I-10：本次请求的 token 身份与 scope。缺省视为主 token（兼容旧测试/旧插件），
   * 但真实 HTTP 入口始终由 ClipServer 注入。
   */
  principal?: McpPrincipal
}

interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  /** E-17：写工具在 tools/list 带 readOnlyHint=false，并约定支持 dryRun */
  write?: boolean
  destructive?: boolean
  /** I-10：调用该工具至少需要的 scope（缺省 read） */
  scope?: McpScope
  run: (args: Record<string, unknown>, ctx: McpContext) => unknown | Promise<unknown>
  /**
   * true = run 的返回值本身就是 MCP content 数组（get_image 的 image content
   * 不能被 JSON.stringify 包成 text）；缺省按既有工具包成 [{ type:'text', ... }]。
   */
  returnsContent?: boolean
}

function photoSummary(p: Photo): Record<string, unknown> {
  return {
    id: p.id,
    fileName: p.fileName,
    kind: p.kind,
    fileSize: p.fileSize,
    width: p.width ?? null,
    height: p.height ?? null,
    durationMs: p.durationMs ?? null,
    rating: p.rating,
    isFavorite: p.isFavorite,
    folderId: p.folderId ?? null,
    tags: p.tags,
    description: p.description ?? null,
    sourceUrl: p.sourceUrl ?? null,
    takenAt: p.takenAt ?? null,
    importedAt: p.importedAt
  }
}

function stringIds(value: unknown, max = 500): string[] {
  const list = Array.isArray(value)
    ? value
        .map(String)
        .map((id) => id.trim())
        .filter(Boolean)
    : []
  return list.slice(0, max)
}

function isDryRun(args: Record<string, unknown>): boolean {
  return args.dryRun === true
}

/** 智能夹规则只接受对象或 JSON 字符串；数组/标量直接拒绝，避免把坏规则写库 */
function smartAlbumRules(value: unknown): SmartAlbumRules {
  if (typeof value === 'string') {
    const parsed = JSON.parse(value) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('rules 必须是对象')
    return parsed as SmartAlbumRules
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('rules 必须是对象')
  return value as SmartAlbumRules
}

/** E-17：审计只记形状与数量，描述/路径/标签正文不进日志 */
function summarizeToolArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(args)) {
    if (Array.isArray(value)) {
      out[key] = {
        count: value.length,
        sample: value.slice(0, 10).map((v) => String(v).slice(0, 80))
      }
    } else if (typeof value === 'string') {
      out[key] = value.length > 120 ? `${value.slice(0, 120)}…(${value.length} chars)` : value
    } else if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value
    } else {
      out[key] = typeof value
    }
  }
  return out
}

function folderPathOf(folders: McpFolder[], id: string | null): string {
  if (!id) return ''
  const byId = new Map(folders.map((f) => [f.id, f]))
  const names: string[] = []
  const seen = new Set<string>()
  let cur = id
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const f = byId.get(cur)
    if (!f) break
    names.unshift(f.name)
    cur = f.parentId ?? ''
  }
  return names.join('/')
}

function csvCell(value: unknown): string {
  const s = value == null ? '' : String(value)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function auditResultSummary(value: unknown): string {
  try {
    if (Array.isArray(value)) return `[${value.length} items]`
    if (value && typeof value === 'object') {
      // 只留计数/状态类字段，避免把文件名、标签、描述或 CSV 正文写进审计
      const allowed = [
        'count',
        'total',
        'added',
        'removed',
        'applied',
        'moved',
        'deleted',
        'affected',
        'wouldImport',
        'wouldDelete',
        'dryRun',
        'error'
      ]
      const picked: Record<string, unknown> = {}
      for (const key of allowed) {
        const v = (value as Record<string, unknown>)[key]
        if (v !== undefined) picked[key] = v
      }
      return JSON.stringify(picked)
    }
    return String(value).slice(0, 120)
  } catch {
    return '[unserializable]'
  }
}

const TOOLS: ToolDef[] = [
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

const SERVER_INFO = { name: 'leaf-photos-mcp', version: '1.1.0' }

const RESOURCES = [
  {
    uri: 'leaf://library/stats',
    name: '素材库统计',
    description: '各类型数量、收藏数、最早/最晚导入时间（JSON）',
    mimeType: 'application/json'
  },
  {
    uri: 'leaf://library/tags',
    name: '标签列表',
    description: '库内正在使用的标签名（JSON 数组，最多 1000 个）',
    mimeType: 'application/json'
  }
]

const PROMPTS = [
  {
    name: 'library_overview',
    description: '让 Agent 先读库统计与标签，再给出素材库整理建议',
    arguments: []
  },
  {
    name: 'find_and_tag',
    description: '按关键词检索、看图后给素材补标签与描述',
    arguments: [
      { name: 'keyword', description: '检索关键词（文件名/描述）', required: true },
      { name: 'tag', description: '希望补充的标签名', required: false }
    ]
  }
]

/** 处理一条 JSON-RPC 请求；body 解析失败由 HTTP 层兜底 */
export async function handleMcpJsonRpc(
  body: Record<string, unknown>,
  ctx: McpContext
): Promise<McpRpcResult> {
  const method = String(body.method ?? '')
  const id = body.id as string | number | null | undefined

  // 通知（无 id）：不回包
  if (id === undefined || id === null) {
    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return { status: 202, body: null }
    }
    return {
      status: 200,
      body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
    }
  }

  const ok = (result: Record<string, unknown>): McpRpcResult => ({
    status: 200,
    body: { jsonrpc: '2.0', id, result }
  })
  const err = (code: number, message: string): McpRpcResult => ({
    status: 200,
    body: { jsonrpc: '2.0', id, error: { code, message } }
  })

  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: '2025-06-18',
        capabilities: {
          tools: {},
          resources: {},
          prompts: {}
        },
        serverInfo: SERVER_INFO
      })
    case 'ping':
      return ok({})
    case 'resources/list':
      return ok({ resources: RESOURCES })
    case 'resources/templates/list':
      return ok({
        resourceTemplates: [
          {
            uriTemplate: 'leaf://photo/{id}',
            name: '单个素材元数据',
            description: '按素材 id 读取完整元数据（JSON）；id 从 leaf_photos_search 获取',
            mimeType: 'application/json'
          }
        ]
      })
    case 'resources/read': {
      const uri = String((body.params as { uri?: unknown } | undefined)?.uri ?? '')
      if (uri === 'leaf://library/stats') {
        return ok({
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(ctx.photos.getLibraryStats(), null, 2)
            }
          ]
        })
      }
      if (uri === 'leaf://library/tags') {
        return ok({
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(ctx.photos.getAllTags().slice(0, 1000), null, 2)
            }
          ]
        })
      }
      const match = /^leaf:\/\/photo\/([0-9a-fA-F-]{36})$/.exec(uri)
      if (match) {
        const p = ctx.photos.getPhotoById(match[1])
        if (!p) return err(-32004, `Resource not found: ${uri}`)
        return ok({
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify({ ...photoSummary(p), filePath: p.filePath }, null, 2)
            }
          ]
        })
      }
      return err(-32004, `Resource not found: ${uri.slice(0, 200)}`)
    }
    case 'prompts/list':
      return ok({ prompts: PROMPTS })
    case 'prompts/get': {
      const params = (body.params ?? {}) as Record<string, unknown>
      const name = String(params.name ?? '')
      const args = (params.arguments ?? {}) as Record<string, unknown>
      if (name === 'library_overview') {
        const stats = ctx.photos.getLibraryStats()
        const tags = ctx.photos.getAllTags().slice(0, 50)
        return ok({
          description: '素材库总览',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text:
                  `这是 Leaf 素材库的统计：${JSON.stringify(stats)}\n` +
                  `常用标签（前 50）：${tags.join('、') || '（无）'}\n\n` +
                  `请先总结库里有什么，再给出 3 条可执行的整理建议（标签合并/命名/待补元数据）。`
              }
            }
          ]
        })
      }
      if (name === 'find_and_tag') {
        const keyword = String(args.keyword ?? '').trim()
        if (!keyword) return err(-32602, 'keyword is required')
        const tag = String(args.tag ?? '').trim()
        return ok({
          description: '检索并补标签',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text:
                  `请用 leaf_photos_search 检索「${keyword}」，对候选逐张用 leaf_get_image(size=thumb) 看图；` +
                  `只给确实匹配的素材写标签${tag ? `「${tag}」` : ''}，必要时用 leaf_update_description 补一句客观描述。` +
                  `写回前先告诉我你准备改哪些 id、依据是什么。`
              }
            }
          ]
        })
      }
      return err(-32602, `Unknown prompt: ${name}`)
    }
    case 'tools/list':
      return ok({
        // I-10：按 token scope 隐藏无权工具，客户端不会“看得见调不动”
        tools: TOOLS.filter((t) => hasScope(ctx.principal, requiredScopeFor(t.name))).map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          // E-17：客户端可据此在调用前提示写/破坏性操作
          annotations: {
            readOnlyHint: !t.write,
            destructiveHint: t.destructive === true,
            idempotentHint: !t.destructive
          }
        }))
      })
    case 'tools/call': {
      const params = (body.params ?? {}) as Record<string, unknown>
      const name = String(params.name ?? '')
      const tool = TOOLS.find((t) => t.name === name)
      if (!tool) return err(-32602, `Unknown tool: ${name}`)
      const requiredScope = requiredScopeFor(name)
      if (!hasScope(ctx.principal, requiredScope)) {
        ctx.audit?.({
          at: Date.now(),
          tool: name,
          ok: false,
          dryRun: isDryRun((params.arguments ?? {}) as Record<string, unknown>),
          durationMs: 0,
          argsSummary: summarizeToolArgs((params.arguments ?? {}) as Record<string, unknown>),
          resultSummary: `PERMISSION_DENIED: requires ${requiredScope}`,
          tokenId: ctx.principal?.tokenId,
          tokenName: ctx.principal?.name
        })
        return ok({
          isError: true,
          content: [
            {
              type: 'text',
              text: `PERMISSION_DENIED: 当前 Token 缺少 ${requiredScope} 权限，无法调用 ${name}`
            }
          ]
        })
      }
      if (ctx.isLocked?.()) {
        return {
          status: 403,
          body: {
            jsonrpc: '2.0',
            id,
            error: { code: -32001, message: 'Library is locked' }
          }
        }
      }
      try {
        const args = (params.arguments ?? {}) as Record<string, unknown>
        const startedAt = Date.now()
        const dryRun = isDryRun(args)
        const result = await tool.run(args, ctx)
        // get_image 等工具的返回值已是 MCP content 数组（image content 不能包成 text）
        const content = tool.returnsContent
          ? (result as unknown[])
          : [{ type: 'text', text: JSON.stringify(result, null, 2) }]
        ctx.audit?.({
          at: startedAt,
          tool: name,
          ok: true,
          dryRun,
          durationMs: Date.now() - startedAt,
          argsSummary: summarizeToolArgs(args),
          resultSummary: tool.returnsContent ? '[image content]' : auditResultSummary(result),
          tokenId: ctx.principal?.tokenId,
          tokenName: ctx.principal?.name
        })
        return ok({ content })
      } catch (e) {
        ctx.audit?.({
          at: Date.now(),
          tool: name,
          ok: false,
          dryRun: isDryRun((params.arguments ?? {}) as Record<string, unknown>),
          durationMs: 0,
          argsSummary: summarizeToolArgs((params.arguments ?? {}) as Record<string, unknown>),
          resultSummary: (e as Error).message.slice(0, 300),
          tokenId: ctx.principal?.tokenId,
          tokenName: ctx.principal?.name
        })
        return ok({
          isError: true,
          content: [{ type: 'text', text: (e as Error).message }]
        })
      }
    }
    default:
      return err(-32601, `Method not found: ${method}`)
  }
}
