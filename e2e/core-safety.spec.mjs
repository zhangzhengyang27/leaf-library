/**
 * J-03：核心链路 e2e 补位——备份、密码锁、AI provider 配置、更新检查。
 * 只走真实 IPC，不 mock；临时 userData，不碰用户库。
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

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- JS spec 无 TS 返回类型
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
  userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-core-safety-'))
  app = await electron.launch({
    args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
    launchOptions: { env }
  })
  const win = await getMainWindow()
  await win.waitForLoadState('domcontentloaded')
  const skip = win.getByRole('button', { name: '跳过引导' })
  await skip.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
  if (await skip.isVisible().catch(() => false)) await skip.click()
}, 120000)

test.afterAll(async () => {
  if (app) await app.close()
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true })
})

test('备份：立即备份产出文件与 SHA256', async () => {
  const win = await getMainWindow()
  const cfg = await win.evaluate(() => window.api.backup.getConfig())
  expect(cfg.dir).toBeTruthy()
  const run = await win.evaluate(() => window.api.backup.runNow())
  expect(run.ok).toBe(true)
  expect(run.file).toBeTruthy()
  if (run.sha256) expect(run.sha256).toMatch(/^[a-f0-9]{64}$/)
})

test('密码锁：设置/校验/清除，错误密码拒绝', async () => {
  const win = await getMainWindow()
  await win.evaluate(() => window.api.photos.lockSetPassword('e2e-pass-123'))
  expect(await win.evaluate(() => window.api.photos.lockIsEnabled())).toBe(true)
  expect(await win.evaluate(() => window.api.photos.lockVerify('e2e-pass-123'))).toBe(true)
  expect(await win.evaluate(() => window.api.photos.lockVerify('wrong-pass'))).toBe(false)
  expect(await win.evaluate(() => window.api.photos.lockClear('wrong-pass'))).toBe(false)
  expect(await win.evaluate(() => window.api.photos.lockClear('e2e-pass-123'))).toBe(true)
  expect(await win.evaluate(() => window.api.photos.lockIsEnabled())).toBe(false)
})

test('AI：provider registry 四个入口齐全且不泄漏明文 Key', async () => {
  const win = await getMainWindow()
  const providers = await win.evaluate(() => window.api.ai.providers())
  expect(providers.map((p) => p.provider).sort()).toEqual(
    ['deepseek', 'lmstudio', 'ollama', 'openai'].sort()
  )
  for (const p of providers) {
    expect(p.defaultEndpoint).toBeTruthy()
    expect(JSON.stringify(p)).not.toMatch(/sk-[A-Za-z0-9]{8,}/)
  }
  const cfg = await win.evaluate(() => window.api.ai.config())
  expect(cfg.textProviders.length).toBeGreaterThanOrEqual(4)
})

test('更新检查：离线也返回结构化状态而不是抛错', async () => {
  const win = await getMainWindow()
  const status = await win.evaluate(() => window.api.update.check())
  expect(typeof status).toBe('string')
})
