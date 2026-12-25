import type { VideoShot, TranscriptResult, AnnotationWriteResult, Photo } from '../types'
import type { VectorStatus } from '@shared/vectorTypes'
import type { AnnotationInput } from '@shared/annotations'
import type { PhotoAnnotation } from '@shared/annotations'
import type {
  MediaJobHandle,
  MediaJobProgress,
  MediaToolRequest,
  MediaToolsCapabilities
} from '@shared/mediaTools'

export interface MediaAPI {
  vectors: {
    status: () => Promise<VectorStatus>
    download: () => Promise<{ ok: boolean; error?: string }>
    indexAll: (rebuild?: boolean) => Promise<{ ok: boolean; error?: string }>
    cancelIndex: () => Promise<boolean>
    clearVectors: () => Promise<{ removed: number }>
    removeModel: () => Promise<boolean>
    similar: (photoId: string, topK?: number) => Promise<Array<{ photo: Photo; score: number }>>
    /** 文搜图（G1 语义档）：只回余弦过实测阈值的素材 */
    search: (query: string, topK?: number) => Promise<Array<{ photo: Photo; score: number }>>
    /** 以图搜库内（外部图 → 本地图像向量档）；模型未就绪或路径不合法时返回空 */
    similarByImage: (
      filePath: string,
      topK?: number
    ) => Promise<Array<{ photo: Photo; score: number }>>
  }
  // P1 图片就地编辑
  edit: {
    canEdit: (photoId: string) => Promise<{ ok: boolean; reason?: string }>
    rotate: (photoId: string, degrees: number) => Promise<{ ok: boolean; error?: string }>
    flip: (
      photoId: string,
      axis: 'horizontal' | 'vertical'
    ) => Promise<{ ok: boolean; error?: string }>
  }
  // P1 标注 comments[]（形状与校验单源在 @shared/annotations）
  annotations: {
    list: (photoId: string) => Promise<PhotoAnnotation[]>
    create: (photoId: string, input: AnnotationInput) => Promise<AnnotationWriteResult>
    update: (id: string, photoId: string, input: AnnotationInput) => Promise<AnnotationWriteResult>
    remove: (id: string, photoId: string) => Promise<AnnotationWriteResult>
    /** M3 · 批量计数（卡片角标用）：回 { photoId: 条数 }，无标注的 id 不在记录里 */
    count: (photoIds: string[]) => Promise<Record<string, number>>
  }
  // P1：音频波形 + BPM（400 B 一条，不随列表下发，打开预览时按 id 单独取）
  audio: {
    waveform: (photoId: string) => Promise<{
      peaks: number[] | null
      durationMs: number
      bpm: number | null
    } | null>
    /** D-14：本地 Whisper 是否可用；不可用时 UI 给安装提示，不上传音频 */
    transcriber: () => Promise<{
      available: boolean
      bin: string | null
      model: string
      hint: string
    }>
    transcript: (photoId: string) => Promise<TranscriptResult | null>
    transcribe: (photoId: string) => Promise<TranscriptResult>
  }
  // P1：视频同目录字幕（主进程只认 photoId，路径由它自己从库里取）
  video: {
    subtitles: (
      photoId: string
    ) => Promise<Array<{ label: string; srclang?: string; vtt: string; isDefault: boolean }>>
    /** D-15：已缓存镜头；thumbDataUrl 可直接喂 <img> */
    getShots: (photoId: string) => Promise<VideoShot[]>
    detectShots: (
      photoId: string
    ) => Promise<{ ok: true; shots: VideoShot[] } | { ok: false; error: string }>
  }
  // 搜索链：中文分词
  search: {
    segmentWords: (query: string) => Promise<string[]>
    segmentStatus: () => Promise<{ active: boolean; engine: string; error: string }>
  }
  // 媒体工具箱（后台队列）：产物一律落库内 converted/ 并作为新素材入库，原文件不动
  mediaTools: {
    /** 提交后台任务，立即返回任务句柄；进度经 onProgress 推送，结果用 list() 查询 */
    start: (request: MediaToolRequest) => Promise<MediaJobHandle>
    /** 取消排队中或运行中的任务；任务已结束返回 false */
    cancel: (jobId: string) => Promise<boolean>
    /** 当前保留的任务快照（含排队/运行/已完成/已取消/失败） */
    list: () => Promise<MediaJobProgress[]>
    /** 探测可选外部能力（例如 ExifTool 是否可用于无损元数据清理） */
    capabilities: () => Promise<MediaToolsCapabilities>
    /** 强制重新探测 ExifTool（使用已保存的路径配置与自动探测候选） */
    probeExiftool: () => Promise<MediaToolsCapabilities>
    /** 保存 ExifTool 路径（空字符串表示自动探测）并立即探测，返回最新能力 */
    setExiftoolPath: (path: string) => Promise<MediaToolsCapabilities>
    /** 打开文件选择框挑选 ExifTool 可执行文件，取消返回空字符串 */
    pickExiftool: () => Promise<string>
    /** 订阅任务进度事件，返回取消订阅函数 */
    onProgress: (callback: (progress: MediaJobProgress) => void) => () => void
  }
  // 通知相关 API
}
