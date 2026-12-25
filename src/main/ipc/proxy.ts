/** 网络代理 IPC：读取/保存并即时应用代理配置。 */
import { registerHandlers } from './utils'
import { getProxySettings, setProxySettings } from '../modules/proxyConfig'

export function registerProxyIpcHandlers(): void {
  registerHandlers({
    'preferences:getProxySettings': () => getProxySettings(),
    'preferences:setProxySettings': (_event, settings: unknown) => setProxySettings(settings)
  })
}
