export interface AiServiceStatus {
  configured: boolean
  provider: string
  label: string
  kind: 'cloud' | 'local'
  model: string
  keyHint: string
}

export interface AiAskResult {
  ok: boolean
  text?: string
  error?: string
  provider: string
  model: string
}

export interface ShotOcrBackfillResult {
  processed: number
  done: number
  failed: number
  pending: number
}
