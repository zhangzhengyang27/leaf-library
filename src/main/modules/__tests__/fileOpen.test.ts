import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  ipcMain: { handle: vi.fn() },
  BrowserWindow: class {}
}))

import { filePathsFromArgv } from '../fileOpen'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leaf-open-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('K-05 文件关联 argv 解析', () => {
  it('只接受真实存在且已注册扩展名的文件，忽略开关/目录/未知格式', () => {
    const png = join(dir, 'a.png')
    const txt = join(dir, 'note.txt')
    const sub = join(dir, 'sub')
    writeFileSync(png, 'x')
    writeFileSync(txt, 'x')
    mkdirSync(sub)
    const paths = filePathsFromArgv(
      ['--flag', dir, sub, txt, png, png, 'leaf://item/x'],
      dir
    )
    expect(paths).toEqual([png])
  })

  it('相对路径按 cwd 解析并去重', () => {
    writeFileSync(join(dir, 'b.JPG'), 'x')
    expect(filePathsFromArgv(['b.JPG', './b.JPG'], dir)).toEqual([join(dir, 'b.JPG')])
  })
})
