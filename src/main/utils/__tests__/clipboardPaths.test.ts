/**
 * F8 剪贴板路径解析单测：file:// 解码 / 存在性过滤 / 去重 / 上限。
 *
 * 路径夹具一律用 path.join / pathToFileURL 现场生成：写死 POSIX 路径在
 * Windows 上必然失败（fileURLToPath 会得到 /C:/...），而这里要验的正是
 * “按平台还原”本身。
 */
import { afterAll, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { extractPathsFromText } from '../clipboardPaths'

const ALL_EXIST = (): boolean => true
const NONE_EXIST = (): boolean => false

const dir = mkdtempSync(join(tmpdir(), 'leaf-clip-paths-'))
const realFile = join(dir, '照片 a.png')
writeFileSync(realFile, 'x')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('extractPathsFromText', () => {
  it('解析裸绝对路径（多行）', () => {
    const a = join(dir, 'a.png')
    const b = join(dir, 'b.jpg')
    expect(extractPathsFromText(`${a}\n${b}\n`, ALL_EXIST)).toEqual([a, b])
  })

  it('file:// URL 按平台还原为本地路径', () => {
    // Windows 下 href 形如 file:///C:/...；旧实现取 pathname 会得到 /C:/...
    const out = extractPathsFromText(pathToFileURL(realFile).href, existsSync)
    expect(out).toEqual([realFile])
  })

  it('带 %20 与中文的 file:// URL 能还原', () => {
    expect(extractPathsFromText(pathToFileURL(realFile).href, ALL_EXIST)).toEqual([realFile])
  })

  it('不存在的路径被过滤', () => {
    const a = join(dir, 'a.png')
    const b = join(dir, 'b.png')
    expect(extractPathsFromText(`${a}\n${b}`, (p) => p === b)).toEqual([b])
  })

  it('非路径文本（普通文字/相对路径/网址）不产生结果', () => {
    expect(
      extractPathsFromText('hello world\nrelative/path.png\nhttps://x.com/a.png', ALL_EXIST)
    ).toEqual([])
  })

  it('去重', () => {
    const a = join(dir, 'a.png')
    expect(extractPathsFromText(`${a}\n${a}\n ${a} `, ALL_EXIST)).toEqual([a])
  })

  it('max 上限生效', () => {
    const text = Array.from({ length: 10 }, (_, i) => join(dir, `f${i}.png`)).join('\n')
    expect(extractPathsFromText(text, ALL_EXIST, 3)).toHaveLength(3)
  })

  it('全部不存在时返回空数组', () => {
    expect(extractPathsFromText(`${join(dir, 'a')}\n${join(dir, 'b')}`, NONE_EXIST)).toEqual([])
  })

  it('C-10：一次复制 10 个 file:// 路径全部解析（macOS Finder 多选形态）', () => {
    const files = Array.from({ length: 10 }, (_, i) => join(dir, `多选 ${i}.png`))
    const text = files.map((f) => pathToFileURL(f).href).join('\r\n')
    expect(extractPathsFromText(text, ALL_EXIST)).toEqual(files)
  })
})
