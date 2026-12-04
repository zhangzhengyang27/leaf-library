/**
 * A-03：首启 3 步向导真实 Electron 冒烟。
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

test('首启向导三步可走通，创建智能文件夹后标记完成', async () => {
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  await expect(win.getByText('欢迎使用 Leaf')).toBeVisible({ timeout: 15000 })
  await expect(win.getByText('先放进第一份素材')).toBeVisible()

  await win.getByRole('button', { name: '稍后导入' }).click()
  await expect(win.getByText('建第一个智能文件夹')).toBeVisible()

  await win.getByRole('button', { name: '去创建智能文件夹' }).click()
  await expect(
    win.getByRole('banner').getByText('新增智能文件夹', { exact: true })
  ).toBeVisible({ timeout: 10000 })

  const done = await win.evaluate(() => window.api.preferences.isOnboardingCompleted())
  expect(done).toBe(true)
})
