import { safeHandle } from '../../ipc/utils'
import {
  launchApplicationPath,
  listApplications,
  refreshApplications
} from '../services/system/ApplicationsService'

export function registerFrondApplicationsIpcHandlers(): void {
  safeHandle('frond:applications:list', async () => listApplications())
  safeHandle('frond:applications:refresh', async () => refreshApplications())
  safeHandle('frond:applications:launch', async (_e, appPath: unknown) =>
    launchApplicationPath(appPath)
  )
}
