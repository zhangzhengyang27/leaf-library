/** 启动器根搜索 · 脚本命令条目投影与搜索文本 */
export interface ScriptCommandSummary {
  id: string
  name: string
  description: string
  mtimeMs: number
}

export function scriptCommandKey(id: string): string {
  return `script:${id}`
}

export function scriptCommandSearchText(s: ScriptCommandSummary): string {
  return `${s.name} ${s.description} ${s.id} 脚本`
}
