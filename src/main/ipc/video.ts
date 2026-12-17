import { detectVideoShots, getVideoShots } from '../services/VideoSceneService'

import { safeHandle } from '../ipc/utils'
/** D-15：视频镜头/关键帧 */
export function registerVideoIpcHandlers(): void {
  safeHandle('video:getShots', (_e, photoId: string) => getVideoShots(String(photoId ?? '')))
  safeHandle('video:detectShots', async (_e, photoId: string) => {
    try {
      return { ok: true as const, shots: await detectVideoShots(String(photoId ?? '')) }
    } catch (error) {
      return { ok: false as const, error: (error as Error).message }
    }
  })
}
