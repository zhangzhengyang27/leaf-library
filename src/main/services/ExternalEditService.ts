/**
 * E-22 · 外部 AI 编辑器（抠图/放大/擦除）接入
 *
 * 为什么不做成插件沙箱内推理：模型体积、GPU 兼容、许可证都不可控，插件也拿不到
 * 本地进程权限。这里把“AI 编辑”做成**外部工具 + 结果回库**：
 * - 三个内置预设：rembg（抠图）、Real-ESRGAN（放大）、IOPaint/LaMa（擦除）；
 * - 命令与参数固定，不执行用户拼接的 shell；输入输出都是绝对路径，逐参数 execFile；
 * - 产物写到 `external-edits/`，成功后作为新素材入库并打 `AI编辑` 标签，原图保留；
 * - 工具没装时列表里标 available=false，UI 给安装提示，不假装成功。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { photoRepository } from '../db/repos/PhotoRepository'
import { activeSubdir } from '../modules/libraryRegistry'

/**
 * 外部工具用 `spawn` 而不是 `execFile`：Electron 主进程里 `execFile` 的回调会被
 * 子进程句柄拖住（本机 rembg 实测 60s 不返回），但我们并不需要 stdout。
 *
 * 另一个本机现象：rembg 已经写出 PNG，但进程迟迟不退出，`close` 不触发。
 * 因此以**产物可读且大小稳定**为准，不把“进程自己退出”当唯一成功信号；
 * 成功/超时后主动 kill，避免残留 python 子进程。
 */
function runTool(
  bin: string,
  args: string[],
  timeoutMs: number,
  outputPath: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    console.info('[ExternalEdit] spawn', bin, args.join(' '))
    const child = spawn(bin, args, { windowsHide: true, stdio: 'ignore' })
    let settled = false
    let polling = false
    let lastSize = -1
    // eslint-disable-next-line prefer-const
    let timer: NodeJS.Timeout
    // eslint-disable-next-line prefer-const
    let poll: NodeJS.Timeout
    const finish = (err?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearInterval(poll)
      if (!err) {
        try {
          child.kill()
        } catch {
          /* 已退出 */
        }
        resolve()
      } else {
        try {
          child.kill()
        } catch {
          /* 已退出 */
        }
        reject(err)
      }
    }
    timer = setTimeout(
      () => finish(new Error(`外部工具超时（${Math.round(timeoutMs / 1000)}s）`)),
      timeoutMs
    )
    poll = setInterval(() => {
      if (settled || polling || !existsSync(outputPath)) return
      polling = true
      void (async () => {
        try {
          const size = statSync(outputPath).size
          if (size > 1024 && size === lastSize) {
            const meta = await sharp(outputPath).metadata()
            if (meta.width && meta.height) finish()
          }
          lastSize = size
        } catch {
          /* 文件正在写，下一轮再试 */
        } finally {
          polling = false
        }
      })()
    }, 500)
    child.once('error', (err) => finish(err))
    child.once('close', (code) => {
      if (settled) return
      if (code === 0 && existsSync(outputPath)) finish()
      else finish(new Error(`外部工具退出码 ${String(code)}`))
    })
  })
}
export type ExternalEditPresetId = 'rembg' | 'upscale' | 'erase'

export interface ExternalEditPreset {
  id: ExternalEditPresetId
  name: string
  bin: string
  /** 输入/输出占位符由 buildArgs 替换，绝不拼 shell 字符串 */
  args: (input: string, output: string) => string[]
  hint: string
}

export const EXTERNAL_EDIT_PRESETS: ExternalEditPreset[] = [
  {
    id: 'rembg',
    name: '抠图（rembg）',
    bin: process.env.LEAF_REMBG_BIN?.trim() || 'rembg',
    /** 默认 u2net；装了小模型可设 LEAF_REMBG_MODEL=u2netp 省 170MB 权重 */
    args: (input, output) => {
      const model = process.env.LEAF_REMBG_MODEL?.trim()
      return model ? ['i', '-m', model, input, output] : ['i', input, output]
    },
    hint: 'pip install "rembg[cli]"；输出透明背景 PNG，原图保留；小模型可设 LEAF_REMBG_MODEL=u2netp'
  },
  {
    id: 'upscale',
    name: '放大 2×（Real-ESRGAN）',
    bin: process.env.LEAF_REALESRGAN_BIN?.trim() || 'realesrgan-ncnn-vulkan',
    args: (input, output) => ['-i', input, '-o', output, '-s', '2'],
    hint: '下载 realesrgan-ncnn-vulkan 并加入 PATH；输出 2 倍尺寸 PNG'
  },
  {
    id: 'erase',
    name: '擦除（IOPaint / LaMa）',
    bin: process.env.LEAF_IOPAINT_BIN?.trim() || 'iopaint',
    args: (input, output) => [
      'run',
      '--model=lama',
      '--device=cpu',
      '--image',
      input,
      '--output',
      output
    ],
    hint: 'pip install iopaint；无水印/路人区域需先用蒙版，当前按整图处理'
  }
]

/**
 * 审查 2026-12-17 P1：原来是 `execFileSync('where'/'which')`，每次点开「外部 AI 编辑器」
 * 面板都要在主进程同步起 3 个子进程（未安装时各等到 3s 超时），整个 UI 冻结。
 * 改为 spawn 异步探测 + 30s 结果缓存（工具是否安装不会秒级变化）。
 */
function whichAsync(bin: string): Promise<string | null> {
  if (bin.includes('/') || bin.includes('\\')) return Promise.resolve(existsSync(bin) ? bin : null)
  return new Promise((resolve) => {
    const cmd = process.platform === 'win32' ? 'where' : 'which'
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd, [bin], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      resolve(null)
      return
    }
    let out = ''
    let settled = false
    const done = (value: string | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* 已退出 */
      }
      done(null)
    }, 3000)
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (out.length < 4096) out += chunk
    })
    child.once('error', () => done(null))
    child.once('close', (code) => {
      if (code !== 0) return done(null)
      done(
        out
          .split(/\r?\n/)
          .map((s) => s.trim())
          .find(Boolean) ?? null
      )
    })
  })
}

const WHICH_CACHE_TTL_MS = 30_000
const whichCache = new Map<string, { at: number; resolved: string | null }>()

async function whichCached(bin: string): Promise<string | null> {
  // 显式路径只做一次 existsSync，不进缓存（测试/环境变量可能临时指向别的文件）
  if (bin.includes('/') || bin.includes('\\')) return existsSync(bin) ? bin : null
  const hit = whichCache.get(bin)
  if (hit && Date.now() - hit.at < WHICH_CACHE_TTL_MS) return hit.resolved
  const resolved = await whichAsync(bin)
  whichCache.set(bin, { at: Date.now(), resolved })
  return resolved
}

/** 测试用：清空 which 探测缓存 */
export function clearExternalEditorCache(): void {
  whichCache.clear()
}

export async function listExternalEditors(): Promise<
  Array<{
    id: ExternalEditPresetId
    name: string
    available: boolean
    hint: string
  }>
> {
  return Promise.all(
    EXTERNAL_EDIT_PRESETS.map(async (p) => ({
      id: p.id,
      name: p.name,
      available: (await whichCached(p.bin)) !== null,
      hint: p.hint
    }))
  )
}

export function buildExternalEditArgs(
  preset: ExternalEditPreset,
  input: string,
  output: string
): string[] {
  return preset.args(input, output)
}

export interface ExternalEditResult {
  ok: true
  outputPath: string
  width: number
  height: number
  preset: ExternalEditPresetId
}

export async function runExternalEdit(
  photoId: string,
  presetId: ExternalEditPresetId,
  timeoutMs = 10 * 60_000
): Promise<ExternalEditResult> {
  const preset = EXTERNAL_EDIT_PRESETS.find((p) => p.id === presetId)
  if (!preset) throw new Error('未知的 AI 编辑动作')
  const photo = photoRepository.getPhotoById(photoId)
  if (!photo) throw new Error('素材不存在')
  if (photo.kind !== 'image') throw new Error('只支持图片素材')
  if (!existsSync(photo.filePath)) throw new Error('源文件不存在')
  const bin = await whichCached(preset.bin)
  if (!bin) throw new Error(`未安装 ${preset.name}：${preset.hint}`)

  const dir = activeSubdir('external-edits')
  mkdirSync(dir, { recursive: true })
  const outputPath = join(dir, `${photoId}-${presetId}-${Date.now()}.png`)
  console.info('[ExternalEdit] run', presetId, bin, photo.filePath, '->', outputPath)
  await runTool(
    bin,
    buildExternalEditArgs(preset, photo.filePath, outputPath),
    timeoutMs,
    outputPath
  )
  console.info('[ExternalEdit] done', existsSync(outputPath), outputPath)
  if (!existsSync(outputPath)) throw new Error('外部工具没有产出文件')
  const meta = await sharp(outputPath).metadata()
  if (!meta.width || !meta.height) throw new Error('产物不是可读图片')
  return {
    ok: true,
    outputPath,
    width: meta.width,
    height: meta.height,
    preset: presetId
  }
}
