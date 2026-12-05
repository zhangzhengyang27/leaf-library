import { ipcMain } from 'electron'
import { detectVideoShots, getVideoShots } from '../services/VideoSceneService'

/** D-15：视频镜头/关键帧 */
export function registerVideoIpcHandlers(): void {
  ipcMain.handle('video:getShots', (_e, photoId: string) => getVideoShots(String(photoId ?? '')))
  ipcMain.handle('video:detectShots', async (_e, photoId: string) => {
    try {
      return { ok: true as const, shots: await detectVideoShots(String(photoId ?? '')) }
    } catch (error) {
      return { ok: false as const, error: (error as Error).message }
    }
  })
}
