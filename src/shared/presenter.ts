/**
 * F-14 · 演示者视图共享契约
 *
 * 主窗口只把「当前这一张 + 进度 + 播放态」推给第二屏；演示者窗口不回写素材，
 * 只发 prev/next/toggle/close 四个白名单命令。所有字段在这里收口，IPC 两侧共用。
 */
export interface PresenterState {
  photoId: string
  title: string
  index: number
  total: number
  imageUrl: string
  nextTitle: string
  playing: boolean
  intervalMs: number
  updatedAt: number
}

export type PresenterCommand = 'prev' | 'next' | 'toggle' | 'close'

export const PRESENTER_COMMANDS: readonly PresenterCommand[] = [
  'prev',
  'next',
  'toggle',
  'close'
]

export function isPresenterCommand(value: unknown): value is PresenterCommand {
  return typeof value === 'string' && (PRESENTER_COMMANDS as readonly string[]).includes(value)
}

export function sanitizePresenterState(input: unknown): PresenterState {
  const raw = (input ?? {}) as Partial<PresenterState>
  const total = Math.max(0, Math.floor(Number(raw.total) || 0))
  const index = Math.max(0, Math.min(total > 0 ? total - 1 : 0, Math.floor(Number(raw.index) || 0)))
  const intervalMs = Math.max(1000, Math.min(60_000, Math.floor(Number(raw.intervalMs) || 3000)))
  return {
    photoId: String(raw.photoId ?? ''),
    title: String(raw.title ?? '未命名素材').slice(0, 300),
    index,
    total,
    imageUrl: String(raw.imageUrl ?? ''),
    nextTitle: String(raw.nextTitle ?? '').slice(0, 300),
    playing: raw.playing === true,
    intervalMs,
    updatedAt: Date.now()
  }
}

/** 演示者窗口顶部进度文案：1 / 12（不依赖 i18n，纯函数好测） */
export function presenterProgressText(state: Pick<PresenterState, 'index' | 'total'>): string {
  if (state.total <= 0) return '0 / 0'
  return `${state.index + 1} / ${state.total}`
}
