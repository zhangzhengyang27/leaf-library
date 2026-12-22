import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = mkdtempSync(join(tmpdir(), 'leaf-scriptcmds-'))

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ROOT), isPackaged: false },
  shell: { openPath: vi.fn(async () => '') }
}))

import {
  ensureScriptsDir,
  extractScriptDescription,
  listScriptCommands,
  resolveScriptPath,
  runScriptCommand,
  scriptsDir
} from '../ScriptCommandsService'

beforeAll(() => {
  rmSync(join(ROOT, 'scripts'), { recursive: true, force: true })
})

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('脚本命令目录', () => {
  it('首次创建目录并放平台示例脚本；二次调用不重复创建', () => {
    const first = ensureScriptsDir()
    expect(first.created).toBe(true)
    const ids = listScriptCommands().map((s) => s.id)
    expect(ids).toContain(process.platform === 'win32' ? 'example.ps1' : 'example.sh')
    expect(ensureScriptsDir().created).toBe(false)
  })

  it('平铺扫描只认 .sh/.ps1，跳过隐藏文件与子目录，描述取首个注释行', () => {
    const dir = scriptsDir()
    writeFileSync(
      join(dir, 'deploy.sh'),
      '#!/bin/bash\n# 部署站点到 staging\nrsync -a ./ public/\n',
      {
        mode: 0o755
      }
    )
    writeFileSync(join(dir, 'report.ps1'), '# 生成周报\nWrite-Host ok\n')
    writeFileSync(join(dir, 'notes.txt'), '# 不是脚本')
    writeFileSync(join(dir, '.hidden.sh'), '# hidden')
    mkdirSync(join(dir, 'nested.sh'))
    const scripts = listScriptCommands()
    const ids = scripts.map((s) => s.id)
    expect(ids).toContain('deploy.sh')
    expect(ids).toContain('report.ps1')
    expect(ids).not.toContain('notes.txt')
    expect(ids).not.toContain('.hidden.sh')
    expect(ids).not.toContain('nested.sh')
    const deploy = scripts.find((s) => s.id === 'deploy.sh')!
    expect(deploy.name).toBe('deploy')
    expect(deploy.description).toBe('部署站点到 staging')
  })

  it('extractScriptDescription 跳过 shebang/空行，遇到代码停止', () => {
    expect(
      extractScriptDescription('#!/bin/sh\n\n### 标题描述\n# 第二行\necho hi\n# 代码后注释')
    ).toBe('标题描述')
    expect(extractScriptDescription('echo hi\n# 之后的注释')).toBe('')
  })

  it('resolveScriptPath 拒绝目录穿越、绝对路径、子路径、非法扩展与隐藏文件', () => {
    expect(resolveScriptPath('deploy.sh')).not.toBeNull()
    expect(resolveScriptPath('../secrets.sh')).toBeNull()
    expect(resolveScriptPath('a/b.sh')).toBeNull()
    expect(resolveScriptPath('/etc/passwd')).toBeNull()
    expect(resolveScriptPath('notes.txt')).toBeNull()
    expect(resolveScriptPath('.hidden.sh')).toBeNull()
    expect(resolveScriptPath('')).toBeNull()
  })

  it.runIf(process.platform !== 'win32')(
    '非 Windows：执行 .sh 并捕获输出，无执行位经 sh 兜底',
    async () => {
      const dir = scriptsDir()
      writeFileSync(join(dir, 'hello-bit.sh'), '#!/bin/sh\necho bit-ok\n', { mode: 0o755 })
      writeFileSync(join(dir, 'hello-nobit.sh'), 'echo nobit-ok\n', { mode: 0o644 })
      chmodSync(join(dir, 'hello-nobit.sh'), 0o644)
      expect(await runScriptCommand('hello-bit.sh')).toMatchObject({ ok: true, output: 'bit-ok' })
      expect(await runScriptCommand('hello-nobit.sh')).toMatchObject({
        ok: true,
        output: 'nobit-ok'
      })

      writeFileSync(join(dir, 'fail.sh'), '#!/bin/sh\necho before-fail\nexit 3\n', { mode: 0o755 })
      const failed = await runScriptCommand('fail.sh')
      expect(failed.ok).toBe(false)
      expect(failed.output).toBe('before-fail')
      expect(failed.error).toBeDefined()
    }
  )

  it.runIf(process.platform === 'win32')(
    'Windows：经 PowerShell 执行 .ps1 并捕获输出',
    async () => {
      const dir = scriptsDir()
      writeFileSync(join(dir, 'hello.ps1'), "# 测试脚本\nWrite-Output 'ps-ok'\n")
      const res = await runScriptCommand('hello.ps1')
      expect(res.ok).toBe(true)
      expect(res.output).toBe('ps-ok')
      const bad = await runScriptCommand('../outside.ps1')
      expect(bad.ok).toBe(false)
      expect(bad.error).toContain('非法')
    }
  )
})
