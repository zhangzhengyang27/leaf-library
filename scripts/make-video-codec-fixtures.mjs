/**
 * F-08 · 视频编码/HDR/旋转样本矩阵生成器
 *
 * 用随包 ffmpeg 自己造 10 种编码 + HDR + 旋转样本（每个 2 秒、320×240，合计几 MB），
 * 产物在 `e2e/fixtures/video-codecs/`，随仓库提交；测试逐条解码，证明“能读”而不是
 * 只看扩展名。重跑：`node scripts/make-video-codec-fixtures.mjs`
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const ffmpeg = require('@ffmpeg-installer/ffmpeg').path
const OUT = join(process.cwd(), 'e2e', 'fixtures', 'video-codecs')
mkdirSync(OUT, { recursive: true })

const SRC = ['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=15:duration=2']

const JOBS = [
  ['h264.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']],
  ['hevc.mp4', ['-c:v', 'libx265', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1']],
  ['vp8.webm', ['-c:v', 'libvpx', '-b:v', '300k']],
  [
    'vp9.webm',
    ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime', '-cpu-used', '8']
  ],
  ['av1.mkv', ['-c:v', 'libaom-av1', '-cpu-used', '8', '-crf', '40', '-b:v', '0', '-strict', '-2']],
  ['mpeg4.avi', ['-c:v', 'mpeg4', '-q:v', '5']],
  ['mjpeg.avi', ['-c:v', 'mjpeg', '-q:v', '5']],
  ['anim.gif', ['-vf', 'fps=10,scale=320:-1:flags=lanczos']],
  ['prores.mov', ['-c:v', 'prores_ks', '-profile:v', '0', '-pix_fmt', 'yuv422p10le']],
  ['wmv2.wmv', ['-c:v', 'wmv2', '-b:v', '500k']],
  // HDR：10-bit HEVC + BT.2020/PQ 标记；能否正确显示取决于播放链路，至少能读
  [
    'hdr-hevc.mp4',
    [
      '-c:v',
      'libx265',
      '-pix_fmt',
      'yuv420p10le',
      '-color_primaries',
      'bt2020',
      '-color_trc',
      'smpte2084',
      '-colorspace',
      'bt2020nc',
      '-tag:v',
      'hvc1'
    ]
  ],
  // 旋转：物理转 90°（240×320），验证抽帧/播放不把竖屏拉横
  ['rotated.mp4', ['-vf', 'transpose=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']]
]

for (const [name, args] of JOBS) {
  const out = join(OUT, name)
  process.stdout.write(`${name} … `)
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...SRC, ...args, out], {
    stdio: ['ignore', 'ignore', 'pipe'],
    timeout: 120_000
  })
  console.log('ok')
}
console.log(`完成 ${JOBS.length} 个样本 → ${OUT}`)
