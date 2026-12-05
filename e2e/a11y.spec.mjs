/**
 * G-04：核心界面 axe 扫描 + 键盘路径冒烟。
 *
 * 只跑真实 Electron 产物；不把 axe 注入生产包，依赖仅在 e2e 侧。
 * 失败口径：critical / serious 级违规为 0；minor/moderate 允许先记录，
 * 避免一次引入几十条低优先级噪声让门禁失去意义。
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import axe from 'axe-core'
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
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-a11y-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
}, 120000)

test.afterAll(async () => {
  if (app) await app.close()
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
})

test('主界面 axe：critical/serious 违规为 0', async () => {
  const page = await getMainWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 15000
  })
  await page.evaluate(async () => {
    if (window.api?.preferences?.setOnboardingCompleted) {
      await window.api.preferences.setOnboardingCompleted()
    }
  })
  await page.waitForTimeout(600)

  // Electron 的 browserContext 不支持 newPage（AxeBuilder 默认会开空白页），
  // 直接把 axe-core 源码注入当前页再 run。
  await page.addScriptTag({ content: axe.source })
  const results = await page.evaluate(async () => {
    const root = document.getElementById('app') ?? document.body
    return await window.axe.run(root, { resultTypes: ['violations'] })
  })
  const blocking = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  )
  if (blocking.length > 0) {
    console.log(
      JSON.stringify(
        blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
        null,
        2
      )
    )
  }
  expect(blocking).toEqual([])
})

test('键盘：Tab 可达主操作，Ctrl+K 打开/关闭命令面板', async () => {
  const page = await getMainWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.keyboard.press('Tab')
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? '')
  expect(focusedTag).not.toBe('BODY')

  await page.keyboard.press('Control+K')
  await expect(page.getByText('导入：文件…')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('导入：文件…')).toBeHidden()
})
