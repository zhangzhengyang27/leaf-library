/**
 * 素材的展示语义（文件类型图标 / 类型标签 / 能力判定）。
 *
 * 单源放在 shared：渲染层卡片、详情检查器与右键菜单都从这里取口径，
 * 避免出现「详情页给 Markdown 显示音符」「右键给文本显示刷新缩略图」这类分叉。
 */
import {
  CODE_EXTENSIONS,
  OFFICE_DOC_EXTENSIONS,
  TEXT_EXTENSIONS,
  extensionOf,
  isTextFile
} from './assetTypes'

export type AssetVisualCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'font'
  | 'bookmark'
  | 'markdown'
  | 'text'
  | 'code'
  | 'config'
  | 'script'
  | 'archive'
  | 'spreadsheet'
  | 'presentation'
  | 'document'
  | 'pdf'
  | 'design'
  | 'executable'
  | 'shortcut'
  | 'unknown'

export interface AssetFileVisual {
  category: AssetVisualCategory
  /** AppIcon 图标名（必须存在于 assets/lucide-icons 或 eagle-icons） */
  icon: string
  /** 人类可读的类型标签（详情页预览与无障碍文案使用） */
  label: string
}

export interface AssetLike {
  kind: string
  fileName: string
}

const CATEGORY_VISUALS: Record<AssetVisualCategory, AssetFileVisual> = {
  image: { category: 'image', icon: 'ic-file-image', label: '图片' },
  video: { category: 'video', icon: 'ic-file-video', label: '视频' },
  audio: { category: 'audio', icon: 'ic-file-audio', label: '音频' },
  font: { category: 'font', icon: 'ic-file-type', label: '字体' },
  bookmark: { category: 'bookmark', icon: 'ic-bookmark', label: '书签' },
  markdown: { category: 'markdown', icon: 'ic-file-text', label: 'Markdown' },
  text: { category: 'text', icon: 'ic-file-text', label: '文本' },
  code: { category: 'code', icon: 'ic-file-code', label: '代码' },
  config: { category: 'config', icon: 'ic-file-cog', label: '配置' },
  script: { category: 'script', icon: 'ic-file-terminal', label: '脚本' },
  archive: { category: 'archive', icon: 'ic-file-archive', label: '归档' },
  spreadsheet: { category: 'spreadsheet', icon: 'ic-file-spreadsheet', label: '表格' },
  presentation: { category: 'presentation', icon: 'ic-presentation', label: '演示文稿' },
  document: { category: 'document', icon: 'ic-file-text', label: '文档' },
  pdf: { category: 'pdf', icon: 'ic-file-text', label: 'PDF' },
  design: { category: 'design', icon: 'ic-file-design', label: '设计稿' },
  executable: { category: 'executable', icon: 'ic-binary', label: '可执行文件' },
  shortcut: { category: 'shortcut', icon: 'ic-link', label: '快捷方式' },
  unknown: { category: 'unknown', icon: 'ic-file', label: '文件' }
}

const MARKDOWN_EXTS = new Set(['md', 'markdown'])
const SCRIPT_EXTS = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'psm1',
  'bat',
  'cmd',
  'vbs',
  'vbe'
])
const ARCHIVE_EXTS = new Set([
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'tbz2',
  'xz',
  'txz',
  'zst',
  'iso',
  'dmg'
])
const CONFIG_EXTS = new Set([
  'json',
  'jsonc',
  'yml',
  'yaml',
  'toml',
  'ini',
  'conf',
  'cfg',
  'env',
  'properties',
  'editorconfig',
  'dockerignore',
  'gitignore',
  'npmrc',
  'nvmrc',
  'babelrc',
  'eslintrc',
  'prettierrc'
])
const SPREADSHEET_EXTS = new Set(['csv', 'tsv', 'xls', 'xlsx', 'ods'])
const PRESENTATION_EXTS = new Set(['ppt', 'pptx', 'odp', 'key'])
const DOCUMENT_EXTS = new Set(['doc', 'docx', 'odt', 'rtf', 'epub'])
const EXECUTABLE_EXTS = new Set([
  'exe',
  'dll',
  'sys',
  'msi',
  'msp',
  'com',
  'ocx',
  'drv',
  'so',
  'dylib',
  'bin',
  'appimage',
  'deb',
  'rpm',
  'apk',
  'jar',
  'class'
])
const SHORTCUT_EXTS = new Set(['lnk', 'url', 'inetloc', 'webloc', 'desktop', 'alias'])
const CONFIG_FILE_NAMES = new Set([
  'dockerfile',
  'containerfile',
  'makefile',
  'justfile',
  'gemfile',
  'rakefile',
  'procfile',
  'brewfile',
  'vagrantfile'
])
/** 非位图「图片」kind：只能出缩略图，不能做位图动作，展示按扩展名细分为 PDF/设计稿。 */
const NON_BITMAP_IMAGE_EXTS = new Set(['pdf', 'ai', 'psd', 'psb', 'eps'])
const DESIGN_EXTS = new Set(['ai', 'psd', 'psb', 'eps'])

function designVisualFor(ext: string): AssetFileVisual {
  return { ...CATEGORY_VISUALS.design, label: ext.toUpperCase() }
}

function byExt(fileName: string): AssetFileVisual {
  const ext = extensionOf(fileName)
  const base = fileName.toLowerCase()
  if (ext === 'pdf') return CATEGORY_VISUALS.pdf
  if (DESIGN_EXTS.has(ext)) return designVisualFor(ext)
  if (base.startsWith('.env')) return CATEGORY_VISUALS.config
  if (MARKDOWN_EXTS.has(ext)) return CATEGORY_VISUALS.markdown
  if (SCRIPT_EXTS.has(ext)) return CATEGORY_VISUALS.script
  if (ARCHIVE_EXTS.has(ext)) return CATEGORY_VISUALS.archive
  if (SPREADSHEET_EXTS.has(ext)) return CATEGORY_VISUALS.spreadsheet
  if (PRESENTATION_EXTS.has(ext)) return CATEGORY_VISUALS.presentation
  if (DOCUMENT_EXTS.has(ext)) return CATEGORY_VISUALS.document
  if (CONFIG_EXTS.has(ext) || CONFIG_FILE_NAMES.has(base)) return CATEGORY_VISUALS.config
  if (CODE_EXTENSIONS.includes(ext)) return CATEGORY_VISUALS.code
  if (TEXT_EXTENSIONS.includes(ext)) return CATEGORY_VISUALS.text
  if (EXECUTABLE_EXTS.has(ext)) return CATEGORY_VISUALS.executable
  if (SHORTCUT_EXTS.has(ext)) return CATEGORY_VISUALS.shortcut
  return CATEGORY_VISUALS.unknown
}

/** 根据素材类型与扩展名给出统一的图标/标签口径。 */
export function getAssetFileVisual(asset: AssetLike): AssetFileVisual {
  switch (asset.kind) {
    case 'image': {
      // PDF/AI/PSD/PSB/EPS 虽以 image kind 入库，但展示口径按扩展名细分，避免都叫「图片」
      const ext = extensionOf(asset.fileName)
      return NON_BITMAP_IMAGE_EXTS.has(ext) ? byExt(asset.fileName) : CATEGORY_VISUALS.image
    }
    case 'video':
      return CATEGORY_VISUALS.video
    case 'audio':
      return CATEGORY_VISUALS.audio
    case 'font':
      return CATEGORY_VISUALS.font
    case 'bookmark':
      return CATEGORY_VISUALS.bookmark
    case 'text':
      return byExt(asset.fileName).category === 'unknown'
        ? CATEGORY_VISUALS.text
        : byExt(asset.fileName)
    default:
      return byExt(asset.fileName)
  }
}

/** 有缩略图可复用的素材（图片/视频）。 */
export function isThumbableAsset(asset: AssetLike): boolean {
  return asset.kind === 'image' || asset.kind === 'video'
}

/** 可重新抓取封面帧的素材（视频 / GIF）。 */
export function isAnimatedCoverAsset(asset: AssetLike): boolean {
  if (asset.kind === 'video') return true
  return extensionOf(asset.fileName) === 'gif'
}

/** 真正可做格式转换 / 壁纸 / 以图搜图等位图动作的图片。 */
export function isBitmapImageAsset(asset: AssetLike): boolean {
  return asset.kind === 'image' && !NON_BITMAP_IMAGE_EXTS.has(extensionOf(asset.fileName))
}

/** 文本 / 代码 / 配置 / Markdown 等可按文本打开的素材。 */
export function isTextualAsset(asset: AssetLike): boolean {
  if (asset.kind === 'text') return true
  return asset.kind === 'file' && isTextFile(asset.fileName)
}

/** 图片素材（含 PDF/AI/PSD 等以 image kind 入库的非位图）。 */
export function isImageAsset(asset: AssetLike): boolean {
  return asset.kind === 'image'
}

/** 视频素材。 */
export function isVideoAsset(asset: AssetLike): boolean {
  return asset.kind === 'video'
}

/** 音频素材。 */
export function isAudioAsset(asset: AssetLike): boolean {
  return asset.kind === 'audio'
}

/** 字体素材。 */
export function isFontAsset(asset: AssetLike): boolean {
  return asset.kind === 'font'
}

/** 书签展示标题：去掉扩展名、抓取时间戳和随机短哈希前缀（`<ts>_<hash>_<title>.png`）。 */
export function bookmarkTitleOf(fileName: string): string {
  const cleaned = fileName
    .replace(/\.(png|jpe?g|webp)$/i, '')
    .replace(/^\d+_/, '')
    .replace(/^[0-9a-f]{8}_/i, '')
  return cleaned || fileName
}

/** 书签素材。 */
export function isBookmarkAsset(asset: AssetLike): boolean {
  return asset.kind === 'bookmark'
}

/** Office 文档（与 OfficeDocPreview 同口径；PDF 走独立 PDF 预览，不算 Office）。 */
export function isOfficeDocAsset(asset: AssetLike): boolean {
  const ext = extensionOf(asset.fileName)
  return ext !== 'pdf' && OFFICE_DOC_EXTENSIONS.includes(ext)
}

export interface SelectionCapabilities {
  /** 所选全部是图片 kind（含 PDF/AI/PSD） */
  allImages: boolean
  /** 所选全部是可做位图动作的图片 */
  allBitmapImages: boolean
  /** 所选全部可刷新缩略图 / 重算色板（图片或视频） */
  allRefreshable: boolean
  /** 所选全部有缩略图（图片或视频） */
  allThumbable: boolean
  /** 所选全部是视频或 GIF */
  allVideoOrGif: boolean
  /** 所选全部是文本/代码类 */
  allTextual: boolean
  /** 所选全部是音频 / 字体 / 书签 / Office 文档 */
  allAudio: boolean
  allFonts: boolean
  allBookmarks: boolean
  allOfficeDocs: boolean
  /** 单选且该素材有缩略图 */
  singleThumbable: boolean
  /** 单选且是音频 / 字体 / 书签 / Office 文档 */
  singleAudio: boolean
  singleFont: boolean
  singleBookmark: boolean
  singleOfficeDoc: boolean
}

/** 多选统一按「全部满足」判定；空选择一律 false（不展示类型专属动作）。 */
export function selectionCapabilitiesOf(assets: readonly AssetLike[]): SelectionCapabilities {
  const every = (predicate: (asset: AssetLike) => boolean): boolean =>
    assets.length > 0 && assets.every(predicate)
  const single = (predicate: (asset: AssetLike) => boolean): boolean =>
    assets.length === 1 && predicate(assets[0])
  return {
    allImages: every((a) => a.kind === 'image'),
    allBitmapImages: every(isBitmapImageAsset),
    allRefreshable: every((a) => a.kind === 'image' || a.kind === 'video'),
    allThumbable: every(isThumbableAsset),
    allVideoOrGif: every(isAnimatedCoverAsset),
    allTextual: every(isTextualAsset),
    allAudio: every(isAudioAsset),
    allFonts: every(isFontAsset),
    allBookmarks: every(isBookmarkAsset),
    allOfficeDocs: every(isOfficeDocAsset),
    singleThumbable: single(isThumbableAsset),
    singleAudio: single(isAudioAsset),
    singleFont: single(isFontAsset),
    singleBookmark: single(isBookmarkAsset),
    singleOfficeDoc: single(isOfficeDocAsset)
  }
}
