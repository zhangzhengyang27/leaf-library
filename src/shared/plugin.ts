/**
 * 插件中心共享类型（D-025）：主进程 PluginService 与渲染层注册表/面板共用一份。
 * 布局字段向 Eagle 生态命名对齐；运行 API 是 Leaf 沙箱桥（不兼容 Eagle 插件本体）。
 */
export type PluginCategory = 'inspector' | 'format' | 'window' | 'development'

export interface PluginManifest {
  id: string
  name: string
  version: string
  category: PluginCategory
  /** 相对插件目录的入口 HTML（如 index.html） */
  entry: string
  /**
   * I-08 / M-07：运行时真正执行的权限。
   * - read:selection：接收选中素材的完整摘要（标签/备注/相机等）
   * - read:file：接收格式预览的文本内容
   * - read:library：通过 leaf.api 读取标签/文件夹/库统计
   * - write:tags：通过 leaf.api 给当前选中素材加/移标签
   * - network：允许沙箱向 https: 发请求（CSP connect-src 放行；默认完全封网）
   * 未声明时只传 id/文件名/类型/缩略图等最小字段。
   */
  permissions?: PluginPermission[]
  /** 描述（中心详情页展示） */
  description?: string
  /** format 类插件声明的扩展名（不含点，小写），如 ['txt','md'] */
  formats?: string[]
}

export const PLUGIN_PERMISSIONS = [
  'read:selection',
  'read:file',
  'read:library',
  'write:tags',
  'network'
] as const
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number]

export function isPluginPermission(v: unknown): v is PluginPermission {
  return typeof v === 'string' && (PLUGIN_PERMISSIONS as readonly string[]).includes(v)
}

export interface InstalledPlugin extends PluginManifest {
  dir: string
  /** 安装件已归一化为数组（parseManifest 落盘语义），类型上必填 */
  formats: string[]
}

/** 中心面板视图：安装件 + 启停状态 + 来源 */
export interface ManagedPlugin extends InstalledPlugin {
  enabled: boolean
  /** builtin = 内置插件的 userData 复制件；imported = .leafplugin 导入件；dev = 开发者目录 */
  source: 'builtin' | 'imported' | 'dev'
}
