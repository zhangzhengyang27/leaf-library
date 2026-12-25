/**
 * K-09 · 迁移向导真机验收
 *
 * 断言：当前库的 SQLite（VACUUM INTO 一致性快照）+ images/thumbs 实际拷到目标目录、
 * 目标库 integrity_check=ok 且 photos 行数一致、注册表出现新库；非空目标被拒绝。
 * 另带一条 G-08 注册表证据：导入任务在 tasks:list 里能以 done 结束。
 *
 * 用法：pnpm build && pnpm exec playwright test e2e/migration-wizard.spec.mjs
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')

let app = null
let userDataDir = null
let libraryDir = null
const tempDirs = []

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
const getMainWindow = async () => {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    for (const w of app.windows()) {
      try {
        if (/Leaf|本地工具箱/.test(await w.title())) return w
      } catch {
        /* ignore */
      }
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  return app.firstWindow()
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function launch() {
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-migrate-e2e-'))
  libraryDir = mkdtempSync(join(tmpdir(), 'leaf-migrate-lib-'))
  mkdirSync(join(libraryDir, 'images'), { recursive: true })
  writeFileSync(
    join(userDataDir, 'libraries.json'),
    JSON.stringify({
      activeLibraryId: 'probe',
      libraries: [
        {
          id: 'probe',
          name: '迁移探针库',
          path: libraryDir,
          legacy: false,
          createdAt: Date.now(),
          lastOpenedAt: Date.now()
        }
      ]
    })
  )
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
  const page = await getMainWindow()
  await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 25_000
  })
  await page.evaluate(async () => {
    if (window.api?.preferences?.setOnboardingCompleted) {
      await window.api.preferences.setOnboardingCompleted()
    }
  })
  return page
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function closeApp() {
  if (app) await app.close()
  app = null
  for (const d of [userDataDir, libraryDir, ...tempDirs]) {
    if (d) rmSync(d, { recursive: true, force: true })
  }
}

test('导入任务可暂停并取消：暂停后进度停住，取消后任务收口为 cancelled', async () => {
  test.setTimeout(240_000)
  const page = await launch()
  const srcDir = mkdtempSync(join(tmpdir(), 'leaf-import-cancel-'))
  tempDirs.push(srcDir)
  try {
    const base = join(srcDir, 'base.jpg')
    await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 80, g: 120, b: 160 } }
    })
      .jpeg()
      .toFile(base)
    const paths = []
    for (let i = 0; i < 5000; i++) {
      const p = join(srcDir, `f-${i}.jpg`)
      copyFileSync(base, p)
      paths.push(p)
    }

    // 不 await：import 在后台跑；渲染层每 10ms 轮询任务表，一出现 running 就暂停，
    // 避免 Playwright 的多次 IPC 往返把 5000 个小文件跑完。
    await page.evaluate((items) => {
      window.__importDone = false
      window.__importResult = null
      window.__taskId = ''
      window.__pauseOk = false
      window.__importPromise = window.api.photos
        .importPaths(items)
        .then((r) => {
          window.__importResult = r
          window.__importDone = true
        })
        .catch((err) => {
          window.__importError = String(err)
          window.__importDone = true
        })
      // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
      const findAndPause = async () => {
        for (let i = 0; i < 1000; i++) {
          const list = await window.api.tasks.list()
          const task = list.find((t) => t.kind === 'import' && t.status === 'running')
          if (task) {
            window.__taskId = task.id
            window.__pauseOk = await window.api.tasks.setPaused(task.id, true)
            return
          }
          await new Promise((r) => setTimeout(r, 10))
        }
      }
      findAndPause()
    }, paths)

    await expect
      .poll(() => page.evaluate(() => window.__taskId), { timeout: 20_000, intervals: [50] })
      .not.toBe('')
    const taskId = await page.evaluate(() => window.__taskId)
    const paused = await page.evaluate(() => window.__pauseOk)
    expect(paused).toBe(true)
    await page.waitForTimeout(600)
    const p1 = await page.evaluate(
      async (id) => (await window.api.tasks.list()).find((t) => t.id === id)?.current,
      taskId
    )
    await page.waitForTimeout(350)
    const p2 = await page.evaluate(
      async (id) => (await window.api.tasks.list()).find((t) => t.id === id)?.current,
      taskId
    )
    expect(p2).toBe(p1)

    const cancelled = await page.evaluate(async (id) => await window.api.tasks.cancel(id), taskId)
    expect(cancelled).toBe(true)
    await expect
      .poll(() => page.evaluate(() => window.__importDone), { timeout: 30_000, intervals: [200] })
      .toBe(true)
    const status = await page.evaluate(
      async (id) => (await window.api.tasks.list()).find((t) => t.id === id)?.status,
      taskId
    )
    expect(status).toBe('cancelled')
    const count = await page.evaluate(() =>
      window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos).length)
    )
    expect(count).toBeLessThan(5000)
  } finally {
    await closeApp()
  }
})

test('迁移到空目录：DB 快照 + 素材/缩略图 + 注册新库；非空目录拒绝', async () => {
  test.setTimeout(240_000)
  const page = await launch()
  try {
    const srcDir = mkdtempSync(join(tmpdir(), 'leaf-migrate-src-'))
    tempDirs.push(srcDir)
    const src = join(srcDir, 'migrate-me.jpg')
    await sharp({
      create: { width: 640, height: 480, channels: 3, background: { r: 10, g: 120, b: 90 } }
    })
      .jpeg()
      .toFile(src)
    await page.evaluate(async (p) => await window.api.photos.importPaths([p]), src)
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos).length)
          ),
        { timeout: 40_000, intervals: [500] }
      )
      .toBe(1)
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const s = await window.api.photos.getByDateSection()
            const id = s.flatMap((x) => x.photos)[0]?.id
            return id ? (await window.api.photos.getById(id))?.thumbStatus : -1
          }),
        { timeout: 60_000, intervals: [500] }
      )
      .toBe(1)

    // 造一条截图素材：迁移必须连 screenshots/ 一起搬，否则目标库会断链
    const probe = await page.evaluate(async () => {
      const s = await window.api.photos.getByDateSection()
      return s.flatMap((x) => x.photos)[0]
    })
    const screenshotDir = join(libraryDir, 'screenshots')
    mkdirSync(screenshotDir, { recursive: true })
    const screenshotPath = join(screenshotDir, 'shot.jpg')
    copyFileSync(probe.filePath, screenshotPath)
    const sourceDb = new Database(join(libraryDir, 'library.db'))
    try {
      // 库里有 leaf_bigram 触发器；测试只改一行，不关心 FTS 内容，注册空实现让 UPDATE 能跑
      sourceDb.function('leaf_bigram', (_a, _b, _c, _d) => {
        void _a
        void _b
        void _c
        void _d
        return ''
      })
      sourceDb
        .prepare('UPDATE photo_photos SET file_path = ?, file_name = ? WHERE id = ?')
        .run(screenshotPath, 'shot.jpg', probe.id)
    } finally {
      sourceDb.close()
    }

    const parent = mkdtempSync(join(tmpdir(), 'leaf-migrate-target-'))
    tempDirs.push(parent)
    const r = await page.evaluate(
      async (p) => await window.api.libraries.migrateTo(p, 'LeafLibrary-备份'),
      parent
    )
    expect(r.ok, r.error ?? '').toBe(true)
    expect(r.files).toBeGreaterThan(0)
    const targetRoot = join(parent, 'LeafLibrary-备份')
    expect(r.path).toBe(targetRoot)
    expect(existsSync(join(targetRoot, 'library.db'))).toBe(true)

    // SQLite 一致性 + 行数
    const db = new Database(join(targetRoot, 'library.db'), { readonly: true })
    try {
      const rows = db.pragma('integrity_check')
      expect(rows[0].integrity_check).toBe('ok')
      expect(db.prepare('SELECT COUNT(*) AS n FROM photo_photos').get().n).toBe(1)
      const stored = db.prepare('SELECT file_path FROM photo_photos').get().file_path
      expect(stored.startsWith(targetRoot)).toBe(true)
      expect(existsSync(stored)).toBe(true)
    } finally {
      db.close()
    }
    // 素材与缩略图目录真的搬了
    const imageDirs = readdirSync(join(targetRoot, 'images'))
    expect(imageDirs.length).toBeGreaterThan(0)
    const thumbs = readdirSync(join(targetRoot, 'thumbs'))
    expect(thumbs.length).toBeGreaterThan(0)
    expect(existsSync(join(targetRoot, 'screenshots', 'shot.jpg'))).toBe(true)

    // 注册表出现新库，且原库仍保留
    const libs = await page.evaluate(() => window.api.libraries.list())
    expect(libs.libraries.some((l) => l.path === targetRoot && l.id === r.entry?.id)).toBe(true)
    expect(libs.libraries.some((l) => l.id === 'probe')).toBe(true)

    // 非空目标拒绝（目录存在且有一个文件）
    mkdirSync(join(parent, 'Occupied'), { recursive: true })
    writeFileSync(join(parent, 'Occupied', 'occupied.txt'), 'x')
    const bad = await page.evaluate(
      async (p) => await window.api.libraries.migrateTo(p, 'Occupied'),
      parent
    )
    expect(bad.ok).toBe(false)
    expect(bad.error).toMatch(/已存在且不为空/)

    // 名称安全化后落点必须与预检一致：A/B 实际落到 A-B，不能误写进已有 A-B
    mkdirSync(join(parent, 'A-B'), { recursive: true })
    writeFileSync(join(parent, 'A-B', 'sentinel.txt'), 'keep')
    const slash = await page.evaluate(
      async (p) => await window.api.libraries.migrateTo(p, 'A/B'),
      parent
    )
    expect(slash.ok).toBe(false)
    expect(existsSync(join(parent, 'A-B', 'sentinel.txt'))).toBe(true)

    // 目标落在当前库内会边迁边扫自己，直接拒绝
    const inside = await page.evaluate(
      async (p) => await window.api.libraries.migrateTo(p, 'Nested'),
      libraryDir
    )
    expect(inside.ok).toBe(false)
    expect(inside.error).toMatch(/互相包含/)

    // G-08：导入任务已以 done 收口
    const tasks = await page.evaluate(() => window.api.tasks.list())
    expect(tasks.some((t) => t.kind === 'import' && t.status === 'done')).toBe(true)
  } finally {
    await closeApp()
  }
})
