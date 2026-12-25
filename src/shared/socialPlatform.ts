/** C-03：社媒链接识别（纯函数，供书签导入打来源标签/补作者） */
export interface SocialPlatform {
  id: 'instagram' | 'x' | 'xiaohongshu' | 'douyin' | 'tiktok'
  label: string
}

const PLATFORMS: Array<{ id: SocialPlatform['id']; label: string; hosts: string[] }> = [
  { id: 'instagram', label: 'Instagram', hosts: ['instagram.com', 'instagr.am'] },
  { id: 'x', label: 'X', hosts: ['x.com', 'twitter.com'] },
  { id: 'xiaohongshu', label: '小红书', hosts: ['xiaohongshu.com', 'xhslink.com'] },
  { id: 'douyin', label: '抖音', hosts: ['douyin.com', 'iesdouyin.com'] },
  { id: 'tiktok', label: 'TikTok', hosts: ['tiktok.com'] }
]

export function socialPlatformOf(url: string): SocialPlatform | null {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
    const hit = PLATFORMS.find((p) => p.hosts.some((h) => host === h || host.endsWith(`.${h}`)))
    return hit ? { id: hit.id, label: hit.label } : null
  } catch {
    return null
  }
}
