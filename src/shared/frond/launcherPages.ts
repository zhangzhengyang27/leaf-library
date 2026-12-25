/**
 * 启动器内联页注册表（对齐 Frond 25 个第一方页面）。
 * `ready` 为已在 Leaf 落地或可直接联动的页面；其余页面给出明确的阶段标注与入口，
 * 保证“可打开、不白屏”，待对应 Phase 补齐实现后把 phase 改为 ready。
 */
export type LauncherPagePhase = 'ready' | 'phase3' | 'phase4' | 'phase5'

export interface LauncherPageDef {
  id: string
  title: string
  hint: string
  phase: LauncherPagePhase
  route?: string
}

export const LAUNCHER_PAGES: LauncherPageDef[] = [
  {
    id: 'focus',
    title: '专注 / 番茄钟',
    hint: '计时、任务与今日统计',
    phase: 'ready',
    route: '/pomodoro'
  },
  {
    id: 'snippets',
    title: '代码片段',
    hint: '快速搜索并复制片段',
    phase: 'ready',
    route: '/snippets'
  },
  {
    id: 'clipboard',
    title: '剪贴板历史',
    hint: '加密文本/图片历史 · OCR/二维码 · 粘贴直达',
    phase: 'ready'
  },
  {
    id: 'files',
    title: '文件搜索',
    hint: '本地目录索引与文件名模糊搜索',
    phase: 'ready',
    route: '/photos'
  },
  {
    id: 'settings',
    title: '偏好设置',
    hint: '主题 / 剪贴板历史 / 失焦收起快速开关',
    phase: 'ready',
    route: '/settings'
  },
  {
    id: 'ai',
    title: 'AI 对话',
    hint: '复用 Leaf 文本 AI 配置的单轮问答',
    phase: 'ready',
    route: '/settings'
  },
  {
    id: 'schedule',
    title: '日程',
    hint: '未来 7 天日历事件、会议链接与提醒',
    phase: 'ready',
    route: '/calendar'
  },
  { id: 'notes', title: '笔记', hint: '最近笔记', phase: 'ready', route: '/notes' },
  { id: 'reminders', title: '提醒', hint: '未完成提醒', phase: 'ready', route: '/reminders' },
  {
    id: 'shots',
    title: '截图索引',
    hint: '检索历史截图（文件名；OCR 文本待接入）',
    phase: 'ready',
    route: '/photos'
  },
  {
    id: 'form',
    title: '表单',
    hint: '胶囊内新建片段、提醒、笔记、日程与快捷链接',
    phase: 'ready'
  },
  { id: 'plugins', title: '启动器插件', hint: '内置工具插件清单', phase: 'ready' },
  { id: 'browser-tabs', title: '浏览器标签页', hint: '跨浏览器标签页切换', phase: 'ready' },
  { id: 'window-switcher', title: '窗口切换', hint: '已打开窗口检索与激活', phase: 'ready' },
  { id: 'kill-process', title: '进程管理', hint: '按资源占用结束进程', phase: 'ready' },
  { id: 'menu-bar', title: '菜单栏搜索', hint: '查找应用菜单项', phase: 'ready' },
  { id: 'trash', title: '回收站', hint: '系统回收站与恢复', phase: 'ready' },
  { id: 'dictionary', title: '词典', hint: '英文单词在线释义查询', phase: 'ready' },
  { id: 'emoji', title: 'Emoji 选择', hint: '搜索并复制 Emoji', phase: 'ready' },
  { id: 'system-info', title: '系统信息', hint: '平台、应用域数据库与运行信息', phase: 'ready' },
  {
    id: 'focus-stats',
    title: '专注统计',
    hint: '今日 / 本周专注统计',
    phase: 'ready',
    route: '/pomodoro'
  },
  {
    id: 'mcp-call',
    title: 'MCP 工具调用',
    hint: '调用已缓存的外部 MCP 服务器工具',
    phase: 'ready',
    route: '/settings?tab=mcp'
  },
  {
    id: 'calendar',
    title: '日历',
    hint: '月视图、提醒完成与本地/系统日程',
    phase: 'ready',
    route: '/calendar'
  },
  {
    id: 'quicklink',
    title: '快捷链接',
    hint: '带参数 URL 模板，输入关键词后直接打开',
    phase: 'ready'
  },
  {
    id: 'capsule',
    title: '胶囊外观',
    hint: '启动器唤起、收起与托盘行为',
    phase: 'ready',
    route: '/settings'
  }
]

export const LAUNCHER_PAGE_LABELS: Record<LauncherPagePhase, string> = {
  ready: '可用',
  phase3: 'Phase 3 规划中',
  phase4: 'Phase 4 规划中',
  phase5: 'Phase 5 规划中'
}
