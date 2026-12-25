/**
 * A-05 / A-06：库体检 IPC 在真实 Electron + 真实 SQLite schema 上的冒烟。
 * 只读断言不依赖具体素材数量（临时 userData 里通常是空库）。
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT = join(__dirname, '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')

let app = null
let userDataDir = null

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无法写 TS 返回类型
const getMainWindow = async () => {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    for (const w of app.windows()) {
      try {
        if (/本地工具箱|Leaf/.test(await w.title())) return w
      } catch {
        /* window may be closing */
      }
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  return app.firstWindow()
}

test.beforeAll(async () => {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-health-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
  // A-03 后首次启动会弹向导，先关掉再测库体检
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  const skip = win.getByRole('button', { name: '跳过引导' })
  await skip.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
  if (await skip.isVisible().catch(() => false)) await skip.click()
}, 120000)

test.afterAll(async () => {
  if (app) await app.close()
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
})

test('库体检返回完整报告结构（SQL 与 schema 对齐）', async () => {
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  const report = await win.evaluate(() => window.api.libraryHealth.getReport())

  expect(report.generatedAt).toBeGreaterThan(0)
  expect(report.libraryName).toBeTruthy()
  expect(report.root).toBeTruthy()
  expect(report.totals.photos).toBeGreaterThanOrEqual(0)
  expect(report.totals.bytes).toBeGreaterThanOrEqual(0)
  expect(report.totals.dbBytes).toBeGreaterThan(0)
  expect(Array.isArray(report.issues)).toBe(true)
  expect(Array.isArray(report.storage.byKind)).toBe(true)
  expect(Array.isArray(report.storage.byExt)).toBe(true)
  expect(Array.isArray(report.storage.byFolder)).toBe(true)
  expect(Array.isArray(report.storage.byYear)).toBe(true)
  expect(Array.isArray(report.storage.topFiles)).toBe(true)
  expect(report.storage.thumbBytes).toBeGreaterThanOrEqual(0)
  expect(report.backup.intervalDays).toBeGreaterThan(0)
  expect(report.backup.keep).toBeGreaterThan(0)
})

test('数据库完整性检查与整理可用（H-10）', async () => {
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  const check = await win.evaluate(() => window.api.libraryHealth.checkDb())
  expect(check.ok).toBe(true)
  expect(check.integrity).toContain('ok')
  expect(check.foreignKeyViolations).toEqual([])
  expect(check.pageCount).toBeGreaterThan(0)

  const optimized = await win.evaluate(() => window.api.libraryHealth.optimizeDb())
  expect(optimized.ok).toBe(true)

  const pruned = await win.evaluate(() => window.api.libraryHealth.pruneThumbs())
  expect(pruned.removedOrphanDirs).toBeGreaterThanOrEqual(0)
  expect(pruned.totalBytes).toBeGreaterThanOrEqual(0)
})

test('库名菜单可打开体检弹窗并渲染总览', async () => {
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  await win.locator('[aria-label^="切换资源库"]').first().click()
  await win.getByText('库体检与存储分析…').click()
  await expect(win.getByText('库体检与存储分析', { exact: true })).toBeVisible()
  await expect(win.getByText('素材总数')).toBeVisible()
  await expect(win.getByText('占用最大的 20 个文件')).toBeVisible()
  await expect(win.getByText('数据库维护')).toBeVisible()
})
