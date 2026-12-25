import { describe, expect, it } from 'vitest'
import { parseSceneRanges } from '../VideoSceneService'

describe('D-15 镜头切分', () => {
  it('解析 pts_time，补 0 与结尾', () => {
    const out = parseSceneRanges('frame=1 pts_time:3.200\nframe=2 pts_time:7.000\n', 10000)
    expect(out).toEqual([
      { startMs: 0, endMs: 3200 },
      { startMs: 3200, endMs: 7000 },
      { startMs: 7000, endMs: 10000 }
    ])
  })

  it('小于最小间隔的切点被去抖，超时长的切点忽略', () => {
    const out = parseSceneRanges(
      'pts_time:0.4\npts_time:1.0\npts_time:1.5\npts_time:2.4\npts_time:12.0',
      10000
    )
    expect(out.map((s) => s.startMs)).toEqual([0, 1000, 2400])
  })

  it('最多保留 max 个镜头', () => {
    const text = Array.from({ length: 10 }, (_, i) => `pts_time:${i + 1}.000`).join('\n')
    expect(parseSceneRanges(text, 20000, { max: 4 })).toHaveLength(4)
  })

  it('无切点时整段一个镜头；时长未知时按最后切点兜底', () => {
    expect(parseSceneRanges('', 5000)).toEqual([{ startMs: 0, endMs: 5000 }])
    expect(parseSceneRanges('', 0)).toEqual([{ startMs: 0, endMs: 1000 }])
  })
})
