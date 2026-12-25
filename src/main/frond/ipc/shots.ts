import { safeHandle } from '../../ipc/utils'
import { shotIndexService } from '../services/ShotIndexService'

export function registerFrondShotIpcHandlers(): void {
  safeHandle('frond:shots:sync', () => shotIndexService.sync())
  safeHandle('frond:shots:search', (_e, query: unknown, limit: unknown) => {
    const q = typeof query === 'string' ? query.slice(0, 200) : ''
    const n = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : 20
    return shotIndexService.search(q, n)
  })
  safeHandle('frond:shots:latest', () => shotIndexService.latest())
  safeHandle('frond:shots:copyLatest', () => shotIndexService.copyLatest())
  safeHandle('frond:shots:stats', () => shotIndexService.stats())
  safeHandle('frond:shots:open', async (_e, filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath) return false
    return shotIndexService.open(filePath)
  })
  safeHandle('frond:shots:reveal', (_e, filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath) return false
    return shotIndexService.reveal(filePath)
  })
}
