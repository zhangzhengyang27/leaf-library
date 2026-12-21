import { safeHandle } from '../../ipc/utils'
import { getSystemCommandIds, runSystemCommand } from '../services/system/SystemCommandsService'

export function registerFrondSystemCommandsIpcHandlers(): void {
  safeHandle('frond:systemCommands:ids', async () => getSystemCommandIds())
  safeHandle('frond:systemCommands:run', async (_e, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: '无效的系统命令' }
    return runSystemCommand(id)
  })
}
