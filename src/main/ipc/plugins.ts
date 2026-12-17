import { type BrowserWindow } from 'electron'
import { pluginService } from '../services/PluginService'
import { showOpenDialogFor } from '../modules/dialogs'

import { safeHandle } from '../ipc/utils'
/** 插件系统（阶段 5.1 MVP）：列表 / 自定义目录 / 读取插件资源 */
export function registerPluginsIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  safeHandle('plugins:list', () => pluginService.list())

  safeHandle('plugins:getExtraDir', () => pluginService.getExtraDir())

  safeHandle('plugins:setExtraDir', (_e, dir: string) => {
    pluginService.setExtraDir(String(dir ?? ''))
    return pluginService.list()
  })

  safeHandle('plugins:pickExtraDir', async () => {
    const win = getMainWindow()
    const result = await showOpenDialogFor(win, { properties: ['openDirectory'] })
    if (result.canceled || result.filePaths.length === 0) return null
    pluginService.setExtraDir(result.filePaths[0])
    return pluginService.list()
  })

  safeHandle('plugins:readAsset', (_e, pluginId: string, relativePath: string) =>
    pluginService.readAsset(String(pluginId), String(relativePath))
  )

  // 插件市场：内置插件清单 / 一键安装
  safeHandle('plugins:listBuiltin', () => pluginService.listBuiltin())
  safeHandle('plugins:installBuiltin', (_e, id: string) => pluginService.installBuiltin(String(id)))

  // 插件中心（D-025）：启停 / 卸载 / 导入 / 全量视图
  safeHandle('plugins:setEnabled', (_e, id: string, enabled: boolean) =>
    pluginService.setEnabled(String(id ?? ''), enabled === true)
  )
  safeHandle('plugins:uninstall', (_e, id: string) => pluginService.uninstall(String(id ?? '')))
  safeHandle(
    'plugins:importPlugin',
    (_e, zipPath: string, expectedSha256?: string, allowUntrusted?: boolean) =>
      pluginService.importPlugin(
        String(zipPath ?? ''),
        typeof expectedSha256 === 'string' ? expectedSha256 : undefined,
        allowUntrusted === true
      )
  )
  safeHandle('plugins:listAll', () => pluginService.listAll())
  // 选 .leafplugin 文件（null = 用户取消；不落盘——导入走两段式）
  safeHandle('plugins:pickPluginZip', async () => {
    const win = getMainWindow()
    const result = await showOpenDialogFor(win, {
      filters: [{ name: 'Leaf 插件包', extensions: ['leafplugin', 'zip'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
  // 两段式第一段：解析包元数据（含权限清单）供安装确认展示；不落盘
  safeHandle('plugins:inspectPlugin', (_e, zipPath: string) =>
    pluginService.inspectPlugin(String(zipPath ?? ''))
  )
  // M-07：host API 审计（含被拒绝的调用）
  safeHandle(
    'plugins:audit',
    (_e, pluginId: string, method: string, allowed: boolean, detail?: string) =>
      pluginService.audit(
        String(pluginId ?? ''),
        String(method ?? ''),
        allowed === true,
        typeof detail === 'string' ? detail : ''
      )
  )
  // M-06：URL 下载 / 静态 registry（下载后仍走 inspect → confirm → import）
  safeHandle('plugins:downloadPlugin', (_e, url: string, expectedSha256?: string) =>
    pluginService.downloadPlugin(
      String(url ?? ''),
      typeof expectedSha256 === 'string' ? expectedSha256 : undefined
    )
  )
  safeHandle('plugins:fetchRegistry', (_e, url: string) =>
    pluginService.fetchRegistry(String(url ?? ''))
  )
}
