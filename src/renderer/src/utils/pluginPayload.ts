import type { PluginPermission } from '@shared/plugin'

/**
 * I-08：按 manifest 权限裁剪注入插件的 payload。
 *
 * - 未声明 read:selection：只给 id/文件名/类型/尺寸/缩略图，标签、备注、相机、
 *   GPS 等一律不出沙箱。
 * - 未声明 read:file：删掉格式预览的正文（text/content/textPreview 等）。
 *
 * 这是最后一道运行时闸；安装时 PluginService 已拒绝未知权限。
 */
const SAFE_KEYS = new Set([
  'id',
  'fileName',
  'kind',
  'ext',
  'width',
  'height',
  'fileSize',
  'thumbUrl',
  'bigThumbUrl'
])

const FILE_KEYS = new Set(['text', 'content', 'textPreview', 'fileText', 'body', 'raw'])

export function describePluginPermissions(permissions: string[]): string {
  if (!permissions.length) return '不读取素材内容（仅文件名/类型/缩略图）'
  const labels: Record<string, string> = {
    'read:selection': '读取选中素材信息（标签/备注/相机/GPS）',
    'read:file': '读取格式预览的文件正文',
    'read:library': '通过 leaf.api 读取标签/文件夹/库统计',
    'write:tags': '通过 leaf.api 修改当前素材的标签',
    network: '允许向 https: 网络发起请求'
  }
  return permissions.map((p) => labels[p] ?? p).join('；')
}

export function filterPluginPayload(payload: unknown, permissions: string[]): unknown {
  if (payload === null || typeof payload !== 'object') return payload ?? null
  const perms = new Set<PluginPermission>(permissions as PluginPermission[])
  const out: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
    if (SAFE_KEYS.has(key)) out[key] = value
    else if (FILE_KEYS.has(key)) {
      if (perms.has('read:file')) out[key] = value
    } else if (perms.has('read:selection')) {
      out[key] = value
    }
  }
  return out
}
