import { safeHandle } from '../../ipc/utils'
import { askAi, getAiServiceStatus } from '../services/AIService'
import { backfillShotOcr } from '../services/OcrService'

export function registerFrondAiAndOcrIpcHandlers(): void {
  safeHandle('frond:ai:status', () => getAiServiceStatus())
  safeHandle('frond:ai:ask', (_e, prompt: unknown, system?: unknown) => askAi(prompt, system))
  safeHandle('frond:shots:ocrPending', (_e, limit?: unknown) =>
    backfillShotOcr(typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : 5)
  )
}
