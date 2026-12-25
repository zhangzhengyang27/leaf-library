/**
 * 启动器根搜索 · 插件命令条目投影
 *
 * 把已启用启动器插件的清单 commands 摊平为可搜索条目（停用插件不产出）；
 * 无 commands 的插件退化为「打开插件」单条，避免在根搜索里不可见。
 */
import type { InstalledFrondPlugin } from './wire/plugins'

export interface PluginCommandEntry {
  key: string
  pluginId: string
  pluginName: string
  code: string | null
  title: string
  description: string
}

export function buildPluginCommandEntries(
  plugins: readonly InstalledFrondPlugin[]
): PluginCommandEntry[] {
  return plugins
    .filter((p) => p.enabled)
    .flatMap((p): PluginCommandEntry[] => {
      if (p.commands.length === 0) {
        return [
          {
            key: `${p.id}:`,
            pluginId: p.id,
            pluginName: p.name,
            code: null,
            title: p.name,
            description: p.description
          }
        ]
      }
      return p.commands.map((c) => ({
        key: `${p.id}:${c.code}`,
        pluginId: p.id,
        pluginName: p.name,
        code: c.code,
        title: c.title || p.name,
        description: c.description ?? p.description
      }))
    })
}
