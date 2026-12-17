/**
 * E-22：真实调用 rembg（u2netp）走主进程服务，产物回库为新素材。
 * 手动门：本机装 rembg 且缓存 u2netp 才跑；CI 无 Python 依赖时跳过。
 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import sharp from 'sharp'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT = join(__dirname, '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function findRembg() {
  if (process.env.LEAF_REMBG_BIN) return process.env.LEAF_REMBG_BIN
  try {
    return (
      execFileSync(process.platform === 'win32' ? 'where' : 'which', ['rembg'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true
      })
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean) ?? 'rembg'
    )
  } catch {
    return 'rembg'
  }
}
const REMBG = findRembg()
const SOURCE = join(ROOT, 'e2e/fixtures/ai-eval-real/images/cat-01.jpg')
test.setTimeout(120000)

let app = null
let userDataDir = null

test.beforeAll(async () => {
  if (!existsSync(REMBG)) test.skip(true, `未装 rembg：${REMBG}`)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  env.LEAF_REMBG_BIN = REMBG
  env.LEAF_REMBG_MODEL = 'u2netp'
  env.U2NET_HOME = join(ROOT, '.cache/rembg')
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-extedit-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    env
  })
  app.process().stdout?.on('data', (d) => console.log('[app]', String(d).trim()))
  app.process().stderr?.on('data', (d) => console.log('[app!]', String(d).trim()))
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

test('E-22 rembg 抠图产物回库为带 alpha 的新素材', async () => {
  const win = await app.firstWindow()
  const photo = await win.evaluate(async (source) => window.api.photos.add(source), SOURCE)
  expect(photo?.id).toBeTruthy()

  const result = await win.evaluate(
    async (id) => window.api.photos.runExternalEdit(id, 'rembg'),
    photo.id
  )
  console.log('[external-edit]', JSON.stringify(result))
  expect(result.ok).toBe(true)
  expect(result.photoId).toBeTruthy()
  expect(result.outputPath && existsSync(result.outputPath)).toBe(true)

  const meta = await sharp(result.outputPath).metadata()
  expect(meta.width).toBeGreaterThan(0)
  expect(meta.height).toBeGreaterThan(0)
  expect(meta.channels).toBe(4)

  const created = await win.evaluate(async (id) => window.api.photos.getById(id), result.photoId)
  expect(created?.tags ?? []).toContain('AI编辑')
})
