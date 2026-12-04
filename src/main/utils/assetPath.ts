import { isAbsolute, join } from 'node:path'

/**
 * electron-vite `?asset` 产物路径有两种形态：build/dev 的多数版本发「相对 out 目录」
 * 的串，部分版本发绝对路径。直接 `join(__dirname, p)` 会把绝对串二次拼接成
 * `/out/main/Users/...` 这类死路（2026-09-28 托盘空图根因），此处统一收敛：
 * 绝对直接用，相对按调用方 __dirname 拼接。
 */
export function assetPath(p: string, dirname: string): string {
  return isAbsolute(p) ? p : join(dirname, p)
}
/**
 * I-06：自定义协议路径解析与归属校验（从 modules/protocols.ts 抽出，便于 fuzz 单测）。
 *
 * 安全边界只有一条：传入路径必须命中**已入库素材**的 file_path，且文件仍存在。
 * 路径穿越、UNC、编码变体、超长路径最终都落到这条精确匹配上，不靠字符串前缀判断。
 */
import { existsSync } from 'fs'
import { photoRepository } from '../db/repos/PhotoRepository'

export function resolveAssetPath(rawPath: string): string | null {
  if (!rawPath) return null
  try {
    for (const candidate of macOsAliasForms(rawPath)) {
      const photo = photoRepository.getPhotoByPathIncludingDeleted(candidate)
      // 命中后回库里那条路径：DB 写的是哪种别名，读文件就用哪种
      if (photo && existsSync(photo.filePath)) return photo.filePath
    }
    return null
  } catch {
    return null
  }
}

/**
 * macOS 上 `/var`、`/etc`、`/tmp` 是 `/private` 下的软链，而媒体元素取流时
 * Chromium 会把 `video:///var/...` 归一化成 `video:///private/var/...` 再发请求
 * （实测：`img.getAttribute('src')` 是 /var，`el.src` 读回来已经是 /private/var）。
 * 主进程按精确路径查库 → 查不到 → 404 → `<audio>` 报 MediaError 4「无可用源」，
 * 用户侧就是"音频打不开"，而素材明明在库里。两种写法都认，仍然只认已入库路径。
 */
export function macOsAliasForms(rawPath: string): string[] {
  if (process.platform !== 'darwin') return [rawPath]
  const stripped = rawPath.replace(/^\/private\/(?=(?:var|etc|tmp)\/)/, '/')
  if (stripped !== rawPath) return [rawPath, stripped]
  if (/^\/(?:var|etc|tmp)\//.test(rawPath)) return [rawPath, `/private${rawPath}`]
  return [rawPath]
}

/**
 * 协议 URL → 磁盘路径（审查 P2-32）：
 * - 渲染端逐段 encodeURIComponent（utils/mediaPath），此处整体解码；
 * - Windows 上渲染端以 / 分隔、DB 存 \：归一后再做精确比对，
 *   否则 image:// 原图预览在 Windows 全量 404。
 */
export function decodeProtocolPath(raw: string): string {
  let p = raw
  try {
    p = decodeURIComponent(raw)
  } catch {
    /* 保留原样（含非法 % 序列的旧 URL） */
  }
  if (process.platform === 'win32') p = p.replace(/\//g, '\\')
  return p
}
