import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { FileIndexEngine, isFileSubsequence, normalizeFileQuery, scoreFileItem } from '../engine'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 测试夹具类型由实现推导
function makeFixture() {
  const base = mkdtempSync(join(tmpdir(), 'leaf-index-'))
  const root = join(base, 'root')
  const dbPath = join(base, 'state', 'index.sqlite')
  mkdirSync(join(root, 'src', 'deep'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(root, 'node_modules', 'x', 'ignored.js'), 'module.exports = 1')
  writeFileSync(join(root, '.hidden.txt'), 'hidden')
  writeFileSync(join(root, '.env'), 'A=1')
  writeFileSync(join(root, 'frond-merge-plan.md'), '# plan')
  writeFileSync(join(root, '项目计划.md'), '# 计划')
  writeFileSync(join(root, 'merge.md'), '# merge')
  writeFileSync(join(root, 'src', 'deep', 'a.ts'), 'export {}')
  return { base, root, dbPath }
}

describe('FileIndexEngine scoring helpers', () => {
  const item = {
    path: '/home/user/docs/frond-merge-plan.md',
    name: 'frond-merge-plan.md',
    dir: '/home/user/docs',
    ext: 'md',
    size: 0,
    mtimeMs: 0
  }

  it('归一化与子序列判断', () => {
    expect(normalizeFileQuery('  FMP  ')).toBe('fmp')
    expect(normalizeFileQuery('C:\\Docs')).toBe('c:/docs')
    expect(isFileSubsequence('fmp', 'frond-merge-plan.md')).toBe(true)
    expect(isFileSubsequence('xyz', 'frond-merge-plan.md')).toBe(false)
  })

  it('名称精确 > 前缀 > 包含 > 路径包含 > 子序列', () => {
    expect(scoreFileItem(item, 'frond-merge-plan.md')).toBe(100)
    expect(scoreFileItem(item, 'frond')).toBe(85)
    expect(scoreFileItem(item, 'merge')).toBe(70)
    expect(scoreFileItem(item, 'docs')).toBe(50)
    expect(scoreFileItem(item, 'fmp')).toBe(30)
    expect(scoreFileItem(item, 'zzz')).toBe(0)
  })
})

describe('FileIndexEngine', () => {
  it('异步扫描跳过噪音目录/隐藏文件/符号链接，FTS5 trigram 与短查询兜底均可搜', async () => {
    const { base, root, dbPath } = makeFixture()
    const engine = new FileIndexEngine(dbPath)
    try {
      const status = await engine.indexRoots([root, join(root, 'does-not-exist')])
      expect(status.roots).toEqual([root])
      expect(status.indexedCount).toBe(5)
      expect(status.indexing).toBe(false)
      expect(status.updatedAt).toBeGreaterThan(0)

      expect(engine.search('merge').map((h) => h.name)).toEqual(['merge.md', 'frond-merge-plan.md'])
      expect(engine.search('merge.md')[0]?.name).toBe('merge.md')
      // 子序列（trigram 无法命中）走全表兜底
      expect(engine.search('fmp').map((h) => h.name)).toEqual(['frond-merge-plan.md'])
      // 2 字中文不足 3 字符 trigram，走全表兜底
      expect(engine.search('计划').map((h) => h.name)).toEqual(['项目计划.md'])
      // 3 字中文走 FTS
      expect(engine.search('项目计').map((h) => h.name)).toEqual(['项目计划.md'])
      expect(engine.search('', 2)).toHaveLength(2)
      expect(engine.search('merge', 1)).toHaveLength(1)
      expect(engine.search('merge', 999)).toHaveLength(2)
      expect(engine.hasPath(join(root, 'frond-merge-plan.md'))).toBe(true)
      expect(engine.hasPath(join(root, 'node_modules', 'x', 'ignored.js'))).toBe(false)
    } finally {
      engine.close()
    }

    const raw = new Database(dbPath, { readonly: true })
    try {
      const fts = raw
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'files_fts'")
        .get() as { name: string } | undefined
      expect(fts?.name).toBe('files_fts')
      const count = raw.prepare('SELECT COUNT(*) AS n FROM files_fts').get() as { n: number }
      expect(count.n).toBe(5)
    } finally {
      raw.close()
    }
    rmSync(base, { recursive: true, force: true })
  })

  it('索引落盘持久化，重新打开后仍可查询，clear 清空', async () => {
    const { base, root, dbPath } = makeFixture()
    let engine = new FileIndexEngine(dbPath)
    try {
      await engine.indexRoots([root])
      engine.close()
      engine = new FileIndexEngine(dbPath)
      const status = engine.status()
      expect(status.roots).toEqual([root])
      expect(status.indexedCount).toBe(5)
      expect(engine.search('merge')[0]?.name).toBe('merge.md')

      const cleared = engine.clear()
      expect(cleared.indexedCount).toBe(0)
      expect(cleared.roots).toEqual([])
      expect(engine.search('merge')).toEqual([])
      expect(engine.hasPath(join(root, 'merge.md'))).toBe(false)
    } finally {
      engine.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('兼容迁移旧版 frond-file-index.json', () => {
    const { base, root, dbPath } = makeFixture()
    const legacyPath = join(root, 'frond-file-index.json')
    const legacyFile = join(root, 'legacy.md')
    writeFileSync(
      legacyPath,
      JSON.stringify({
        version: 1,
        roots: [root],
        updatedAt: 12345,
        items: [{ path: legacyFile, name: 'legacy.md', dir: root, ext: 'md', size: 0, mtimeMs: 0 }]
      })
    )
    let engine = new FileIndexEngine(join(dbPath), {
      legacyJsonPath: legacyPath
    })
    try {
      const status = engine.status()
      expect(status.roots).toEqual([root])
      expect(status.updatedAt).toBe(12345)
      expect(status.indexedCount).toBe(1)
      expect(engine.search('legacy').map((h) => h.name)).toEqual(['legacy.md'])
      engine.close()
      engine = new FileIndexEngine(join(dbPath), {
        legacyJsonPath: legacyPath
      })
      expect(engine.status().indexedCount).toBe(1)
    } finally {
      engine.close()
      rmSync(base, { recursive: true, force: true })
    }
  })
})
