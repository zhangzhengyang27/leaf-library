/**
 * MCP 接入点的共享类型、权限范围与审计/摘要辅助函数。
 * 工具定义按「核心读写」与「归组/标注/撤销/导出」拆在同目录 mcpTools*.ts。
 */
import type { SmartAlbumRules } from '../db/smartAlbumRules'
import type { Photo, PhotoRepository } from '../db/repos/PhotoRepository'

/** 代码审查 P1：单次 MCP 导入上限（防 token 泄漏后被拿去批量灌库） */
export const MAX_IMPORT_PATHS = 200

/**
 * leaf_get_image 的原图字节上限（D-023 安全边界的一部分）：base64 后体积 ×4/3，
 * 再大就会撑爆 MCP 消息与 Agent 上下文；超限返回明确错误提示改用 thumb。
 * 缩略图是 256px 的 JPEG（几十 KB 量级），不设限。
 */
export const MAX_ORIGINAL_BYTES = 8 * 1024 * 1024

/**
 * original 的扩展名 → MIME。缩略图永远是 ThumbnailService 落盘的 .jpg，
 * 不走这张表；映射不到的位图扩展（heic/tiff 等）按 image/png 兜底——
 * 客户端渲染不了时会自己报错，而 thumb 档永远可看。
 */
export const IMAGE_MIME_BY_EXT: Record<string, string> = {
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

export function hasScope(principal: McpPrincipal | undefined, scope: McpScope): boolean {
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

export function requiredScopeFor(toolName: string): McpScope {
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
export interface McpFolder {
  id: string
  name: string
  parentId: string | null
  photoCount: number
}

export interface McpSmartAlbum {
  id: string
  name: string
  parentId: string | null
  rules: unknown
}

export interface McpAnnotation {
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

export interface ToolDef {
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

export function photoSummary(p: Photo): Record<string, unknown> {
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

export function stringIds(value: unknown, max = 500): string[] {
  const list = Array.isArray(value)
    ? value
        .map(String)
        .map((id) => id.trim())
        .filter(Boolean)
    : []
  return list.slice(0, max)
}

export function isDryRun(args: Record<string, unknown>): boolean {
  return args.dryRun === true
}

/** 智能夹规则只接受对象或 JSON 字符串；数组/标量直接拒绝，避免把坏规则写库 */
export function smartAlbumRules(value: unknown): SmartAlbumRules {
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
export function summarizeToolArgs(args: Record<string, unknown>): Record<string, unknown> {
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

export function folderPathOf(folders: McpFolder[], id: string | null): string {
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

export function auditResultSummary(value: unknown): string {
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

