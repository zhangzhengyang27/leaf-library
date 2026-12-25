/**
 * 内置 mini 浏览器 IPC。
 */
import { miniBrowserService } from '../services/MiniBrowserService'
import { registerHandlers } from './utils'

export function registerMiniBrowserIpcHandlers(): void {
  registerHandlers({
    'miniBrowser:open': (_event, url?: unknown) =>
      miniBrowserService.open(typeof url === 'string' && url.trim() ? url : undefined),
    'miniBrowser:navigate': (_event, url: unknown) => {
      if (typeof url !== 'string') return miniBrowserService.getState()
      return miniBrowserService.navigate(url)
    },
    'miniBrowser:back': () => {
      miniBrowserService.back()
    },
    'miniBrowser:forward': () => {
      miniBrowserService.forward()
    },
    'miniBrowser:reload': () => {
      miniBrowserService.reload()
    },
    'miniBrowser:stop': () => {
      miniBrowserService.stop()
    },
    'miniBrowser:getState': () => miniBrowserService.getState(),
    'miniBrowser:bookmarkCurrent': () => miniBrowserService.bookmarkCurrent(),
    'miniBrowser:openExternal': (_event, url: unknown) => {
      if (typeof url !== 'string') return Promise.resolve()
      return miniBrowserService.openExternal(url)
    }
  })
}
