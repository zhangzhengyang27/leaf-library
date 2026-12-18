/**
 * Leaf 工具箱 · 目录与分类
 *
 * 工具页内所有能力都从这里注册：左栏导航、搜索、深链接（/tools?tool=...）
 * 与面板挂载共用同一份定义，避免入口和实际面板各维护一份清单。
 */
export type ToolCategoryId =
  'organize' | 'image' | 'media' | 'capture' | 'intelligence' | 'system' | 'developer'

export type ToolId =
  | 'duplicates'
  | 'actions'
  | 'batch-organize'
  | 'transform'
  | 'tags'
  | 'health'
  | 'history'
  | 'task-center'
  | 'batch-rename'
  | 'convert'
  | 'export'
  | 'metadata'
  | 'backup'
  | 'image-compress'
  | 'image-resize'
  | 'privacy-clean'
  | 'video-compress'
  | 'audio-convert'
  | 'extract-audio'
  | 'extract-frame'
  | 'video-to-gif'
  | 'screenshot'
  | 'bookmark'
  | 'clip'
  | 'autoimport'
  | 'eagle'
  | 'ai'
  | 'plugins'
  | 'stats'
  | 'migration'
  | 'developer'
  | 'scripts'

export interface ToolCategory {
  id: ToolCategoryId
  label: string
  description: string
}

export interface ToolDefinition {
  id: ToolId
  name: string
  description: string
  category: ToolCategoryId
  icon: string
  keywords: string[]
  /** 复用偏好设置页签时指定页签 id；为空则使用工具页专属面板 */
  settingsTab?: string
}

export const TOOL_CATEGORIES: ToolCategory[] = [
  { id: 'organize', label: '整理与维护', description: '查重、体检、批量处理与备份' },
  { id: 'image', label: '图片处理', description: '压缩、调尺寸与隐私元数据清理' },
  { id: 'media', label: '音视频处理', description: '视频压缩、音频转码、截帧与 GIF' },
  { id: 'capture', label: '采集与集成', description: '截图、书签、剪藏与自动导入' },
  { id: 'intelligence', label: '智能与扩展', description: 'AI 模型、任务与插件' },
  { id: 'system', label: '数据与系统', description: '统计、迁移与操作历史' },
  { id: 'developer', label: '诊断与开发', description: '性能日志、开发脚本与维护文档' }
]

export const TOOLS: ToolDefinition[] = [
  // ── 整理与维护 ──
  {
    id: 'duplicates',
    name: '相似查重',
    description: '按感知哈希或 MD5 扫描全库，分组处理相似/相同文件',
    category: 'organize',
    icon: 'ic-search-by-image',
    keywords: ['查重', '重复', '相似', 'phash', 'md5', 'duplicate']
  },
  {
    id: 'actions',
    name: '动作宏',
    description: '把重命名、打标签、评分、转 WebP 与 AI 处理串成流水线，对选中素材一键执行',
    category: 'organize',
    icon: 'ic-toolbar-action',
    keywords: ['动作', '宏', '流水线', '批量', '自动化', 'action', 'macro']
  },
  {
    id: 'batch-organize',
    name: '批量整理',
    description: '对当前选中素材批量设置评分、收藏状态与追加标签',
    category: 'organize',
    icon: 'ic-filter-add',
    keywords: ['批量', '整理', '评分', '收藏', '标签', 'tag', 'rating', 'favorite']
  },
  {
    id: 'transform',
    name: '批量旋转与翻转',
    description: '对当前选中图片批量旋转 90°/180°/270° 或水平/垂直翻转',
    category: 'organize',
    icon: 'ic-toolbar-rotate',
    keywords: ['旋转', '翻转', '镜像', '方向', 'rotate', 'flip', 'transform']
  },
  {
    id: 'tags',
    name: '标签管理',
    description: '管理标签群组、合并标签、常用标签与星标，支持批量整理',
    category: 'organize',
    icon: 'ic-tags',
    keywords: ['标签', '群组', '合并', '常用', 'tag', 'tags']
  },
  {
    id: 'health',
    name: '库体检与存储分析',
    description: '检查断链、缩略图、向量与数据库健康度，分析空间占用',
    category: 'organize',
    icon: 'ic-modal-status-warning',
    keywords: ['体检', '健康', '存储', '断链', '缓存', '数据库', 'health']
  },
  {
    id: 'batch-rename',
    name: '批量重命名',
    description: '按模板、序号或正则替换批量重命名已选素材',
    category: 'organize',
    icon: 'ic-manage-device-edit',
    keywords: ['重命名', '改名', '批量', 'rename', '正则']
  },
  {
    id: 'convert',
    name: '格式转换',
    description: '把已选图片批量转换为 WebP / PNG / JPG / AVIF',
    category: 'organize',
    icon: 'ic-plugin-type-converter',
    keywords: ['转换', 'webp', 'png', 'jpg', 'avif', '压缩', 'convert']
  },
  {
    id: 'export',
    name: '导出与预设',
    description: '原图 / Web 压缩 / 交付包 / 分享画廊四种预设导出',
    category: 'organize',
    icon: 'ic-inspector-export',
    keywords: ['导出', '分享', '画廊', '交付包', 'export']
  },
  {
    id: 'metadata',
    name: '元数据清单',
    description: '导出 / 导入 CSV、JSON 清单，回填评分、收藏、描述与标签',
    category: 'organize',
    icon: 'ic-file-spreadsheet',
    keywords: ['元数据', 'csv', 'json', '清单', '回填', 'metadata']
  },
  {
    id: 'backup',
    name: '备份与恢复',
    description: '自动备份、数据库导出导入、库快照与恢复出厂',
    category: 'organize',
    icon: 'ic-file-archive',
    keywords: ['备份', '恢复', '快照', '数据库', 'backup']
  },

  // ── 图片处理 ──
  {
    id: 'image-compress',
    name: '图片压缩',
    description: '批量压缩选中图片，可转 WebP / AVIF / JPG 并限制最长边，产物入库为新素材',
    category: 'image',
    icon: 'ic-plugin-type-image',
    keywords: ['图片', '压缩', 'webp', 'avif', '质量', 'sharp', 'compress', 'image']
  },
  {
    id: 'image-resize',
    name: '图片尺寸调整',
    description: '按最长边或百分比批量缩放图片尺寸，保持宽高比与原格式',
    category: 'image',
    icon: 'ic-file-image',
    keywords: ['图片', '尺寸', '缩放', '分辨率', 'resize', 'scale']
  },
  {
    id: 'privacy-clean',
    name: '隐私与元数据清理',
    description: '清除图片 EXIF / GPS 等信息，或无损重封装音视频丢弃容器元数据与章节',
    category: 'image',
    icon: 'ic-lock',
    keywords: ['隐私', 'exif', 'gps', '元数据', 'metadata', '清理', '脱敏', 'privacy']
  },

  // ── 音视频处理 ──
  {
    id: 'video-compress',
    name: '视频压缩',
    description: '用 FFmpeg 将选中视频重编码为 H.264 / H.265 / VP9，可调 CRF 与最大高度',
    category: 'media',
    icon: 'ic_video',
    keywords: ['视频', '压缩', 'ffmpeg', 'h264', 'h265', 'vp9', 'crf', 'video', 'compress']
  },
  {
    id: 'audio-convert',
    name: '音频转码',
    description: '将选中音频在 MP3 / M4A / FLAC / WAV / OGG 之间互转，可调码率',
    category: 'media',
    icon: 'ic-file-audio',
    keywords: ['音频', '转码', 'mp3', 'flac', 'wav', 'ogg', 'm4a', 'audio', 'convert']
  },
  {
    id: 'extract-audio',
    name: '视频提取音频',
    description: '从选中视频提取音轨并输出 MP3 / M4A / WAV 音频素材',
    category: 'media',
    icon: 'ic-file-audio',
    keywords: ['提取', '音频', '音轨', '视频', 'mp3', 'extract', 'audio']
  },
  {
    id: 'extract-frame',
    name: '视频截帧',
    description: '在指定时间点从视频截取一帧，输出 PNG / JPG 图片素材',
    category: 'media',
    icon: 'ic-file-image',
    keywords: ['视频', '截帧', '封面', '截图', 'frame', 'thumbnail']
  },
  {
    id: 'video-to-gif',
    name: '视频转 GIF',
    description: '截取视频片段并转换为 GIF 动图，可调帧率、宽度与时长',
    category: 'media',
    icon: 'ic-file-video',
    keywords: ['视频', 'gif', '动图', '转换', 'ffmpeg']
  },

  // ── 采集与集成 ──
  {
    id: 'screenshot',
    name: '截图设置',
    description: '配置截图快捷键、输出格式、保存目录与自动标签',
    category: 'capture',
    icon: 'ic_camera',
    keywords: ['截图', '截屏', 'screenshot', '快捷键'],
    settingsTab: 'screenshot'
  },
  {
    id: 'bookmark',
    name: '书签收藏',
    description: '收藏网页并截取封面，支持批量导入网址',
    category: 'capture',
    icon: 'ic-bookmark',
    keywords: ['书签', '网址', '网页', '收藏', 'bookmark']
  },
  {
    id: 'clip',
    name: '剪藏与 MCP',
    description: '管理浏览器剪藏服务、最小权限 Token 与 MCP 接入',
    category: 'capture',
    icon: 'ic-link',
    keywords: ['剪藏', 'mcp', 'token', 'chrome', '扩展', 'clip'],
    settingsTab: 'clip'
  },
  {
    id: 'autoimport',
    name: '自动导入与剪贴板',
    description: '监听文件夹与系统剪贴板，自动导入新素材',
    category: 'capture',
    icon: 'ic_refresh',
    keywords: ['自动导入', '监听', '文件夹', '剪贴板', 'autoimport'],
    settingsTab: 'autoimport'
  },
  {
    id: 'eagle',
    name: 'Eagle 迁移',
    description: '导入 Eagle 库 / eaglepack，或导出 eaglepack 给其他库',
    category: 'capture',
    icon: 'ic-plugin-list-download',
    keywords: ['eagle', 'eaglepack', '迁移', '导入', '导出']
  },

  // ── 智能与扩展 ──
  {
    id: 'ai',
    name: 'AI 模型与任务',
    description: 'OCR、文档正文抽取、向量索引、文本与视觉模型配置',
    category: 'intelligence',
    icon: 'ic-ai',
    keywords: ['ai', '模型', 'ocr', '向量', '视觉', '打标', '任务'],
    settingsTab: 'ai'
  },
  {
    id: 'plugins',
    name: '插件中心',
    description: '查看已安装插件、打开插件管理面板与扩展目录设置',
    category: 'intelligence',
    icon: 'ic-toolbar-plugin',
    keywords: ['插件', 'plugin', '扩展', '中心'],
    settingsTab: 'plugins'
  },

  // ── 数据与系统 ──
  {
    id: 'stats',
    name: '统计面板',
    description: '素材总数、收藏、占用空间与类型/格式/大小/趋势分布',
    category: 'system',
    icon: 'ic-presentation',
    keywords: ['统计', '图表', '分布', 'stats']
  },
  {
    id: 'migration',
    name: '整库迁移',
    description: '把当前资源库迁移到 U 盘 / 移动硬盘并校验数据库',
    category: 'system',
    icon: 'ic-library-panel-merge',
    keywords: ['迁移', '移动硬盘', 'u 盘', 'migration']
  },
  {
    id: 'task-center',
    name: '任务中心',
    description: '统一查看媒体工具后台任务的排队、运行与历史，支持取消与失败重试',
    category: 'system',
    icon: 'ic_clock',
    keywords: ['任务', '队列', '后台', '进度', '历史', '重试', 'task', 'queue', 'job', 'retry']
  },
  {
    id: 'history',
    name: '操作历史',
    description: '查看批量操作记录，并撤销支持逆操作的条目',
    category: 'system',
    icon: 'ic_clock',
    keywords: ['历史', '撤销', '操作记录', 'history', 'undo']
  },

  // ── 诊断与开发 ──
  {
    id: 'developer',
    name: '性能与日志',
    description: '日志模式、诊断包、崩溃报告、运行性能与 FFmpeg 探测',
    category: 'developer',
    icon: 'ic-developer',
    keywords: ['性能', '日志', '诊断', '崩溃', 'ffmpeg', 'developer'],
    settingsTab: 'developer'
  },
  {
    id: 'scripts',
    name: '开发脚本与文档',
    description: '仓库 scripts/ 校验、夹具、构建与诊断脚本速查',
    category: 'developer',
    icon: 'ic-file-terminal',
    keywords: ['脚本', 'scripts', '开发', '文档', 'ci', '校验']
  }
]

const TOOL_MAP = new Map<ToolId, ToolDefinition>(TOOLS.map((tool) => [tool.id, tool]))

export function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && TOOL_MAP.has(value as ToolId)
}

/** 解析深链接 query 里的 tool；未知值回退到第一个工具 */
export function resolveToolQuery(value: unknown): ToolId {
  return isToolId(value) ? value : TOOLS[0].id
}

export function getToolById(id: ToolId): ToolDefinition {
  return TOOL_MAP.get(id) ?? TOOLS[0]
}

export function getCategoryById(id: ToolCategoryId): ToolCategory {
  return TOOL_CATEGORIES.find((c) => c.id === id) ?? TOOL_CATEGORIES[0]
}
