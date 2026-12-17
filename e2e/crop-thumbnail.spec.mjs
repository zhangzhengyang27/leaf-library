/**
 * F-12 · 非破坏裁切封面真机验收
 *
 * 断言的是单测碰不到的三件事：
 * 1. IPC 归一化框 → sharp 真裁出 1024×1024 custom.jpg；
 * 2. sidecar `<库>/crops/<id>.json` 落盘，参数可审计/可重放；
 * 3. 原图字节不动；clear 后 sidecar 与 custom.jpg 一起消失，回落到原缩略图。
 *
 * 用法：pnpm build && pnpm exec playwright test e2e/crop-thumbnail.spec.mjs
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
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
        /* 窗口可能已关闭 */
      }
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  return app.firstWindow()
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function launch() {
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-crop-e2e-'))
  libraryDir = mkdtempSync(join(tmpdir(), 'leaf-crop-lib-'))
  mkdirSync(join(libraryDir, 'images'), { recursive: true })
  writeFileSync(
    join(userDataDir, 'libraries.json'),
    JSON.stringify({
      activeLibraryId: 'probe',
      libraries: [
        {
          id: 'probe',
          name: '裁切探针库',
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

/** 左半红、右半蓝的 400×200 图：裁左半后必须是纯红，能证明真的按框裁了 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function makeSplitImage(path) {
  const w = 400
  const h = 200
  const px = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      if (x < w / 2) {
        px[i] = 220
        px[i + 1] = 30
        px[i + 2] = 30
      } else {
        px[i] = 30
        px[i + 1] = 30
        px[i + 2] = 220
      }
    }
  }
  await sharp(px, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 96 })
    .toFile(path)
  return path
}

/** 同上，但写 EXIF orientation=6：预览会转成 200×400，裁切坐标也应按摆正后算 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function makeOrientedSplitImage(path) {
  const w = 400
  const h = 200
  const px = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      if (x < w / 2) {
        px[i] = 220
        px[i + 1] = 30
        px[i + 2] = 30
      } else {
        px[i] = 30
        px[i + 1] = 30
        px[i + 2] = 220
      }
    }
  }
  await sharp(px, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 96 })
    .withMetadata({ orientation: 6 })
    .toFile(path)
  return path
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- .mjs 无 TS 返回类型
async function waitProcessed(page, id) {
  await expect
    .poll(
      () =>
        page.evaluate(
          async (pid) => window.api.photos.getById(pid).then((x) => x?.thumbStatus ?? -1),
          id
        ),
      { timeout: 60_000, intervals: [400] }
    )
    .toBe(1)
}

test('裁切框可移动、可拖边角缩放，不误改选区', async () => {
  test.setTimeout(240_000)
  const page = await launch()
  const src = await makeSplitImage(join(libraryDir, 'split.jpg'))
  try {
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
    // IPC 直导不触发渲染层池子刷新 → reload 让网格从库里读
    await page.reload()
    await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
      timeout: 25_000
    })
    const card = page.locator('[data-photo-id]').first()
    await card.waitFor({ timeout: 20_000 })
    await card.dblclick()
    await page.locator('.photo-preview .preview-stage img').waitFor({ timeout: 20_000 })
    await page.locator('button[title^="裁切封面"]').click()
    const stage = page.locator('[data-testid="crop-stage"]')
    await stage.waitFor({ timeout: 10_000 })
    const stageImg = stage.locator('img')
    await expect
      .poll(() => stageImg.evaluate((el) => el.complete && el.naturalWidth > 0), {
        timeout: 15_000,
        intervals: [200]
      })
      .toBe(true)
    // 等图片撑开舞台后再取坐标，否则会按 0 尺寸拖拽
    await expect.poll(async () => (await stage.boundingBox())?.width ?? 0).toBeGreaterThan(0)
    const sb = await stage.boundingBox()
    expect(sb).not.toBeNull()

    // 拖出 40%×40% 的初始框
    await page.mouse.move(sb.x + sb.width * 0.1, sb.y + sb.height * 0.1)
    await page.mouse.down()
    await page.mouse.move(sb.x + sb.width * 0.5, sb.y + sb.height * 0.5)
    await page.mouse.up()
    const box = page.locator('[data-testid="crop-box"]')
    await expect(box).toBeVisible()
    await expect(page.getByText('选区 40% × 40%')).toBeVisible()
    const beforeMove = await box.boundingBox()

    // 拖动框体：位置变化，尺寸不变
    await page.mouse.move(beforeMove.x + beforeMove.width / 2, beforeMove.y + beforeMove.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      beforeMove.x + beforeMove.width / 2 + sb.width * 0.1,
      beforeMove.y + beforeMove.height / 2
    )
    await page.mouse.up()
    const afterMove = await box.boundingBox()
    expect(afterMove.x).toBeGreaterThan(beforeMove.x + sb.width * 0.05)
    expect(Math.abs(afterMove.width - beforeMove.width)).toBeLessThan(2)

    // 拖右下角：宽高一起变大
    const se = box.locator('[data-handle="se"]')
    const handle = await se.boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      handle.x + handle.width / 2 + sb.width * 0.1,
      handle.y + handle.height / 2 + sb.height * 0.1
    )
    await page.mouse.up()
    const afterResize = await box.boundingBox()
    expect(afterResize.width).toBeGreaterThan(afterMove.width + sb.width * 0.05)
    expect(afterResize.height).toBeGreaterThan(afterMove.height + sb.height * 0.05)
  } finally {
    await closeApp()
  }
})

test('按框裁切生成 1024 方图 + sidecar；原图不动，clear 可恢复', async () => {
  test.setTimeout(240_000)
  const page = await launch()
  const src = await makeSplitImage(join(libraryDir, 'split.jpg'))
  const srcBytes = readFileSync(src)
  try {
    await page.evaluate(async (p) => await window.api.photos.importPaths([p]), src)
    const id = await page.evaluate(() =>
      window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos)[0]?.id ?? '')
    )
    expect(id).not.toBe('')
    await waitProcessed(page, id)

    const original = await page.evaluate(async (pid) => window.api.photos.getById(pid), id)
    const r = await page.evaluate(
      async (pid) => await window.api.photos.setCropThumbnail(pid, { x: 0, y: 0, w: 0.5, h: 1 }),
      id
    )
    expect(r.ok, r.error ?? '').toBe(true)
    expect(r.rect).toEqual({ x: 0, y: 0, w: 0.5, h: 1 })

    // 原图不变（裁切是非破坏的）
    expect(readFileSync(original.filePath).equals(srcBytes)).toBe(true)

    const sidecarPath = join(libraryDir, 'crops', `${id}.json`)
    expect(existsSync(sidecarPath), sidecarPath).toBe(true)
    const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'))
    expect(sidecar.rect).toEqual({ x: 0, y: 0, w: 0.5, h: 1 })
    expect([sidecar.sourceWidth, sidecar.sourceHeight]).toEqual([400, 200])

    // custom.jpg 必须存在且真的是 1024×1024；左半红裁出来应该是红的
    const thumbDir = join(libraryDir, 'thumbs', id)
    const customPath = join(thumbDir, 'custom.jpg')
    expect(existsSync(customPath), customPath).toBe(true)
    const meta = await sharp(customPath).metadata()
    expect([meta.width, meta.height]).toEqual([1024, 1024])
    const { channels } = await sharp(customPath).stats()
    const means = channels.map((c) => c.mean)
    expect(means[0]).toBeGreaterThan(150)
    expect(means[2]).toBeLessThan(100)
    expect(statSync(customPath).size).toBeGreaterThan(1000)

    // getCropThumbnail 读回 sidecar
    const got = await page.evaluate(async (pid) => window.api.photos.getCropThumbnail(pid), id)
    expect(got.rect).toEqual({ x: 0, y: 0, w: 0.5, h: 1 })

    // clear：sidecar 与 custom.jpg 都消失
    const c = await page.evaluate(async (pid) => window.api.photos.clearCropThumbnail(pid), id)
    expect(c.ok).toBe(true)
    expect(existsSync(sidecarPath)).toBe(false)
    expect(existsSync(customPath)).toBe(false)
    // clear 会同时清掉两档缓存，下次请求 thumb:// 时按原图重建（不需要手动刷新）
    await page.evaluate(
      (pid) =>
        new Promise((resolve, reject) => {
          const img = new Image()
          img.onload = () => resolve(img.naturalWidth)
          img.onerror = () => reject(new Error('thumb reload failed'))
          img.src = `thumb://1024/${pid}`
        }),
      id
    )
    expect(existsSync(join(thumbDir, '1024.jpg'))).toBe(true)
  } finally {
    await closeApp()
  }
})

test('EXIF orientation=6 按摆正后的画面裁切，而不是按原始存储方向', async () => {
  test.setTimeout(240_000)
  const page = await launch()
  const src = await makeOrientedSplitImage(join(libraryDir, 'oriented.jpg'))
  const meta0 = await sharp(src).metadata()
  expect(meta0.orientation).toBe(6)
  try {
    await page.evaluate(async (p) => await window.api.photos.importPaths([p]), src)
    const id = await page.evaluate(() =>
      window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos)[0]?.id ?? '')
    )
    expect(id).not.toBe('')
    await waitProcessed(page, id)

    // 摆正后是 200×400，上半是原来的左半（红），下半是右半（蓝）
    const r = await page.evaluate(
      async (pid) => await window.api.photos.setCropThumbnail(pid, { x: 0, y: 0, w: 1, h: 0.5 }),
      id
    )
    expect(r.ok, r.error ?? '').toBe(true)
    const sidecar = JSON.parse(readFileSync(join(libraryDir, 'crops', `${id}.json`), 'utf8'))
    expect([sidecar.sourceWidth, sidecar.sourceHeight]).toEqual([200, 400])

    const { channels } = await sharp(join(libraryDir, 'thumbs', id, 'custom.jpg')).stats()
    const means = channels.map((c) => c.mean)
    expect(means[0]).toBeGreaterThan(150)
    expect(means[2]).toBeLessThan(100)
  } finally {
    await closeApp()
  }
})

test('非法框在 IPC 层被拒绝：0 面积、越界、非数字', async () => {
  test.setTimeout(180_000)
  const page = await launch()
  const src = await makeSplitImage(join(libraryDir, 'split.jpg'))
  try {
    await page.evaluate(async (p) => await window.api.photos.importPaths([p]), src)
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos).length)
          ),
        { timeout: 40_000, intervals: [800] }
      )
      .toBe(1)
    const id = await page.evaluate(() =>
      window.api.photos.getByDateSection().then((s) => s.flatMap((x) => x.photos)[0].id)
    )
    for (const bad of [
      { x: 0, y: 0, w: 0, h: 1 },
      { x: 1.2, y: 0, w: 0.4, h: 1 },
      { x: 0, y: 0, w: 'x', h: 1 },
      null
    ]) {
      await expect(
        page.evaluate(
          async ([pid, rect]) => await window.api.photos.setCropThumbnail(pid, rect),
          [id, bad]
        ),
        JSON.stringify(bad)
      ).rejects.toThrow(/IPC_INVALID_ARGS photos:setCropThumbnail/)
    }
    await expect(
      page.evaluate(async () => await window.api.photos.clearCropThumbnail('../../x'))
    ).rejects.toThrow(/IPC_INVALID_ARGS photos:clearCropThumbnail/)
    expect(existsSync(join(libraryDir, 'crops'))).toBe(false)
  } finally {
    await closeApp()
  }
})
