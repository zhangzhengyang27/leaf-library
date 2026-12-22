/**
 * 启动器模块命令定义（启动器根搜索与设置页「命令别名」共用）。
 */
export interface LauncherModuleCommand {
  id: string
  label: string
  hint: string
  route?: string
  action?: 'copyLatestShot'
}

/** 命令别名/使用统计使用的稳定 key */
export function moduleCommandKey(id: string): string {
  return `cmd:${id}`
}

export function launcherPageKey(id: string): string {
  return `page:${id}`
}

export const LAUNCHER_MODULE_COMMANDS: LauncherModuleCommand[] = [
  { id: 'photos', label: '打开素材库', hint: '主窗口 /photos', route: '/photos' },
  { id: 'snippets', label: '代码片段', hint: '片段管理', route: '/snippets' },
  { id: 'pomodoro', label: '番茄钟', hint: '专注计时与任务', route: '/pomodoro' },
  { id: 'notes', label: '笔记', hint: '笔记与文件夹', route: '/notes' },
  { id: 'reminders', label: '提醒', hint: '待办提醒', route: '/reminders' },
  { id: 'calendar', label: '日历', hint: '月视图与日程', route: '/calendar' },
  { id: 'tools', label: '工具箱', hint: '素材处理工具', route: '/tools' },
  { id: 'tags', label: '标签管理', hint: '素材标签', route: '/tags' },
  { id: 'stats', label: '统计面板', hint: '素材库统计', route: '/stats' },
  {
    id: 'copy-latest-shot',
    label: '复制最近截图',
    hint: '把最新截图写入剪贴板，随后可直接粘贴',
    action: 'copyLatestShot'
  },
  { id: 'settings', label: '偏好设置', hint: '设置', route: '/settings' }
]
