/**
 * Leaf × Frond · 自动化与脚本命令 IPC
 * - frond:automation:{list,save,runNow,lastDigest,setEnabled}
 * - frond:scripts:{list,run,openDir}
 */
import { Notification } from 'electron'
import { safeHandle } from '../../ipc/utils'
import {
  lastDigestSummary,
  runTaskNow,
  saveTasksFrom,
  setTaskEnabled,
  taskViews
} from '../services/AutomationService'
import {
  listScriptCommands,
  openScriptsDir,
  runScriptCommand
} from '../services/ScriptCommandsService'

function notifyScriptFailure(id: string, error: string): void {
  try {
    if (Notification.isSupported()) {
      new Notification({
        title: `脚本执行失败：${id}`,
        body: error.slice(0, 200)
      }).show()
    }
  } catch {
    /* 通知失败静默：执行结果已回传渲染端 */
  }
}

export function registerAutomationIpcHandlers(): void {
  safeHandle('frond:automation:list', () => taskViews())
  safeHandle('frond:automation:save', (_e, tasks: unknown) => saveTasksFrom(tasks))
  safeHandle('frond:automation:runNow', (_e, id: unknown) => runTaskNow(String(id ?? '')))
  safeHandle('frond:automation:lastDigest', () => lastDigestSummary())
  safeHandle('frond:automation:setEnabled', (_e, id: unknown, enabled: unknown) =>
    setTaskEnabled(String(id ?? ''), enabled === true)
  )

  safeHandle('frond:scripts:list', () =>
    listScriptCommands().map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      mtimeMs: s.mtimeMs
    }))
  )
  safeHandle('frond:scripts:run', async (_e, id: unknown) => {
    const scriptId = String(id ?? '')
    const result = await runScriptCommand(scriptId)
    if (!result.ok && result.error) notifyScriptFailure(scriptId, result.error)
    return result
  })
  safeHandle('frond:scripts:openDir', () => openScriptsDir())
}
