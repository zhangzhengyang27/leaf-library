/**
 * 插件中心 · 分类目录与行模型（从 PluginCenterModal.vue 拆出）。
 */
import type { PluginCategory } from '@renderer/types/plugin'

// ─────────────────────────────────────────────────────────────
// 分类（Eagle slugs 全量 + Leaf 类别映射）
// ─────────────────────────────────────────────────────────────

/** Eagle 分类侧栏条目（名称照 Eagle 中文语序；图标 = ic-plugin-type-{slug}） */
const CATEGORIES = [
  { slug: 'all', name: '全部', icon: 'ic-plugin-type-all' },
  { slug: 'ai-tools', name: 'AI 工具', icon: 'ic-plugin-type-ai-tools' },
  { slug: 'image', name: '图像', icon: 'ic-plugin-type-image' },
  { slug: 'productivity', name: '效率', icon: 'ic-plugin-type-productivity' },
  { slug: 'converter', name: '转换器', icon: 'ic-plugin-type-converter' },
  { slug: 'format', name: '格式', icon: 'ic-plugin-type-format' },
  { slug: 'video', name: '视频', icon: 'ic-plugin-type-video' },
  { slug: 'inspector', name: '检查器', icon: 'ic-plugin-type-inspector' },
  { slug: 'others', name: '其他', icon: 'ic-plugin-type-others' },
  { slug: 'update', name: '待更新', icon: 'ic-plugin-type-update' }
] as const

type CategorySlug = (typeof CATEGORIES)[number]['slug']

/** Leaf 插件类别 → Eagle 分类 slug（window≈效率、development 归入其他） */
const LEAF_TO_EAGLE_SLUG: Record<PluginCategory, Exclude<CategorySlug, 'all' | 'update'>> = {
  inspector: 'inspector',
  format: 'format',
  window: 'productivity',
  development: 'others'
}

function slugOf(category: PluginCategory): Exclude<CategorySlug, 'all' | 'update'> {
  return LEAF_TO_EAGLE_SLUG[category]
}

/** Eagle 分类图标名（列表 logo 占位 / props 分类行复用） */
function catIconOf(category: PluginCategory): string {
  return `ic-plugin-type-${slugOf(category)}`
}

// ─────────────────────────────────────────────────────────────
// 数据装配：安装件（registry 全量含禁用）+ 未安装内置项
// ─────────────────────────────────────────────────────────────

/** 中心面板统一行模型（安装件与未安装内置项归一） */
interface RowItem {
  id: string
  name: string
  version: string
  description?: string
  category: PluginCategory
  installed: boolean
  enabled: boolean
  source: 'builtin' | 'imported' | 'dev' | 'registry'
  permissions: string[]
  entry: string
  /** M-06：在线目录条目的下载地址与哈希 */
  url?: string
  sha256?: string
}

interface RegistryRow {
  id: string
  name: string
  version: string
  url: string
  sha256?: string
  description?: string
  category?: PluginCategory
  permissions?: string[]
}
export { CATEGORIES, LEAF_TO_EAGLE_SLUG, slugOf, catIconOf }
export type { CategorySlug, RowItem, RegistryRow }
