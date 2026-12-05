import { describe, expect, it } from 'vitest'
import { socialPlatformOf } from '../socialPlatform'

describe('C-03 社媒链接识别', () => {
  it('识别 Instagram / X / 小红书', () => {
    expect(socialPlatformOf('https://www.instagram.com/p/abc/')?.label).toBe('Instagram')
    expect(socialPlatformOf('https://x.com/user/status/1')?.label).toBe('X')
    expect(socialPlatformOf('https://twitter.com/user/status/1')?.label).toBe('X')
    expect(socialPlatformOf('https://www.xiaohongshu.com/explore/abc')?.label).toBe('小红书')
    expect(socialPlatformOf('https://xhslink.com/a/abc')?.label).toBe('小红书')
  })

  it('普通站点与非 URL 返回 null', () => {
    expect(socialPlatformOf('https://example.com/a')).toBeNull()
    expect(socialPlatformOf('not a url')).toBeNull()
    // 防后缀伪装：notinstagram.com 不是 Instagram
    expect(socialPlatformOf('https://notinstagram.com/p/1')).toBeNull()
  })
})
