import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/** AppleScript 字符串字面量转义：用户输入不许当代码拼进脚本（无 shell，但脚本层仍可注入） */
function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/**
 * 片段动态参数输入框（{{param}}）：macOS 使用 osascript display dialog。
 * 取消或非 macOS 环境返回 null，调用方放弃整次展开。
 */
export async function showInputBox(opts: {
  title: string
  message: string
  default?: string
}): Promise<string | null> {
  if (process.platform !== 'darwin') return null
  const script =
    `display dialog ${quote(opts.message)} default answer ${quote(opts.default ?? '')} ` +
    `with title ${quote(opts.title)} buttons {"取消", "确定"} default button "确定"`
  try {
    const { stdout } = await execFileAsync('osascript', ['-e', script])
    const match = stdout.match(/text returned:(.*)/)
    if (match) return match[1]!.replace(/\n$/, '')
    return ''
  } catch {
    // 用户取消时 osascript 返回非零退出码
    return null
  }
}
