import type { VideoShot, TranscriptResult, AnnotationWriteResult, Photo } from '../types'
import type { VectorStatus } from '@shared/vectorTypes'
import type { AnnotationInput } from '@shared/annotations'
import type { PhotoAnnotation } from '@shared/annotations'
import type {
  AudioTranscodeOptions,
  FrameExtractOptions,
  ImageCompressOptions,
  ImageResizeOptions,
  MediaToolBatchResult,
  VideoCompressOptions,
  VideoGifOptions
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
  // 媒体工具箱：产物一律落库内 converted/ 并作为新素材入库，原文件不动
  mediaTools: {
    compressImages: (ids: string[], opts: ImageCompressOptions) => Promise<MediaToolBatchResult>
    resizeImages: (ids: string[], opts: ImageResizeOptions) => Promise<MediaToolBatchResult>
    cleanPrivateMetadata: (ids: string[]) => Promise<MediaToolBatchResult>
    compressVideos: (ids: string[], opts: VideoCompressOptions) => Promise<MediaToolBatchResult>
    transcodeAudio: (ids: string[], opts: AudioTranscodeOptions) => Promise<MediaToolBatchResult>
    extractAudioFromVideos: (
      ids: string[],
      opts: AudioTranscodeOptions
    ) => Promise<MediaToolBatchResult>
    extractVideoFrames: (ids: string[], opts: FrameExtractOptions) => Promise<MediaToolBatchResult>
    convertVideosToGif: (ids: string[], opts: VideoGifOptions) => Promise<MediaToolBatchResult>
  }
  // 通知相关 API
}
