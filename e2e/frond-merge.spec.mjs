/**
 * Frond 合并回归（Phase 4/6）：设置页统一信息架构 + `/ai` 主入口可用。
 *
 * 覆盖：
 * 1. 设置 › MCP 工具：本地服务端（Leaf）与外部客户端（Frond）同页分区展示
 * 2. 设置 › 隐私与数据：日志模式与本地崩溃报告开关已收口到隐私页
 * 3. 左侧搜索框同时命中页签与具体设置项，点击设置项跳到对应页签/锚点
 * 4. 主窗口 `/ai` 对话页渲染正常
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

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无法写 TS 返回类型
const openReadyShell = async (page) => {
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 15000
  })
  await page.evaluate(async () => {
    if (window.api?.preferences?.setOnboardingCompleted) {
      await window.api.preferences.setOnboardingCompleted()
    }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 15000
  })
  await page.waitForTimeout(400)
}

test.beforeAll(async () => {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-frond-merge-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
}, 120000)

test.afterAll(async () => {
  if (app) await app.close()
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
})

test('MCP 设置页统一本地服务端与外部客户端', async () => {
  const page = await getMainWindow()
  await openReadyShell(page)
  await page.evaluate(() => {
    location.hash = '#/settings?tab=mcp'
  })
  await page.waitForSelector('[data-testid="settings-mcp"]', { timeout: 10000 })
  const text = await page.locator('[data-testid="settings-mcp"]').innerText()
  expect(text).toContain('本地 MCP 服务端（Leaf）')
  expect(text).toContain('外部 MCP 客户端（连接工具服务器）')
  expect(text).toContain('MCP 最小权限 Token')
  expect(text).toContain('鉴权与来源')
})

test('隐私与数据页统一上报开关，设置项搜索可跳转锚点', async () => {
  const page = await getMainWindow()
  await openReadyShell(page)
  await page.evaluate(() => {
    location.hash = '#/settings?tab=privacy'
  })
  // 设置页签在挂载时读取 ?tab=，换页签后重载一次保证深链路径被完整验证
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="privacy-diagnostics"]', { timeout: 10000 })
  const diag = await page.locator('[data-testid="privacy-diagnostics"]').innerText()
  expect(diag).toContain('上报与诊断')
  expect(diag).toContain('本地崩溃报告（默认关闭）')

  const search = page.locator('aside input[placeholder="搜索…"]')
  await search.fill('备份')
  await page.waitForTimeout(200)
  const item = page.locator('aside button[title="常用 › 自动备份与恢复"]')
  await expect(item).toBeVisible()
  await item.click()
  await page.waitForTimeout(300)
  await expect(page.locator('#settings-backup')).toBeVisible()
})

test('/ai 对话页可直达并渲染', async () => {
  const page = await getMainWindow()
  await openReadyShell(page)
  await page.evaluate(() => {
    location.hash = '#/ai'
  })
  await page.waitForFunction(() => document.body.innerText.includes('AI 对话'), undefined, {
    timeout: 10000
  })
  const text = await page.locator('body').innerText()
  expect(text).toContain('AI 对话')
  expect(text).toContain('上下文')
})
