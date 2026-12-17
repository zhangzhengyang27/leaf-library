/**
 * 工具箱页 (/tools) 真机 e2e：
 * 左侧栏入口 → 深链接面板（体检 / 插件 / 内嵌设置 / 开发脚本）→
 * 收藏与最近使用持久化 → Ctrl+K 命令直达。
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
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
  test.setTimeout(120000)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-tools-'))
  const libraryDir = join(userDataDir, 'lib')
  mkdirSync(join(libraryDir, 'images'), { recursive: true })
  writeFileSync(
    join(userDataDir, 'libraries.json'),
    JSON.stringify({
      activeLibraryId: 'e2e',
      libraries: [
        {
          id: 'e2e',
          name: 'e2e 工具库',
          path: libraryDir,
          legacy: false,
          createdAt: Date.now(),
          lastOpenedAt: Date.now()
        }
      ]
    })
  )

  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  await win.evaluate(() => window.api.preferences.setOnboardingCompleted())
  await win.reload()
  await win.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 30000
  })
})

test.afterAll(async () => {
  if (app) await app.close()
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
})

test('工具箱：侧栏入口、深链接与内嵌面板', async () => {
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  await win.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 30000
  })

  // 左侧栏固定入口「工具箱」
  await win.locator('aside').first().getByText('工具箱', { exact: true }).first().click()
  await win.waitForFunction(() => location.hash.includes('/tools'), undefined, { timeout: 10000 })
  await win.locator('.tools-page').waitFor({ state: 'visible', timeout: 10000 })
  await expect(win.locator('header h1').first()).toHaveText('相似查重')

  // 深链接：库体检内嵌
  await win.evaluate(() => {
    location.hash = '#/tools?tool=health'
  })
  await expect(win.locator('header h1').first()).toHaveText('库体检与存储分析')
  await expect(win.getByText('素材总数')).toBeVisible()
  await expect(win.getByText('数据库维护')).toBeVisible()

  // 插件中心分支：设置页签 + 打开管理面板入口
  await win.evaluate(() => {
    location.hash = '#/tools?tool=plugins'
  })
  await expect(win.locator('header h1').first()).toHaveText('插件中心')
  const openCenter = win.getByRole('button', { name: '打开插件中心' }).first()
  await expect(openCenter).toBeVisible()
  await openCenter.click()
  await expect(win.locator('[role="dialog"]').first()).toBeVisible({ timeout: 5000 })
  await win.keyboard.press('Escape')
  await expect(win.locator('[role="dialog"]').first()).toBeHidden({ timeout: 5000 })

  // 复用偏好设置页签：AI 模型与任务
  await win.evaluate(() => {
    location.hash = '#/tools?tool=ai'
  })
  await expect(win.locator('header h1').first()).toHaveText('AI 模型与任务')
  await expect(win.getByText('任务路由').first()).toBeVisible({ timeout: 10000 })

  // 工具页专属面板：开发者脚本速查
  await win.evaluate(() => {
    location.hash = '#/tools?tool=scripts'
  })
  await expect(win.locator('header h1').first()).toHaveText('开发脚本与文档')
  await expect(win.getByText('开发者工具与脚本')).toBeVisible()

  // 常用工具第一批：动作宏 / 批量整理 / 批量旋转与翻转 / 标签管理
  await win.evaluate(() => {
    location.hash = '#/tools?tool=actions'
  })
  await expect(win.locator('header h1').first()).toHaveText('动作宏')
  await expect(win.getByRole('button', { name: '建立动作' }).first()).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=batch-organize'
  })
  await expect(win.locator('header h1').first()).toHaveText('批量整理')
  await expect(win.getByText('批量整理已选素材')).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=transform'
  })
  await expect(win.locator('header h1').first()).toHaveText('批量旋转与翻转')
  await expect(win.getByRole('button', { name: '向左旋转 90°' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=tags'
  })
  await expect(win.locator('header h1').first()).toHaveText('标签管理')
  await expect(win.locator('button[title="新建标签"]')).toBeVisible()
  await expect(win.getByText('没有标签')).toBeVisible({ timeout: 10000 })
})

test('工具箱：收藏与最近使用持久化、Ctrl+K 直达', async () => {
  const win = await getMainWindow()
  await win.evaluate(() => {
    location.hash = '#/tools?tool=health'
  })
  await expect(win.locator('header h1').first()).toHaveText('库体检与存储分析')

  // 收藏当前工具 → 出现收藏分组
  await win.getByRole('button', { name: '收藏 库体检与存储分析' }).click()
  await expect(win.locator('[data-section="favorites"]')).toBeVisible()
  await expect(
    win.locator('[data-section="favorites"]').getByText('库体检与存储分析', { exact: true })
  ).toBeVisible()
  await expect(
    win.getByRole('button', { name: '取消收藏 库体检与存储分析' }).first()
  ).toHaveAttribute('aria-pressed', 'true')

  // 刷新后收藏仍在（localStorage 持久化）
  await win.reload()
  await win.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 30000
  })
  await win.locator('.tools-page').waitFor({ state: 'visible', timeout: 10000 })
  await expect(win.locator('[data-section="favorites"]')).toBeVisible()
  await expect(
    win.locator('[data-section="favorites"]').getByText('库体检与存储分析')
  ).toBeVisible()

  // 切换到另一个工具 → 最近使用出现且不重复收藏项
  await win.locator('[data-tool-id="stats"]').first().click()
  await expect(win.locator('header h1').first()).toHaveText('统计面板')
  await expect(win.locator('[data-section="recent"]')).toBeVisible()
  await expect(win.locator('[data-section="recent"]').getByText('统计面板')).toBeVisible()
  await expect(win.locator('[data-section="recent"]').getByText('库体检与存储分析')).toHaveCount(0)

  // Ctrl+K 命令面板直达具体工具
  await win.keyboard.press('Control+K')
  const paletteInput = win.locator('input[placeholder="搜索命令、跳转视图…"]')
  await expect(paletteInput).toBeVisible()
  await paletteInput.fill('工具：格式转换')
  await win.getByRole('button', { name: /工具：格式转换/ }).click()
  await win.waitForFunction(() => location.hash.includes('/tools?tool=convert'), undefined, {
    timeout: 10000
  })
  await expect(win.locator('header h1').first()).toHaveText('格式转换')
})
