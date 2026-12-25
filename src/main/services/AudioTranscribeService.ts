/**
 * D-14 · 可选音频转写（本地 Whisper CLI，不上传音频）
 *
 * 设计取舍：
 * - 不自带模型/不自研推理：模型动辄数百 MB，主包不背；检测用户已装的 OpenAI Whisper
 *   CLI（`whisper` / `whisper-ctranslate2`）或 `LEAF_WHISPER_BIN` 指向的可执行文件。
 * - 音频先经内置 ffmpeg 转 16k 单声道 WAV，兼容 m4a/mp3/mp4 等容器。
 * - 结果按 photoId 存 `transcripts/<id>.json`，同时把纯文本写进 `ocr_text`，
 *   这样现有 FTS/LIKE 搜索能直接命中台词；预览面板按时间码跳转。
 * - 说话人分离不在本轮（Whisper 原生不做），需要时由外部工具生成带 speaker 的 JSON。
 */
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { getFfmpegPath } from '../utils/ffmpeg'
import { photoRepository } from '../db/repos/PhotoRepository'
import { activeSubdir } from '../modules/libraryRegistry'

const execFileAsync = promisify(execFile)

export interface TranscriptCue {
  startMs: number
  endMs: number
  text: string
}

export interface TranscriptResult {
  cues: TranscriptCue[]
  text: string
  createdAt: number
}

export interface TranscriberInfo {
  available: boolean
  bin: string | null
  model: string
  hint: string
}

/** 只认 OpenAI Whisper 兼容 CLI；whisper.cpp 的 `main` 参数不同，需用户包一层脚本 */
const CANDIDATES = ['whisper', 'whisper-ctranslate2']

function whichSync(bin: string): string | null {
  if (bin.includes('/') || bin.includes('\\')) return existsSync(bin) ? bin : null
  const cmd = process.platform === 'win32' ? 'where' : 'which'
  try {
    const r = execFileSync(cmd, [bin], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true
    })
    const first = r
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean)
    return first && existsSync(first) ? first : null
  } catch {
    return null
  }
}

export function detectTranscriber(): TranscriberInfo {
  const envBin = process.env.LEAF_WHISPER_BIN?.trim()
  if (envBin) {
    const hit = whichSync(envBin)
    if (hit) {
      return {
        available: true,
        bin: hit,
        model: process.env.LEAF_WHISPER_MODEL?.trim() || 'base',
        hint: '使用 LEAF_WHISPER_BIN 指定的本地 Whisper'
      }
    }
  }
  for (const name of CANDIDATES) {
    const hit = whichSync(name)
    if (hit) {
      return {
        available: true,
        bin: hit,
        model: process.env.LEAF_WHISPER_MODEL?.trim() || 'base',
        hint: `检测到 ${name}，音频只在本机转写`
      }
    }
  }
  return {
    available: false,
    bin: null,
    model: '',
    hint: '未检测到本地 Whisper：安装 openai-whisper 或设置 LEAF_WHISPER_BIN；音频不会上传'
  }
}

/** 解析 OpenAI Whisper `--output_format json` 的 segments；坏形状直接抛可读错误 */
export function parseWhisperJson(raw: unknown): TranscriptCue[] {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
  const segments = (obj as { segments?: unknown })?.segments
  if (!Array.isArray(segments)) throw new Error('Whisper 输出缺少 segments')
  return segments
    .map((s) => {
      const seg = s as { start?: unknown; end?: unknown; text?: unknown }
      const start = Number(seg.start)
      const end = Number(seg.end)
      const text = String(seg.text ?? '').trim()
      if (!Number.isFinite(start) || !Number.isFinite(end) || !text) return null
      return {
        startMs: Math.max(0, Math.round(start * 1000)),
        endMs: Math.max(0, Math.round(end * 1000)),
        text
      }
    })
    .filter((x): x is TranscriptCue => x !== null)
}

/** 跑 ffmpeg + Whisper；返回 cues（不落库） */
export async function transcribeAudioFile(
  filePath: string,
  opts: { language?: string; timeoutMs?: number } = {}
): Promise<TranscriptCue[]> {
  const info = detectTranscriber()
  if (!info.available || !info.bin) throw new Error(info.hint)
  const work = await mkdtemp(join(tmpdir(), 'leaf-whisper-'))
  const wav = join(work, 'audio.wav')
  try {
    await execFileAsync(
      getFfmpegPath(),
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        filePath,
        '-ar',
        '16000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        wav
      ],
      { timeout: 10 * 60_000, windowsHide: true }
    )
    const args = [
      wav,
      '--model',
      info.model,
      '--output_format',
      'json',
      '--output_dir',
      work,
      '--task',
      'transcribe'
    ]
    if (opts.language) args.push('--language', opts.language)
    await execFileAsync(info.bin, args, {
      timeout: opts.timeoutMs ?? 60 * 60_000,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024
    })
    const jsonPath = join(work, `${basename(wav, '.wav')}.json`)
    if (!existsSync(jsonPath)) throw new Error('Whisper 没有产出 JSON（模型可能未下载）')
    return parseWhisperJson(readFileSync(jsonPath, 'utf8'))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function transcriptDir(): string {
  return join(activeSubdir('transcripts'))
}

export function readTranscript(photoId: string): TranscriptResult | null {
  try {
    const p = join(transcriptDir(), `${photoId}.json`)
    if (!existsSync(p)) return null
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as TranscriptResult
    if (!Array.isArray(parsed.cues)) return null
    return parsed
  } catch {
    return null
  }
}

/** 转写并落库：JSON 供时间码跳转，纯文本进 ocr_text 供搜索 */
export async function transcribePhoto(photoId: string): Promise<TranscriptResult> {
  const photo = photoRepository.getPhotoById(photoId)
  if (!photo) throw new Error('素材不存在')
  if (photo.kind !== 'audio' && photo.kind !== 'video') throw new Error('只支持音频/视频素材')
  if (!existsSync(photo.filePath)) throw new Error('源文件不存在')
  const cues = await transcribeAudioFile(photo.filePath)
  const text = cues.map((c) => c.text).join('\n')
  const result: TranscriptResult = { cues, text, createdAt: Date.now() }
  const dir = transcriptDir()
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${photoId}.json`), JSON.stringify(result), 'utf8')
  photoRepository.updateOcrText(photoId, text)
  return result
}
