export interface FrondPluginCommand {
  code: string
  title: string
  description?: string
  mode?: 'view' | 'action'
}

export type FrondPluginPermission =
  | 'clipboard.read'
  | 'clipboard.write'
  | 'fs.open'
  | 'net'
  | 'ai.run'
  | 'notifications'

export interface FrondPluginManifest {
  id: string
  name: string
  version: string
  description: string
  author?: string
  main: string
  commands: FrondPluginCommand[]
  permissions: FrondPluginPermission[]
  /** 非法 manifest 的跳过原因；合法清单不带此字段 */
  invalidReason?: string
}

export interface InstalledFrondPlugin extends FrondPluginManifest {
  enabled: boolean
  rootDir: string
}

export interface FrondPluginContext {
  pluginId: string
  pluginName: string
  cmd: string | null
}

export interface FrondPluginListResult {
  plugins: InstalledFrondPlugin[]
  invalid: Array<{ dir: string; reason: string }>
  rootDir: string
}