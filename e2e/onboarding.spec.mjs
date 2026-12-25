/**
 * A-03 / D-044：首启 6 步向导真实 Electron 冒烟。
 * 临时 userData 保证 onboarding 未完成；只点按钮与断言文案，不依赖素材。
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
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-onboarding-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
}, 120000)

test.afterAll(async () => {
  if (app) await app.close()
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
})

test('首启向导六步可走通并标记完成', async () => {
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  await expect(win.getByText('欢迎使用 Leaf')).toBeVisible({ timeout: 15000 })
  await expect(win.getByText('把散落的素材收成一册')).toBeVisible()
  await expect(win.getByText('1 / 6 · 欢迎')).toBeVisible()

  await win.getByRole('button', { name: '开始设置' }).click()
  await expect(win.getByText('先放进第一份素材')).toBeVisible()

  await win.getByRole('button', { name: '稍后导入' }).click()
  await expect(win.getByText('建第一个智能文件夹')).toBeVisible()

  await win.getByRole('button', { name: '稍后整理' }).click()
  await expect(win.getByText('随手把网页图片收进素材库')).toBeVisible()

  await win.getByRole('button', { name: '稍后再说' }).click()
  await expect(win.getByText('AI 是可选增强，不配也能用')).toBeVisible()

  await win.getByRole('button', { name: '下一步', exact: true }).click()
  await expect(win.getByRole('heading', { name: '准备就绪', exact: true })).toBeVisible()
  await expect(win.getByText('6 / 6 · 准备就绪')).toBeVisible()

  const beforeDone = await win.evaluate(() => window.api.preferences.isOnboardingCompleted())
  expect(beforeDone).toBe(false)

  await win.getByRole('button', { name: '开始使用' }).click()
  await expect(win.locator('[data-test="onboarding-wizard"]')).toBeHidden({ timeout: 10000 })
  const done = await win.evaluate(() => window.api.preferences.isOnboardingCompleted())
  expect(done).toBe(true)
})
