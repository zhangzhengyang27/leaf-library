/**
 * 偏好设置项索引：左侧搜索框除页签外，还能直接命中具体设置项并跳到对应页签/锚点。
 * 纯数据 + 纯函数，便于单测覆盖；新增设置项时在此登记标题与同义词。
 */
export interface SettingsItemEntry {
  id: string
  /** 展示标题（中文） */
  title: string
  /** 所属页签 id（与 useSettingsNav.NAV 一致） */
  tab: string
  /** 可选的页内锚点 id（组件里对应元素需带同一 id） */
  anchor?: string
  /** 同义词/英文词，提升搜索命中率 */
  keywords: string[]
}

export const SETTINGS_ITEM_INDEX: readonly SettingsItemEntry[] = [
  {
    id: 'general.theme',
    title: '主题与外观',
    tab: 'general',
    keywords: ['主题', '外观', '深色', '浅色', '暗色', 'theme']
  },
  {
    id: 'general.language',
    title: '界面语言',
    tab: 'general',
    keywords: ['语言', 'locale', 'i18n', '中文', 'english', '日本語']
  },
  {
    id: 'general.color-profile',
    title: '色彩管理',
    tab: 'general',
    keywords: ['色彩管理', '色彩空间', '色域', 'srgb', 'display p3', 'p3', 'color profile']
  },
  {
    id: 'general.onboarding',
    title: '重新播放欢迎引导',
    tab: 'general',
    keywords: ['欢迎引导', '新手引导', 'onboarding', '入门', '重新播放']
  },
  {
    id: 'general.proxy',
    title: '网络代理设置',
    tab: 'general',
    keywords: ['代理', 'proxy', '网络', 'socks5', 'http', '直连', '系统代理']
  },
  {
    id: 'general.backup',
    title: '自动备份与恢复',
    tab: 'general',
    anchor: 'settings-backup',
    keywords: ['备份', '自动备份', '恢复', '快照', 'backup']
  },
  {
    id: 'sidebar.visibility',
    title: '左栏显示项',
    tab: 'sidebar',
    keywords: ['左栏', '侧栏', '侧边栏', '显示项', '智能文件夹', 'sidebar']
  },
  {
    id: 'control.double-click',
    title: '双击与滚轮操控',
    tab: 'control',
    keywords: ['操控', '双击', '单击', '滚轮', '缩放']
  },
  {
    id: 'control.hover-enlarge',
    title: '鼠标悬停放大',
    tab: 'control',
    keywords: ['悬停放大', '悬停预览', '放大镜', 'hover', 'Z 键', '鼠标']
  },
  {
    id: 'shortcuts.global',
    title: '全局快捷键',
    tab: 'shortcuts',
    keywords: ['快捷键', '键盘', 'hotkey', '全局']
  },
  {
    id: 'screenshot.config',
    title: '截图设置',
    tab: 'screenshot',
    keywords: ['截图', '截屏', '屏幕', 'screenshot']
  },
  {
    id: 'notification.config',
    title: '通知与声音',
    tab: 'notification',
    keywords: ['通知', '提醒', '声音', 'notification']
  },
  {
    id: 'notification.sound',
    title: '通知音效（删除素材 / 删除文件夹 / 截图 / 扩展收藏）',
    tab: 'notification',
    keywords: ['音效', '提示音', '声音', '删除素材', '删除文件夹', '截图', '扩展收藏', 'sound']
  },
  {
    id: 'privacy.lock',
    title: '密码锁',
    tab: 'privacy',
    keywords: ['密码', '锁', '锁定', '密码保护']
  },
  {
    id: 'privacy.encryption',
    title: '数据库加密状态',
    tab: 'privacy',
    keywords: ['加密', '数据库', 'sqlcipher', 'bitlocker', 'filevault']
  },
  {
    id: 'privacy.diagnostics',
    title: '上报与诊断',
    tab: 'privacy',
    keywords: ['日志', '日志模式', '上报', '遥测', '崩溃', '崩溃报告', '诊断', 'telemetry']
  },
  {
    id: 'privacy.search-alias',
    title: '搜索别名与纠错',
    tab: 'privacy',
    keywords: ['拼音', '繁简', '同义词', '拼写纠错', '搜索别名']
  },
  {
    id: 'privacy.search-analytics',
    title: '本地搜索质量记录',
    tab: 'privacy',
    keywords: ['搜索质量', '搜索记录', '统计', '隐私']
  },
  {
    id: 'autoimport.watch',
    title: '监控文件夹与自动导入',
    tab: 'autoimport',
    keywords: ['导入', '监控文件夹', '自动导入', 'watch']
  },
  {
    id: 'autoimport.metadata-keywords',
    title: '读取元数据关键字为标签',
    tab: 'autoimport',
    keywords: ['元数据', 'IPTC', 'XMP', '关键字', '关键词', '标签', 'keywords', 'subject']
  },
  {
    id: 'ai.provider',
    title: 'AI 模型与 Provider',
    tab: 'ai',
    keywords: ['ai', '模型', 'api key', 'deepseek', '本地模型', '向量', '摘要', '内容识别']
  },
  {
    id: 'mcp.local-server',
    title: '本地 MCP 服务端与令牌',
    tab: 'mcp',
    keywords: ['mcp', '服务端', '令牌', 'token', '权限', '鉴权', '剪藏', 'localhost']
  },
  {
    id: 'mcp.external-client',
    title: '外部 MCP 客户端与审批策略',
    tab: 'mcp',
    keywords: ['mcp', '客户端', '外部工具', 'stdio', 'http', '审批', '工具策略', 'claude']
  },
  {
    id: 'plugins.manage',
    title: '插件管理',
    tab: 'plugins',
    keywords: ['插件', '扩展', 'plugin', '安装', '启用']
  },
  {
    id: 'frond.launcher',
    title: '胶囊启动器与热键',
    tab: 'frond',
    keywords: ['效率', '模块', '启动器', '胶囊', 'frond', '热键', '失焦']
  },
  {
    id: 'frond.quick-links',
    title: '快捷链接',
    tab: 'frond',
    keywords: ['快捷链接', 'quicklink', '链接', '书签']
  },
  {
    id: 'frond.automation',
    title: '自动化与脚本命令',
    tab: 'frond',
    keywords: ['自动化', '定时任务', '脚本', 'script', 'cron']
  },
  {
    id: 'frond.expansion',
    title: '文本扩展与 Hyper Key',
    tab: 'frond',
    keywords: ['文本扩展', '片段', 'snippet', 'hyper key', '效率']
  },
  {
    id: 'clip.service',
    title: '剪藏服务与浏览器扩展',
    tab: 'clip',
    keywords: ['剪藏', '浏览器', 'chrome', 'edge', '扩展', 'clip']
  },
  {
    id: 'developer.diagnostics',
    title: '开发者诊断与性能',
    tab: 'developer',
    keywords: ['开发者', '诊断', '性能', '内存', 'ffmpeg', 'devtools', '数据目录']
  }
]

/** 搜索设置项：匹配标题或关键词（大小写不敏感），空查询返回空数组。 */
export function searchSettingsItems(
  query: string,
  index: readonly SettingsItemEntry[] = SETTINGS_ITEM_INDEX
): SettingsItemEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return index.filter((item) => [item.title, ...item.keywords].join(' ').toLowerCase().includes(q))
}
