import type {
  PluginApiMode,
  PluginArgument,
  PluginContextAction,
  PluginPermission,
  PluginPreference,
  PluginSearchItemStored
} from '../pluginProtocol'

export type FrondPluginPermission = PluginPermission

export interface FrondPluginCommand {
  code: string
  title: string
  description?: string
  mode?: 'view' | 'action'
  arguments?: PluginArgument[]
}

export interface FrondPluginManifest {
  id: string
  name: string
  version: string
  description: string
  author?: string
  main: string
  icon?: string
  api?: PluginApiMode
  searchable?: boolean
  commands: FrondPluginCommand[]
  permissions: FrondPluginPermission[]
  preferences?: PluginPreference[]
  contextActions?: PluginContextAction[]
  /** 仅开发插件允许：本地 vite 开发服务器地址（仅 http://127.0.0.1 / localhost） */
  devServer?: string
  /** 非法 manifest 的跳过原因；合法清单不带此字段 */
  invalidReason?: string
}

export type FrondPluginOrigin = 'builtin' | 'market' | 'local' | 'dev'

export interface FrondPluginInstallMeta {
  origin: FrondPluginOrigin
  installedAt: number
  updatedAt: number
  sourcePath?: string
}

export interface InstalledFrondPlugin extends FrondPluginManifest {
  enabled: boolean
  rootDir: string
  installMeta?: FrondPluginInstallMeta
}

export interface FrondPluginContext {
  pluginId: string
  /** 与 Frond 原协议一致：插件名走 name 字段（不是 pluginName） */
  name: string
  cmd: string | null
  args: Record<string, string> | null
}

export interface FrondPluginListResult {
  plugins: InstalledFrondPlugin[]
  invalid: Array<{ dir: string; reason: string }>
  rootDir: string
}

export interface FrondPluginInstallResult {
  ok: boolean
  plugin?: InstalledFrondPlugin
  error?: string
}

export interface FrondPluginMarketItem {
  id: string
  name: string
  version: string
  description: string
  author?: string
  icon?: string
  permissions: FrondPluginPermission[]
  installedVersion?: string
  updatable: boolean
  source: 'bundled' | 'remote'
  /** 下载源描述（bundled 为本地目录，remote 为 https URL） */
  download?: string
}

export interface FrondPluginMarketListResult {
  items: FrondPluginMarketItem[]
  remoteConfigured: boolean
  remoteError?: string
}

export interface FrondPluginDevRegisterResult {
  ok: boolean
  pluginId?: string
  error?: string
}

export type FrondPluginSearchItemsResult = PluginSearchItemStored[]

export interface FrondPluginAuditEntry {
  at: number
  action:
    | 'install'
    | 'update'
    | 'uninstall'
    | 'enable'
    | 'disable'
    | 'dev-register'
    | 'dev-unregister'
  pluginId: string
  origin?: FrondPluginOrigin
  version?: string
  detail?: string
}

export interface FrondPluginStateSnapshot {
  revision: number
}