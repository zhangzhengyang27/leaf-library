import { z } from 'zod'
import type { IpcArgsSchema } from './validation'

/**
 * I-07：先覆盖高危写/删/导入/锁通道（Wave 0 口径：10 个起）。
 *
 * 这里只校验形状与范围，不替代业务校验：
 * - 路径仍由 pathPolicy / 已入库素材白名单判定；
 * - id 存在性、环路、密码正确性仍由 repo/service 判定；
 * - 数量上限按 UI 单次批量上限放宽，超限直接拒绝而不是静默截断。
 */
const id = z.uuid()
const ids = z.array(id).max(5000)
const path = z.string().min(1).max(4096)

/**
 * H-02：分页请求也是「语义参数进、SQL 不出」的边界。
 * 这里只校验枚举/范围/长度；filters 的语义由 buildSmartAlbumWhere 继续校验。
 */
const pageView = z.enum(['all', 'trash', 'favorites', 'folder', 'search'])
const pageFilters = z.record(z.string(), z.unknown())

// 媒体工具箱：每条任务只接收库内素材 UUID（至少 1 项）+ 严格结构化参数
const mediaJobIds = z.array(id).min(1).max(5000)
const mediaImageCompressOptions = z
  .object({
    format: z.enum(['keep', 'webp', 'avif', 'jpg']),
    quality: z.number().int().min(1).max(100),
    maxEdge: z.number().int().min(16).max(20000).optional()
  })
  .strict()
const mediaImageResizeOptions = z
  .object({
    mode: z.enum(['max-edge', 'percent']),
    value: z.number().finite().min(1).max(20000),
    allowUpscale: z.boolean().optional()
  })
  .strict()
const mediaVideoCompressOptions = z
  .object({
    codec: z.enum(['h264', 'hevc', 'vp9']),
    crf: z.number().int().min(12).max(40),
    maxHeight: z.number().int().min(120).max(4320).nullable().optional()
  })
  .strict()
const mediaAudioTranscodeOptions = z
  .object({
    format: z.enum(['mp3', 'm4a', 'flac', 'wav', 'ogg']),
    bitrateKbps: z.number().int().min(32).max(512).optional()
  })
  .strict()
const mediaExtractAudioOptions = z
  .object({
    format: z.enum(['mp3', 'm4a', 'wav']),
    bitrateKbps: z.number().int().min(32).max(512).optional()
  })
  .strict()
const mediaFrameExtractOptions = z
  .object({
    timeSeconds: z.number().finite().min(0).max(86400),
    format: z.enum(['png', 'jpg'])
  })
  .strict()
const mediaVideoGifOptions = z
  .object({
    fps: z.number().int().min(1).max(30),
    width: z.number().int().min(120).max(1280),
    startSeconds: z.number().finite().min(0).max(86400).optional(),
    durationSeconds: z.number().finite().min(0.2).max(60)
  })
  .strict()

const mediaToolRequestSchema = z.discriminatedUnion('tool', [
  z
    .object({
      tool: z.literal('image-compress'),
      ids: mediaJobIds,
      options: mediaImageCompressOptions
    })
    .strict(),
  z
    .object({
      tool: z.literal('image-resize'),
      ids: mediaJobIds,
      options: mediaImageResizeOptions
    })
    .strict(),
  z.object({ tool: z.literal('privacy-clean'), ids: mediaJobIds }).strict(),
  z
    .object({
      tool: z.literal('video-compress'),
      ids: mediaJobIds,
      options: mediaVideoCompressOptions
    })
    .strict(),
  z
    .object({
      tool: z.literal('audio-convert'),
      ids: mediaJobIds,
      options: mediaAudioTranscodeOptions
    })
    .strict(),
  z
    .object({
      tool: z.literal('extract-audio'),
      ids: mediaJobIds,
      options: mediaExtractAudioOptions
    })
    .strict(),
  z
    .object({
      tool: z.literal('extract-frame'),
      ids: mediaJobIds,
      options: mediaFrameExtractOptions
    })
    .strict(),
  z
    .object({
      tool: z.literal('video-to-gif'),
      ids: mediaJobIds,
      options: mediaVideoGifOptions
    })
    .strict()
])

export const PHOTO_IPC_SCHEMAS: Record<string, IpcArgsSchema> = {
  // 分页取数（渲染层只传语义参数）
  getPage: z.tuple([
    z
      .object({
        view: pageView,
        folderId: z.string().min(1).max(128).optional(),
        query: z.string().max(512).optional(),
        sort: z.string().max(32).optional(),
        desc: z.boolean().optional(),
        cursor: z.string().max(4096).optional(),
        limit: z.number().int().min(1).max(500).optional(),
        filters: pageFilters.optional(),
        /** D-04：关闭拼音/繁简/同义词/纠错扩展 */
        alias: z.boolean().optional()
      })
      .strict()
  ]),

  // E-10：分析阶段重试/忽略（阶段枚举与 shared/analysis 对齐）
  retryAnalysis: z.tuple([id, z.enum(['thumb', 'ocr', 'doc', 'vector', 'vision'])]),
  ignoreAnalysis: z.tuple([id, z.enum(['thumb', 'ocr', 'doc', 'vector', 'vision'])]),

  // F-03：Office 可视预览只按库内 id 取，渲染层不能传路径
  officePreview: z.tuple([id]),

  // 删除 / 回收站（不可逆或批量破坏）
  delete: z.tuple([id]),
  deleteMultiple: z.tuple([ids]),
  restoreMultiple: z.tuple([ids]),
  clearRecycleBin: z.tuple([]),
  clearAll: z.tuple([z.number().int().nonnegative().optional()]),

  // 文件夹结构（删除整棵子树 / 移动 / 改名）
  getFolderDeleteImpact: z.tuple([id]),
  deletePhotoFolder: z.tuple([id, z.boolean().optional()]),
  restorePhotoFolder: z.tuple([id]),
  assignPhotosToFolder: z.tuple([id.nullable(), ids]),
  movePhotoFolder: z.tuple([id, id.nullable()]),
  renamePhotoFolder: z.tuple([id, z.string().trim().min(1).max(200)]),

  // 导入 / 改名 / 导出（批量文件与路径）
  importPaths: z.tuple([
    z.array(path).min(1).max(5000),
    id.nullable().optional(),
    z.enum(['skip', 'replace', 'keepBoth', 'metadataOnly']).optional()
  ]),
  // F-12：封面候选与裁切框都只接受库内 UUID，禁止把任意路径/id 传进 sidecar 拼路径
  chooseCustomThumbnail: z.tuple([id]),
  clearCustomThumbnail: z.tuple([id]),
  setCropThumbnail: z.tuple([
    id,
    z
      .object({
        x: z.number().finite().min(0).max(1),
        y: z.number().finite().min(0).max(1),
        w: z.number().finite().min(0.01).max(1),
        h: z.number().finite().min(0.01).max(1)
      })
      .strict()
  ]),
  getCropThumbnail: z.tuple([id]),
  clearCropThumbnail: z.tuple([id]),
  renamePhotos: z.tuple([
    z
      .array(
        z.object({
          id,
          pattern: z.string().max(256).optional(),
          start: z.number().int().nonnegative().optional(),
          name: z.string().max(255).optional()
        })
      )
      .min(1)
      .max(1000)
  ]),
  exportCsv: z.tuple([ids]),
  // M-04 元数据清单：导出可限定格式/范围；导入是整表写，参数为空靠文件选择
  exportMetadata: z.tuple([
    z
      .object({
        format: z.enum(['csv', 'json']).optional(),
        scope: z.enum(['all', 'selected']).optional(),
        ids: ids.optional()
      })
      .strict()
      .optional()
  ]),
  importMetadata: z.tuple([]),

  // 密码锁（口令长度给足，但不接受空串/超长）
  lockSetPassword: z.tuple([z.string().min(1).max(256), z.string().max(256).optional()]),
  lockVerify: z.tuple([z.string().max(256)]),
  lockClear: z.tuple([z.string().max(256)]),
  lockLock: z.tuple([]),
  lockTouchIdStatus: z.tuple([]),
  lockTouchIdSetEnabled: z.tuple([z.boolean()]),
  lockTouchIdUnlock: z.tuple([]),

  // 媒体工具箱：启动后台任务 / 取消 / 列表 / 能力探测（只传库内 id 与结构化参数）
  mediaToolStart: z.tuple([mediaToolRequestSchema]),
  mediaToolCancel: z.tuple([id]),
  mediaToolList: z.tuple([]),
  mediaToolCapabilities: z.tuple([]),
  mediaToolProbeExiftool: z.tuple([]),
  mediaToolSetExiftoolPath: z.tuple([
    z
      .string()
      .max(1000)
      .refine((value) => !/[\r\n\0]/.test(value), '路径不能包含换行或空字符')
  ]),
  mediaToolPickExiftool: z.tuple([])
}
