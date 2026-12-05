/**
 * C-11：真实显示器枚举（不 mock screen）。多屏/DPI/HDR 矩阵仍需真机，
 * 这里至少锁住“系统给了什么、我们读到了什么”，出问题时能和截图日志对照。
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import sharp from 'sharp'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT = join(__dirname, '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')
test.setTimeout(60000)

let app = null
let userDataDir = null

test.beforeAll(async () => {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-display-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
  await app.firstWindow()
}, 120000)

test.afterAll(async () => {
  if (app) {
    await Promise.race([
      app.close().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ])
  }
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
}, 15000)

test('C-11 真实显示器枚举：尺寸/缩放/旋转可读', async () => {
  const displays = await app.evaluate(({ screen }) =>
    screen.getAllDisplays().map((d) => ({
      id: d.id,
      bounds: d.bounds,
      workArea: d.workArea,
      scaleFactor: d.scaleFactor,
      rotation: d.rotation,
      internal: d.internal
    }))
  )
  console.log('[display]', JSON.stringify(displays))
  expect(displays.length).toBeGreaterThanOrEqual(1)
  for (const d of displays) {
    expect(d.bounds.width).toBeGreaterThan(0)
    expect(d.bounds.height).toBeGreaterThan(0)
    expect(d.scaleFactor).toBeGreaterThan(0)
    expect([0, 90, 180, 270]).toContain(d.rotation)
  }
})

test('C-11 截图入口能在真实显示器上建出全屏选区窗', async () => {
  const before = app.windows().length
  const clicked = await app.evaluate(({ Menu, BrowserWindow }) => {
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
    const walk = (items) => {
      for (const item of items) {
        if (item.label === '截图' && typeof item.click === 'function') {
          item.click(item, BrowserWindow.getFocusedWindow(), {})
          return true
        }
        if (item.submenu && walk(item.submenu.items)) return true
      }
      return false
    }
    return walk(Menu.getApplicationMenu()?.items ?? [])
  })
  expect(clicked).toBe(true)
  const deadline = Date.now() + 10000
  while (app.windows().length <= before && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200))
  }
  expect(app.windows().length).toBeGreaterThan(before)
  const overlay = app.windows().at(-1)
  const info = await overlay.evaluate(() => ({
    title: document.title,
    href: location.href,
    w: window.screen.width,
    h: window.screen.height,
    dpr: window.devicePixelRatio
  }))
  console.log('[screenshot-overlay]', JSON.stringify(info))
  expect(info.w).toBeGreaterThan(0)
  expect(info.h).toBeGreaterThan(0)
})

test('C-11 真实屏幕框选→入库：产出一张 400×300 截图素材', async () => {
  const overlay = app.windows().at(-1)
  await overlay.waitForLoadState('domcontentloaded')
  await overlay.waitForTimeout(500)
  // 拖一个 400×300 的选区（屏幕坐标 200,200 → 600,500）
  await overlay.mouse.move(200, 200)
  await overlay.mouse.down()
  await overlay.mouse.move(600, 500, { steps: 12 })
  await overlay.mouse.up()
  await overlay.waitForTimeout(500)
  const okButton = overlay.locator('[title="入库（Enter）"]').first()
  if (await okButton.isVisible().catch(() => false)) await okButton.dispatchEvent('click')
  else await overlay.keyboard.press('Enter')
  await overlay.waitForTimeout(3000)

  console.log('[userData]', userDataDir)
  const pngs = []
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name)
      if (ent.isDirectory()) walk(p)
      else if (/\.png$/i.test(ent.name)) pngs.push(p)
    }
  }
  walk(userDataDir)
  console.log('[pngs]', JSON.stringify(pngs))

  const shot = pngs.find((p) => /screenshots[\\/]/.test(p))
  expect(shot, '截图应通过 applyEsCapture 落盘').toBeTruthy()
  const meta = await sharp(shot).metadata()
  console.log('[screenshot-size]', meta.width, meta.height)
  expect(meta.width).toBeGreaterThanOrEqual(390)
  expect(meta.height).toBeGreaterThanOrEqual(290)
})
