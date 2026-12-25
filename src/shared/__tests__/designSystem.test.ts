import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 设计系统回归闸：
 * 1) 关键语义色组合的 WCAG 对比度（亮/暗两套），正文与按钮文字必须 ≥ 4.5:1；
 * 2) 渲染层模板不得回退到 8–10px 小字（最低 11px），避免可读性债务复发。
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '../../..')

function parseTokens(block: string): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    vars[m[1]!] = m[2]!
  }
  return vars
}

function readThemes(): { light: Record<string, string>; dark: Record<string, string> } {
  const css = readFileSync(join(REPO, 'src/renderer/src/styles/tokens.css'), 'utf8')
  const darkAt = css.indexOf('html.dark {')
  const lightBlock = css.slice(0, darkAt)
  const darkBlock = css.slice(darkAt)
  return { light: parseTokens(lightBlock), dark: parseTokens(darkBlock) }
}

function luminance(hex: string): number {
  let c = hex.replace('#', '')
  if (c.length === 3) {
    c = c
      .split('')
      .map((x) => x + x)
      .join('')
  }
  const channels = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
  const lin = channels.map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!
}

function contrast(a: string, b: string): number {
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('设计系统 · 语义色对比度', () => {
  const { light, dark } = readThemes()

  const pairs: Array<[string, string, string]> = [
    ['主按钮文字 / 主按钮底', '--primary-fg', '--primary-bg'],
    ['正文 / 面板底', '--text-primary', '--surface-1'],
    ['次级正文 / 面板底', '--text-secondary', '--surface-1'],
    ['弱化文字 / 面板底', '--text-muted', '--surface-1'],
    ['弱化文字 / 画布底', '--text-muted', '--surface-0'],
    ['弱化文字 / 浮层底', '--text-muted', '--surface-3'],
    ['危险文字 / 面板底', '--text-danger', '--surface-1'],
    ['成功文字 / 面板底', '--text-success', '--surface-1'],
    ['品牌文字 / 面板底', '--text-brand', '--surface-1']
  ]

  for (const theme of ['light', 'dark'] as const) {
    const t = theme === 'light' ? light : dark
    for (const [name, fg, bg] of pairs) {
      it(`${theme} · ${name} ≥ 4.5:1`, () => {
        const f = t[fg]
        const b = t[bg]
        expect(f, `${fg} 未定义`).toBeDefined()
        expect(b, `${bg} 未定义`).toBeDefined()
        expect(contrast(f!, b!)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})

describe('设计系统 · 排版下限', () => {
  it('渲染层 .vue 不出现 8–10px 的 text-[Npx] 小字', () => {
    const bad: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) {
          if (name !== '__tests__') walk(p)
          continue
        }
        if (!p.endsWith('.vue')) continue
        const src = readFileSync(p, 'utf8')
        if (/text-\[(?:8|9|10)px\]/.test(src)) bad.push(p)
      }
    }
    walk(join(REPO, 'src/renderer/src'))
    expect(bad).toEqual([])
  })
})
