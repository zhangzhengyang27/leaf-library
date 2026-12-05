/**
 * F-14 · 双屏演示者视图真机验收（单屏环境跑窗口化分支）
 *
 * 这条测的是两个独立 BrowserWindow 的通道：
 * 主窗口 open/update → presenter:state → 演示者窗口渲染；
 * 演示者窗口 command → presenter:command → 主窗口回调。
 * 单屏机器上断言 displayCount=1、fullscreen=false，不伪造双屏。
 *
 * 用法：pnpm build && pnpm exec playwright test e2e/presenter-view.spec.mjs
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')

let app = null
let userDataDir = null
let libraryDir = null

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
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-presenter-e2e-'))
  libraryDir = mkdtempSync(join(tmpdir(), 'leaf-presenter-lib-'))
  mkdirSync(join(libraryDir, 'images'), { recursive: true })
  writeFileSync(
    join(userDataDir, 'libraries.json'),
    JSON.stringify({
      activeLibraryId: 'probe',
      libraries: [
        {
          id: 'probe',
          name: '演示探针库',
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
  for (const d of [userDataDir, libraryDir]) {
    if (d) rmSync(d, { recursive: true, force: true })
  }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function makeJpg(path, color) {
  await sharp({
    create: { width: 800, height: 600, channels: 3, background: color }
  })
    .jpeg()
    .toFile(path)
  return path
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function importOne(page, dir, name, color) {
  const src = await makeJpg(join(dir, name), color)
  await page.evaluate(async (p) => await window.api.photos.importPaths([p]), src)
  return src
}

test('检测到第二块屏时，演示者窗口走全屏分支', async () => {
  test.setTimeout(180_000)
  const page = await launch()
  try {
    // 单屏 CI/本机没有第二块物理屏：临时把 screen.getAllDisplays 伪装成双屏，
    // 只验证主进程的「有第二块屏 → setBounds + 全屏」分支，不伪造副屏像素。
    await app.evaluate(({ screen }) => {
      const displays = screen.getAllDisplays()
      const base = displays[0]
      const fake = {
        ...base,
        id: 9999,
        internal: false,
        bounds: {
          x: base.bounds.x + base.bounds.width,
          y: base.bounds.y,
          width: 1280,
          height: 720
        },
        workArea: {
          x: base.bounds.x + base.bounds.width,
          y: base.bounds.y,
          width: 1280,
          height: 720
        }
      }
      screen.getAllDisplays = () => [...displays, fake]
    })

    const opened = await page.evaluate(
      async () =>
        await window.api.presenter.open({
          photoId: 'probe',
          title: '双屏探针',
          index: 0,
          total: 1,
          imageUrl: '',
          nextTitle: '',
          playing: false,
          intervalMs: 3000
        })
    )
    expect(opened.ok).toBe(true)
    expect(opened.displayCount).toBe(2)
    expect(opened.fullscreen).toBe(true)
    await expect
      .poll(
        () =>
          app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().some((w) => w.isFullScreen())
          ),
        {
          timeout: 15_000,
          intervals: [300]
        }
      )
      .toBe(true)
    await page.evaluate(async () => await window.api.presenter.close())
  } finally {
    await closeApp()
  }
})

test('主窗口推送状态，演示者窗口渲染并回传 next/close 命令', async () => {
  test.setTimeout(240_000)
  const page = await launch()
  try {
    await importOne(page, libraryDir, 'a.jpg', { r: 200, g: 30, b: 30 })
    await importOne(page, libraryDir, 'b.jpg', { r: 30, g: 30, b: 200 })
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos).length)
          ),
        { timeout: 40_000, intervals: [500] }
      )
      .toBe(2)
    const photos = await page.evaluate(() =>
      window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos))
    )
    const first = photos[0]
    const second = photos[1]

    // 在主窗口挂一个命令记录器，验证 presenter → 主窗口的回传通道
    await page.evaluate(() => {
      window.__presenterCommands = []
      window.__offPresenterCmd = window.api.presenter.onCommand((cmd) => {
        window.__presenterCommands.push(cmd)
      })
    })

    const opened = await page.evaluate(
      async ([p, next]) =>
        await window.api.presenter.open({
          photoId: p.id,
          title: p.fileName,
          index: 0,
          total: 2,
          imageUrl: `thumb://1024/${p.id}`,
          nextTitle: next.fileName,
          playing: false,
          intervalMs: 3000
        }),
      [first, second]
    )
    expect(opened.ok).toBe(true)
    expect(opened.displayCount).toBe(1)
    expect(opened.fullscreen).toBe(false)

    // 等第二个窗口出现，并按 hash 路由认出演示者窗口
    await expect.poll(() => app.windows().length, { timeout: 30_000, intervals: [300] }).toBe(2)
    const presenter = app.windows().find((w) => w.url().includes('#/presenter'))
    expect(
      presenter,
      `窗口 URL：${app
        .windows()
        .map((w) => w.url())
        .join(' | ')}`
    ).toBeTruthy()
    await presenter.waitForLoadState('domcontentloaded')
    await expect(presenter.locator('text=演示者视图 · 第二屏')).toBeVisible({ timeout: 20_000 })
    await expect(presenter.locator(`text=${first.fileName}`).first()).toBeVisible()
    // 图片真的解码出来了（thumb:// 协议在第二个窗口同样可用）
    await expect
      .poll(
        () =>
          presenter
            .locator('img')
            .first()
            .evaluate((img) => img.naturalWidth),
        { timeout: 20_000, intervals: [300] }
      )
      .toBeGreaterThan(0)

    // 主窗口更新 → 演示者窗口跟着变
    await page.evaluate(
      async ([, next]) =>
        await window.api.presenter.update({
          photoId: next.id,
          title: next.fileName,
          index: 1,
          total: 2,
          imageUrl: `thumb://1024/${next.id}`,
          nextTitle: '',
          playing: true,
          intervalMs: 5000
        }),
      [first, second]
    )
    await expect(presenter.locator(`text=${second.fileName}`).first()).toBeVisible({
      timeout: 10_000
    })
    await expect(presenter.locator('text=2 / 2').first()).toBeVisible()

    // 演示者窗口按钮 → 主窗口 onCommand 回调
    await presenter.getByTitle('下一张（→）').click()
    await presenter
      .getByTitle('暂停（空格）')
      .click()
      .catch(() => {})
    await expect.poll(() => page.evaluate(() => window.__presenterCommands)).toContain('next')

    const beforeClose = app.windows().length
    await presenter.getByTitle('退出演示者视图（Esc）').click()
    await expect.poll(() => app.windows().length, { timeout: 15_000 }).toBe(beforeClose - 1)
  } finally {
    await closeApp()
  }
})
