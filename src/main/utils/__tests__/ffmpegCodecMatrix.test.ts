import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { getFfmpegPath } from '../ffmpeg'
import { parseRotationDegrees, probeMedia } from '../ffmpegProbe'

const execFileAsync = promisify(execFile)
const DIR = join(process.cwd(), 'e2e', 'fixtures', 'video-codecs')

/** 10 种编码 + HDR + 旋转，全部由 scripts/make-video-codec-fixtures.mjs 生成 */
const FILES = [
  'h264.mp4',
  'hevc.mp4',
  'vp8.webm',
  'vp9.webm',
  'av1.mkv',
  'mpeg4.avi',
  'mjpeg.avi',
  'anim.gif',
  'prores.mov',
  'wmv2.wmv',
  'hdr-hevc.mp4',
  'rotated.mp4'
]

function ffmpegStderr(args: string[]): Promise<string> {
  return execFileAsync(getFfmpegPath(), args, { timeout: 30_000, windowsHide: true }).then(
    (r) => r.stderr,
    (e: { stderr?: string }) => String(e.stderr ?? '')
  )
}

describe('F-08 视频编码矩阵', () => {
  it('12 个样本都在仓库里（随 make 脚本提交）', () => {
    for (const f of FILES) expect(existsSync(join(DIR, f)), f).toBe(true)
  })

  it.each(FILES)(
    '%s 能完整解码（-f null）且探到 2 秒/15fps',
    async (name) => {
      const file = join(DIR, name)
      await expect(
        execFileAsync(getFfmpegPath(), ['-v', 'error', '-i', file, '-f', 'null', '-'], {
          timeout: 30_000,
          windowsHide: true
        })
      ).resolves.toBeTruthy()
      const probe = await probeMedia(file)
      expect(probe.durationMs).toBeGreaterThan(1500)
      expect(probe.durationMs).toBeLessThan(2600)
      expect(probe.fps).toBeGreaterThan(9)
      expect(probe.fps).toBeLessThan(20)
    },
    60_000
  )

  it('HDR 样本保留 BT.2020/PQ 标记（不是按 SDR 猜）', async () => {
    const err = await ffmpegStderr(['-hide_banner', '-i', join(DIR, 'hdr-hevc.mp4')])
    expect(err).toMatch(/smpte2084/i)
    expect(err).toMatch(/bt2020/i)
  })

  it('旋转样本是竖屏（抽帧 240×320），不被当成横屏拉伸', async () => {
    const { stdout } = await execFileAsync(
      getFfmpegPath(),
      [
        '-v',
        'error',
        '-i',
        join(DIR, 'rotated.mp4'),
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'gray',
        '-'
      ],
      { timeout: 30_000, windowsHide: true, encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 }
    )
    expect(stdout.length).toBe(240 * 320)
  }, 60_000)

  it('display matrix 解析：老 rotate 与新 rotation 两种打印都认', () => {
    expect(parseRotationDegrees('    rotate          : 90')).toBe(90)
    expect(parseRotationDegrees('displaymatrix: rotation of -90.00 degrees')).toBe(270)
    expect(parseRotationDegrees('displaymatrix: rotation of 180.00 degrees')).toBe(180)
    expect(parseRotationDegrees('displaymatrix: rotation of 45.00 degrees')).toBeNull()
    expect(parseRotationDegrees('no rotation here')).toBeNull()
  })
})
