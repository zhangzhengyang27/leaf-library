import type { AiAskResult, AiServiceStatus, ShotOcrBackfillResult } from '@shared/frond/wire/ai'
import type { DictionaryDefinition } from '@shared/frond/wire/dictionary'
import type {
  AiAgentEvent,
  AiAgentStartRequest,
  AiChatActionDef,
  AiChatSession,
  AiContextKind,
  AiContextSnapshot,
  AiStreamChunk,
  AiToolInfo
} from '@shared/frond/aiChat'
import type {
  CalendarEventInput,
  CalendarNextResult,
  CalendarProvider,
  CalendarRangeResult,
  CalendarStatus
} from '@shared/frond/calendar'
import type { ShotCopyResult, ShotIndexEntry, ShotIndexSummary } from '@shared/frond/wire/shots'
import type {
  ExpansionConfig,
  ExpansionProbeResult,
  ExpansionStatus,
  HyperKeySetResult,
  HyperKeyStatus,
  QuickPressAction
} from '@shared/frond/wire/expansion'
import type {
  Folder,
  FolderWithChildren,
  Note,
  NoteFilter,
  NoteFolder,
  Reminder,
  ReminderFilter,
  Snippet,
  SnippetFilter,
  Tag
} from '@shared/frond/wire/data'
import type {
  DailyTrendPoint,
  HeatmapCell,
  PersistedTimerState,
  PomodoroProject,
  PomodoroRecord,
  PomodoroSettings,
  PomodoroStatistics,
  PomodoroTask,
  PomodoroTaskSummary,
  PomodoroUpdateTaskPayload,
  ProjectDistributionPoint,
  ProjectTimerOverrides,
  TaskCompletionStats
} from '@shared/frond/wire/pomodoro'
import type { CommandAliasMap, UsageStat } from '@shared/frond/wire/launcher'
import type {
  FrondAppInfo,
  FrondImportConflictPolicy,
  FrondImportProgress,
  FrondImportReport,
  FrondLauncherConfig
} from '@shared/frond/types'
import type { AutomationTaskView, DigestRunSummary } from '@shared/frond/automation'
import type { ScriptCommandSummary } from '@shared/frond/scriptCommands'
import type {
  ClipboardDecodeResult,
  ClipboardEntry,
  ClipboardPasteResult,
  ClipboardStats,
  ClipboardThumbnailResult,
  FileIndexHit,
  FileIndexStatus
} from '@shared/frond/wire/workspace'
import type {
  FrondPluginContext,
  FrondPluginDevRegisterResult,
  FrondPluginInstallResult,
  FrondPluginListResult,
  FrondPluginMarketItem,
  FrondPluginMarketListResult
} from '@shared/frond/wire/plugins'
import type { PluginContextActionDef, PluginSearchItemStored } from '@shared/frond/pluginProtocol'
import type {
  McpCallResult,
  McpOverview,
  McpServerConfig,
  McpServerPublic,
  McpServerView
} from '@shared/frond/wire/mcp'
import type { McpToolCommand } from '@shared/frond/mcp'
import type { PomodoroRuntimeCommand, PomodoroRuntimeSnapshot } from '@shared/frond/pomodoroRuntime'
import type { ShieldConfig, ShieldHitInfo } from '@shared/frond/focusShield'
import type {
  BrowserTab,
  BrowserTabsResult,
  MenuBarListResult,
  MenuBarTriggerResult,
  ProcessInfo,
  ProcessKillResult,
  TrashItem,
  WindowInfo,
  WindowListResult
} from '@shared/frond/systemTools'
import type { AppEntry } from '@shared/frond/applications'

export interface FrondAPI {
  frond: {
    snippets: {
      list: (filters?: SnippetFilter) => Promise<Snippet[]>
      page: (
        filters: SnippetFilter | undefined,
        limit: number,
        offset: number
      ) => Promise<{ items: Snippet[]; total: number }>
      quickSearch: (
        query: string,
        limit?: number
      ) => Promise<Array<{ id: string; name: string; language: string }>>
      get: (id: string) => Promise<Snippet | null>
      add: (snippet: Omit<Snippet, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Snippet>
      update: (id: string, updates: Partial<Snippet>) => Promise<Snippet | null>
      delete: (id: string) => Promise<boolean>
      restore: (id: string) => Promise<boolean>
      permanentDelete: (id: string) => Promise<boolean>
      duplicate: (id: string) => Promise<Snippet | null>
      statistics: () => Promise<{ total: number; trash: number }>
      emptyTrash: () => Promise<number>
      exportAll: () => Promise<{
        ok: boolean
        canceled?: boolean
        filePath?: string
        count?: number
        error?: string
      }>
      importFile: () => Promise<{
        ok: boolean
        canceled?: boolean
        imported: number
        skipped: number
        total: number
        error?: string
      }>
      importEspanso: () => Promise<{
        ok: boolean
        canceled?: boolean
        imported: number
        skipped: number
        total: number
        warnings: string[]
        error?: string
      }>
      onChanged: (cb: () => void) => () => void
    }
    folders: {
      list: () => Promise<Folder[]>
      tree: () => Promise<FolderWithChildren[]>
      add: (folder: Omit<Folder, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Folder>
      update: (id: string, updates: Partial<Folder>) => Promise<Folder | null>
      delete: (id: string) => Promise<boolean>
      canMove: (id: string, targetParentId: string | null) => Promise<boolean>
      updateOrder: (id: string, newParentId: string | null, orderIndex: number) => Promise<boolean>
      onChanged: (cb: () => void) => () => void
    }
    tags: {
      list: () => Promise<Tag[]>
      add: (
        name: string,
        opts?: { color?: string; icon?: string; parentId?: string }
      ) => Promise<Tag>
      update: (
        id: string,
        updates: Partial<Pick<Tag, 'name' | 'color' | 'icon' | 'parentId'>>
      ) => Promise<Tag | null>
      delete: (id: string) => Promise<boolean>
      onChanged: (cb: () => void) => () => void
    }
    pomodoro: {
      tasks: () => Promise<PomodoroTask[]>
      addTask: (
        title: string,
        options?: {
          description?: string
          priority?: number
          estimateMs?: number | null
          projectId?: string | null
        }
      ) => Promise<PomodoroTask>
      updateTask: (id: string, updates: PomodoroUpdateTaskPayload) => Promise<PomodoroTask | null>
      completeTask: (id: string) => Promise<PomodoroTask | null>
      deleteTask: (id: string) => Promise<boolean>
      taskSummary: (id: string) => Promise<PomodoroTaskSummary | null>
      records: () => Promise<PomodoroRecord[]>
      todayRecords: () => Promise<PomodoroRecord[]>
      addRecord: (record: Omit<PomodoroRecord, 'id' | 'date'>) => Promise<PomodoroRecord>
      recordDetail: (
        id: string
      ) => Promise<{ record: PomodoroRecord; task: PomodoroTask | null } | null>
      updateRecordNote: (id: string, note: string) => Promise<PomodoroRecord | null>
      statistics: () => Promise<PomodoroStatistics>
      dailyTrend: (days: number) => Promise<DailyTrendPoint[]>
      focusHeatmap: (days: number) => Promise<HeatmapCell[]>
      projectDistribution: (from: number, to: number) => Promise<ProjectDistributionPoint[]>
      taskCompletionStats: (from: number, to: number) => Promise<TaskCompletionStats>
      settings: () => Promise<PomodoroSettings>
      saveSettings: (settings: Partial<PomodoroSettings>) => Promise<PomodoroSettings>
      projects: () => Promise<PomodoroProject[]>
      addProject: (name: string, color?: string) => Promise<PomodoroProject>
      deleteProject: (id: string) => Promise<boolean>
      projectSettings: (projectId: string) => Promise<ProjectTimerOverrides | null>
      saveProjectSettings: (
        projectId: string,
        overrides: ProjectTimerOverrides
      ) => Promise<ProjectTimerOverrides>
      timerStates: () => Promise<Record<string, PersistedTimerState>>
      saveTimerState: (
        projectId: string,
        state: PersistedTimerState
      ) => Promise<PersistedTimerState>
      deleteTimerState: (projectId: string) => Promise<boolean>
      onChanged: (cb: () => void) => () => void
      runtimeSnapshot: () => Promise<PomodoroRuntimeSnapshot>
      syncRuntime: (patch: Partial<PomodoroRuntimeSnapshot>) => Promise<PomodoroRuntimeSnapshot>
      runtimeReady: () => Promise<PomodoroRuntimeCommand[]>
      runtimeUnready: () => Promise<boolean>
      runtimeCommand: (command: PomodoroRuntimeCommand) => Promise<boolean>
      focusMain: () => Promise<boolean>
      miniShow: () => Promise<boolean>
      miniHide: () => Promise<boolean>
      miniToggle: () => Promise<boolean>
      miniIsVisible: () => Promise<boolean>
      onMiniUpdate: (cb: (snapshot: PomodoroRuntimeSnapshot) => void) => () => void
      onCommand: (cb: (command: PomodoroRuntimeCommand) => void) => () => void
    }
    notes: {
      list: (filter?: NoteFilter) => Promise<Note[]>
      get: (id: string) => Promise<Note | null>
      openFloating: (id: string) => Promise<boolean>
      closeFloating: (id: string) => Promise<boolean>
      add: (note: { title?: string; content?: string; folderId?: string | null }) => Promise<Note>
      update: (
        id: string,
        updates: Partial<Pick<Note, 'title' | 'content' | 'folderId' | 'isPinned'>>
      ) => Promise<Note | null>
      trash: (id: string) => Promise<boolean>
      restore: (id: string) => Promise<boolean>
      permanentDelete: (id: string) => Promise<boolean>
      emptyTrash: () => Promise<number>
      togglePin: (id: string) => Promise<Note | null>
      statistics: () => Promise<{ total: number; trash: number; pinned: number }>
      folders: () => Promise<NoteFolder[]>
      addFolder: (name: string) => Promise<NoteFolder>
      updateFolder: (id: string, name: string) => Promise<NoteFolder | null>
      deleteFolder: (id: string) => Promise<boolean>
      onChanged: (cb: () => void) => () => void
    }
    reminders: {
      list: (filter?: ReminderFilter) => Promise<Reminder[]>
      get: (id: string) => Promise<Reminder | null>
      create: (data: {
        title: string
        notes?: string
        dueAt?: number | null
        remindAt?: number | null
      }) => Promise<Reminder>
      update: (
        id: string,
        patch: Partial<Pick<Reminder, 'title' | 'notes' | 'dueAt' | 'remindAt'>>
      ) => Promise<Reminder | null>
      complete: (id: string) => Promise<Reminder | null>
      uncomplete: (id: string) => Promise<Reminder | null>
      remove: (id: string) => Promise<boolean>
      permanentDelete: (id: string) => Promise<boolean>
      countActive: () => Promise<number>
      onChanged: (cb: () => void) => () => void
    }
    calendar: {
      status: () => Promise<CalendarStatus>
      requestAccess: () => Promise<{ fired: boolean }>
      next: () => Promise<CalendarNextResult>
      schedule: (days?: number) => Promise<CalendarRangeResult>
      range: (fromMs: number, toMs: number) => Promise<CalendarRangeResult>
      createEvent: (
        input: CalendarEventInput,
        provider?: CalendarProvider
      ) => Promise<{ ok: boolean; id?: string; error?: string }>
      updateEvent: (
        id: string,
        input: CalendarEventInput
      ) => Promise<{ ok: boolean; error?: string }>
      deleteEvent: (id: string) => Promise<{ ok: boolean; error?: string }>
      setAutoJoin: (enabled: boolean) => Promise<boolean>
      onChanged: (cb: () => void) => () => void
    }
    automation: {
      list: () => Promise<AutomationTaskView[]>
      save: (tasks: unknown) => Promise<{
        tasks: AutomationTaskView[]
        rejected: Array<{ index: number; reason: string }>
      }>
      runNow: (id: string) => Promise<{ ok: boolean; error?: string; digest?: DigestRunSummary }>
      lastDigest: () => Promise<DigestRunSummary | null>
      setEnabled: (id: string, enabled: boolean) => Promise<AutomationTaskView[]>
    }
    scripts: {
      list: () => Promise<ScriptCommandSummary[]>
      run: (id: string) => Promise<{ ok: boolean; output?: string; error?: string }>
      openDir: () => Promise<{ ok: boolean; error?: string }>
    }
    prefs: {
      getAll: () => Promise<Array<{ key: string; value: string; updatedAt: number }>>
      get: (key: string) => Promise<string | null>
      set: (key: string, value: string) => Promise<boolean>
      delete: (key: string) => Promise<boolean>
      onChanged: (cb: () => void) => () => void
    }
    launcher: {
      toggle: () => Promise<boolean>
      show: () => Promise<boolean>
      hide: () => Promise<boolean>
      setExpanded: (expanded: boolean) => Promise<boolean>
      focusMain: () => Promise<boolean>
      openRoute: (route: string) => Promise<boolean>
      openExternal: (url: string) => Promise<boolean>
      onNavigate: (cb: (route: string) => void) => () => void
      getConfig: () => Promise<FrondLauncherConfig>
      setConfig: (patch: Partial<FrondLauncherConfig>) => Promise<FrondLauncherConfig>
      onVisibility: (cb: (visible: boolean) => void) => () => void
    }
    expansion: {
      getConfig: () => Promise<ExpansionStatus>
      setConfig: (patch: Partial<ExpansionConfig>) => Promise<ExpansionStatus>
      probe: () => Promise<ExpansionProbeResult>
      openAccessibility: () => Promise<boolean>
    }
    hyperKey: {
      getConfig: () => Promise<HyperKeyStatus>
      setEnabled: (enabled: boolean) => Promise<HyperKeySetResult>
      setQuickPress: (action: QuickPressAction) => Promise<HyperKeySetResult>
    }
    aliases: {
      getAll: () => Promise<CommandAliasMap>
      set: (commandKey: string, alias: string) => Promise<boolean>
      remove: (commandKey: string, alias: string) => Promise<boolean>
    }
    usage: {
      stats: () => Promise<Record<string, UsageStat>>
      record: (moduleId: string) => Promise<boolean>
      recent: (limit?: number) => Promise<string[]>
    }
    shield: {
      show: () => Promise<boolean>
      hide: () => Promise<boolean>
      toggle: () => Promise<boolean>
      getConfig: () => Promise<
        ShieldConfig & {
          supported: boolean
          websiteBlockSupported: boolean
          enforcementSupported: boolean
        }
      >
      setConfig: (patch: Partial<ShieldConfig>) => Promise<
        ShieldConfig & {
          supported: boolean
          websiteBlockSupported: boolean
          enforcementSupported: boolean
        }
      >
      temporaryAllow: () => Promise<boolean>
      currentInfo: () => Promise<ShieldHitInfo | null>
      onInfo: (cb: (info: ShieldHitInfo | null) => void) => () => void
    }
    app: {
      info: () => Promise<FrondAppInfo>
      displayInfo: () => Promise<{
        workArea: { x: number; y: number; width: number; height: number }
        scaleFactor: number
        primary: boolean
      }>
    }
    system: {
      browserTabs: {
        list: () => Promise<BrowserTabsResult>
        activate: (tab: BrowserTab) => Promise<boolean>
      }
      windows: {
        list: () => Promise<WindowListResult>
        activate: (target: {
          pid: number
          title: string
          occurrence?: number
          handle?: string
        }) => Promise<boolean>
      }
      processes: {
        list: () => Promise<ProcessInfo[]>
        kill: (pid: number) => Promise<ProcessKillResult>
      }
      menuBar: {
        list: () => Promise<MenuBarListResult>
        trigger: (segments: string[], title: string) => Promise<MenuBarTriggerResult>
      }
      trash: {
        list: () => Promise<TrashItem[]>
        empty: () => Promise<boolean>
        restore: (itemPath: string) => Promise<boolean>
        delete: (itemPath: string) => Promise<boolean>
        open: () => Promise<boolean>
      }
    }
    applications: {
      list: () => Promise<AppEntry[]>
      refresh: () => Promise<AppEntry[]>
      launch: (appPath: string) => Promise<{ ok: boolean; error?: string }>
    }
    systemCommands: {
      ids: () => Promise<string[]>
      run: (id: string) => Promise<{ ok: boolean; error?: string }>
    }
    legacyImport: {
      candidates: () => Promise<string[]>
      pickSource: () => Promise<string | null>
      run: (options?: {
        sourcePath?: string
        dryRun?: boolean
        conflictPolicy?: FrondImportConflictPolicy
      }) => Promise<FrondImportReport>
      onDone: (cb: (report: FrondImportReport) => void) => () => void
      onProgress: (cb: (progress: FrondImportProgress) => void) => () => void
    }
    clipboard: {
      list: (query?: string, limit?: number) => Promise<ClipboardEntry[]>
      add: (text: string) => Promise<ClipboardEntry | null>
      remove: (id: string) => Promise<boolean>
      togglePin: (id: string) => Promise<ClipboardEntry | null>
      clear: (keepPinned?: boolean) => Promise<number>
      stats: () => Promise<ClipboardStats>
      getCaptureEnabled: () => Promise<boolean>
      setCaptureEnabled: (enabled: boolean) => Promise<boolean>
      copy: (id: string) => Promise<boolean>
      pasteBack: (id: string) => Promise<ClipboardPasteResult>
      decodeQr: (id: string) => Promise<ClipboardDecodeResult>
      ocr: (id: string) => Promise<ClipboardEntry | null>
      thumbnail: (id: string) => Promise<ClipboardThumbnailResult>
    }
    files: {
      status: () => Promise<FileIndexStatus>
      pickRoots: () => Promise<string[]>
      indexRoots: (roots: string[]) => Promise<FileIndexStatus>
      search: (query: string, limit?: number) => Promise<FileIndexHit[]>
      clear: () => Promise<FileIndexStatus>
      reveal: (path: string) => Promise<boolean>
      open: (path: string) => Promise<boolean>
    }
    shots: {
      sync: () => Promise<ShotIndexSummary>
      search: (query: string, limit?: number) => Promise<ShotIndexEntry[]>
      latest: () => Promise<ShotIndexEntry | null>
      copyLatest: () => Promise<ShotCopyResult>
      stats: () => Promise<ShotIndexSummary>
      open: (path: string) => Promise<boolean>
      reveal: (path: string) => Promise<boolean>
      ocrPending: (limit?: number) => Promise<ShotOcrBackfillResult>
    }
    ai: {
      status: () => Promise<AiServiceStatus>
      ask: (prompt: string, system?: string) => Promise<AiAskResult>
    }
    aiChat: {
      status: () => Promise<{
        configured: boolean
        provider?: string
        model?: string
        local?: boolean
        error?: string
        tools: number
        actions: AiChatActionDef[]
      }>
      listSessions: () => Promise<AiChatSession[]>
      getSession: (id: string) => Promise<AiChatSession | null>
      createSession: (title?: string) => Promise<AiChatSession>
      renameSession: (id: string, title: string) => Promise<AiChatSession | null>
      deleteSession: (id: string) => Promise<boolean>
      clearSessions: () => Promise<boolean>
      send: (req: {
        sessionId?: string
        message: string
        actionId?: string
        contextKind?: AiContextKind
        contextText?: string
      }) => Promise<{ ok: boolean; session: AiChatSession; error?: string }>
      stop: (sessionId: string) => Promise<boolean>
      collectContext: (kind: AiContextKind, text?: string) => Promise<AiContextSnapshot>
      agentTools: () => Promise<AiToolInfo[]>
      agentStart: (req: AiAgentStartRequest) => Promise<{ ok: boolean; error?: string }>
      agentApprove: (req: {
        taskId: string
        callId: string
        decision: 'once' | 'reject'
      }) => Promise<boolean>
      agentStop: (taskId: string) => Promise<boolean>
      onStream: (cb: (chunk: AiStreamChunk) => void) => () => void
      onAgentEvent: (cb: (event: AiAgentEvent) => void) => () => void
    }
    dictionary: {
      query: (word: string) => Promise<DictionaryDefinition[]>
      open: (word: string) => Promise<boolean>
    }
    searchHistory: {
      get: () => Promise<string[]>
      add: (query: string) => Promise<string[]>
      clear: () => Promise<boolean>
    }
    plugins: {
      list: (force?: boolean) => Promise<FrondPluginListResult>
      setEnabled: (id: string, enabled: boolean) => Promise<boolean>
      openDir: () => Promise<boolean>
      open: (
        id: string,
        cmd?: string | null,
        args?: Record<string, string>
      ) => Promise<FrondPluginContext | null>
      close: () => Promise<boolean>
      active: () => Promise<{ pluginId: string; name: string; cmd: string | null } | null>
      importFolder: (dir?: string) => Promise<FrondPluginInstallResult>
      importZip: (zipPath?: string) => Promise<FrondPluginInstallResult>
      uninstall: (id: string) => Promise<{ ok: boolean; error?: string }>
      market: {
        list: () => Promise<FrondPluginMarketListResult>
        refresh: () => Promise<{ ok: boolean; error?: string; count?: number }>
        install: (
          id: string,
          silent?: boolean
        ) => Promise<FrondPluginInstallResult & { blocked?: boolean; addedPermissions?: string[] }>
        checkUpdates: () => Promise<{ items: FrondPluginMarketItem[]; error?: string }>
        getSettings: () => Promise<{ remoteUrl: string; autoUpdate: boolean }>
        setRemoteUrl: (url: string) => Promise<{ ok: boolean; error?: string }>
        setAutoUpdate: (enabled: boolean) => Promise<{ ok: boolean }>
      }
      dev: {
        list: () => Promise<Array<{ id: string; dir: string }>>
        register: (dir?: string) => Promise<FrondPluginDevRegisterResult>
        unregister: (id: string) => Promise<{ ok: boolean; error?: string }>
        reload: (id: string) => Promise<{ ok: boolean; error?: string }>
      }
      contextActions: {
        list: () => Promise<PluginContextActionDef[]>
      }
      searchItems: {
        list: () => Promise<PluginSearchItemStored[]>
      }
      onChanged: (cb: () => void) => () => void
    }
    mcp: {
      overview: () => Promise<McpOverview>
      setServers: (payload: {
        servers: Array<
          Omit<McpServerConfig, 'env' | 'headers'> & {
            env?: Record<string, string>
            headers?: Record<string, string>
          }
        >
      }) => Promise<{
        servers: McpServerPublic[]
        rejected: Array<{ index: number; reason: string }>
      }>
      connect: (id: string) => Promise<McpServerView>
      stop: (id: string) => Promise<boolean>
      callTool: (id: string, tool: string, args: Record<string, unknown>) => Promise<McpCallResult>
      toolCommands: () => Promise<McpToolCommand[]>
      runTool: (id: string, tool: string, args: Record<string, string>) => Promise<McpCallResult>
    }
  }
}
