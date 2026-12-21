/**
 * Frond 合并模块主进程 IPC 注册总入口。
 * 由 src/main/index.ts 在 Leaf 原有 IPC 注册完成后调用一次。
 */
import { registerSnippetIpcHandlers } from './snippets'
import { registerPomodoroIpcHandlers } from './pomodoro'
import { registerNotesIpcHandlers } from './notes'
import { registerCalendarIpcHandlers } from './calendar'
import { registerAutomationIpcHandlers } from './automation'
import { registerFrondLauncherIpcHandlers } from './launcher'
import { registerFrondWorkspaceIpcHandlers } from './workspace'
import { registerFrondPluginIpcHandlers } from './plugins'
import { registerFrondShotIpcHandlers } from './shots'
import { registerFrondDictionaryAndHistoryIpcHandlers } from './dictionary'
import { registerFrondAiAndOcrIpcHandlers } from './ai'
import { registerFrondAiChatIpcHandlers } from './aiChat'
import { registerFrondSystemToolsIpcHandlers } from './systemTools'
import { registerFrondApplicationsIpcHandlers } from './applications'
import { registerFrondSystemCommandsIpcHandlers } from './systemCommands'
import { registerFrondExpansionIpcHandlers } from './expansion'
import { registerMcpIpc } from '../services/mcp/store'

export function registerFrondIpcHandlers(): void {
  registerSnippetIpcHandlers()
  registerPomodoroIpcHandlers()
  registerNotesIpcHandlers()
  registerCalendarIpcHandlers()
  registerAutomationIpcHandlers()
  registerFrondLauncherIpcHandlers()
  registerFrondWorkspaceIpcHandlers()
  registerFrondPluginIpcHandlers()
  registerFrondShotIpcHandlers()
  registerFrondDictionaryAndHistoryIpcHandlers()
  registerFrondAiAndOcrIpcHandlers()
  registerFrondAiChatIpcHandlers()
  registerFrondSystemToolsIpcHandlers()
  registerFrondApplicationsIpcHandlers()
  registerFrondSystemCommandsIpcHandlers()
  registerFrondExpansionIpcHandlers()
  registerMcpIpc()
}
