/**
 * 工具箱页 (/tools) 真机 e2e：
 * 左侧栏入口 → 深链接面板（体检 / 插件 / 内嵌设置 / 开发脚本）→
 * 收藏与最近使用持久化 → Ctrl+K 命令直达 → 媒体工具面板与真机执行。
 */
/* eslint-disable @typescript-eslint/explicit-function-return-type -- .mjs 无法写 TS 返回类型 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT = join(__dirname, '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')
const require = createRequire(import.meta.url)

let app = null
let userDataDir = null
let sourcesDir = null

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
  sourcesDir = join(userDataDir, 'sources')
  mkdirSync(sourcesDir, { recursive: true })
  // 生成媒体工具箱真机执行用样本：一张 PNG + 一段 1 秒 MP4（内置 FFmpeg 合成，不依赖外部素材）
  const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path
  execFileSync(ffmpegPath, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=orange:s=160x120:d=1:r=10',
    '-frames:v',
    '1',
    join(sourcesDir, 'sample.png')
  ])
  execFileSync(ffmpegPath, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=160x120:d=1:r=10',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-shortest',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    join(sourcesDir, 'sample.mp4')
  ])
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

  // 媒体工具面板：图片处理与音视频处理分类
  await win.evaluate(() => {
    location.hash = '#/tools?tool=image-compress'
  })
  await expect(win.locator('header h1').first()).toHaveText('图片压缩')
  await expect(win.getByRole('button', { name: '压缩并生成副本' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=image-resize'
  })
  await expect(win.locator('header h1').first()).toHaveText('图片尺寸调整')
  await expect(win.getByRole('button', { name: '调整尺寸并生成副本' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=privacy-clean'
  })
  await expect(win.locator('header h1').first()).toHaveText('隐私与元数据清理')
  await expect(win.getByRole('button', { name: '清理并生成副本' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=video-compress'
  })
  await expect(win.locator('header h1').first()).toHaveText('视频压缩')
  await expect(win.getByRole('button', { name: '压缩并生成副本' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=audio-convert'
  })
  await expect(win.locator('header h1').first()).toHaveText('音频转码')
  await expect(win.getByRole('button', { name: '转码并生成副本' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=extract-audio'
  })
  await expect(win.locator('header h1').first()).toHaveText('视频提取音频')
  await expect(win.getByRole('button', { name: '提取音频', exact: true })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=extract-frame'
  })
  await expect(win.locator('header h1').first()).toHaveText('视频截帧')
  await expect(win.getByRole('button', { name: '截取画面' })).toBeVisible()

  await win.evaluate(() => {
    location.hash = '#/tools?tool=video-to-gif'
  })
  await expect(win.locator('header h1').first()).toHaveText('视频转 GIF')
  await expect(win.getByRole('button', { name: '生成 GIF' })).toBeVisible()
})

test('工具箱媒体处理：图片压缩与视频截帧真机执行并入库', async () => {
  test.setTimeout(120_000)
  const win = await getMainWindow()
  await win.evaluate(
    async (paths) => await window.api.photos.importPaths(paths),
    [join(sourcesDir, 'sample.png'), join(sourcesDir, 'sample.mp4')]
  )
  await win.reload()
  await win.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 30000
  })
  await win.evaluate(() => {
    location.hash = '#/photos'
  })
  await win.waitForFunction(
    () => document.querySelectorAll('[data-photo-id]').length >= 2,
    undefined,
    {
      timeout: 20000
    }
  )

  const cardByText = (text) => win.locator('[data-photo-id]').filter({ hasText: text }).first()

  // 图片压缩：右键卡片会走 replaceSelection 选中该素材；关闭右键菜单后进入工具页
  await cardByText('sample.png').click({ button: 'right' })
  await win.keyboard.press('Escape')
  await win.waitForTimeout(250)
  await win.evaluate(() => {
    location.hash = '#/tools?tool=image-compress'
  })
  await expect(win.locator('header h1').first()).toHaveText('图片压缩')
  await expect(win.getByText('可处理 1 项')).toBeVisible({ timeout: 5000 })
  const compressBtn = win.getByRole('button', { name: '压缩并生成副本' })
  await expect(compressBtn).toBeEnabled({ timeout: 10000 })
  await compressBtn.click()
  const result1 = win.locator('[data-testid="media-tool-result"]')
  await expect(result1).toContainText('已生成 1 个副本', { timeout: 30000 })
  await expect(result1).toContainText('sample-compressed.png')

  const convertedDir = join(userDataDir, 'lib', 'converted')
  expect(existsSync(convertedDir)).toBe(true)
  expect(readdirSync(convertedDir).some((name) => name.startsWith('sample-compressed'))).toBe(true)

  // 视频截帧
  await win.evaluate(() => {
    location.hash = '#/photos'
  })
  await win.waitForFunction(
    () => document.querySelectorAll('[data-photo-id]').length >= 2,
    undefined,
    {
      timeout: 15000
    }
  )
  await cardByText('sample.mp4').click({ button: 'right' })
  await win.keyboard.press('Escape')
  await win.waitForTimeout(250)
  await win.evaluate(() => {
    location.hash = '#/tools?tool=extract-frame'
  })
  await expect(win.locator('header h1').first()).toHaveText('视频截帧')
  await expect(win.getByText('可处理 1 项')).toBeVisible({ timeout: 5000 })
  const frameBtn = win.getByRole('button', { name: '截取画面' })
  await expect(frameBtn).toBeEnabled({ timeout: 10000 })
  await frameBtn.click()
  const result2 = win.locator('[data-testid="media-tool-result"]')
  await expect(result2).toContainText('已生成 1 个副本', { timeout: 30000 })
  await expect(result2).toContainText('sample-frame.jpg')
  expect(readdirSync(convertedDir).some((name) => name.endsWith('.jpg'))).toBe(true)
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
