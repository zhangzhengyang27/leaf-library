/**
 * 右键菜单 · 按素材类型裁剪与纯类型多选批量动作（真机）
 *
 * 验证 0d226f4 / d78e0c3 / 78385bc 三条提交构成的完整口径：
 * - 单选音频/字体/书签/Office 只显示自己的专属动作；PDF 不显示 Office 动作；
 * - 书签支持复制来源链接；多选字体/书签的批量安装与批量打开先走确认框并提示上限；
 * - 文档正文抽取未开启时提供「启用并重试」，开启后正文可复制；
 * - 同类型多选出现批量复制动作（时长/字体信息/书签标题/文档正文）与批量提取；
 * - 混合类型多选不出现任何类型专属一次性动作。
 *
 * 书签不走网络抓取（SSRF 防护拒绝本机页面，CI 也不依赖外网）：
 * 导入 PNG 后直接改临时库里的 kind/source_url 造出书签行，再 reload 让渲染层重新拉取。
 *
 * 用法：pnpm build && pnpm exec playwright test e2e/context-menu-types.spec.mjs
 */
/* eslint-disable @typescript-eslint/explicit-function-return-type -- .mjs 无法写 TS 返回类型 */
import { test, expect } from 'playwright/test'
import { _electron as electron } from 'playwright'
import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAIN_ENTRY = join(ROOT, 'out/main/index.js')

/** 系统字体没有跨平台统一路径：找到就用，找不到则跳过字体相关断言（其余类型照测）。 */
function findSystemFont() {
  const candidates =
    process.platform === 'win32'
      ? ['C:\\Windows\\Fonts\\arial.ttf', 'C:\\Windows\\Fonts\\segoeui.ttf']
      : process.platform === 'darwin'
        ? ['/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial.ttf']
        : [
            '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
            '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
            '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
            '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'
          ]
  return candidates.find((p) => existsSync(p)) ?? null
}

const getMainWindow = async (app) => {
  const deadline = Date.now() + 30_000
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

const cardByText = (page, text) => page.locator('[data-photo-id]').filter({ hasText: text }).first()

const menuTexts = async (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((el) =>
      (el.textContent || '').trim()
    )
  )

const rightClickCard = async (page, text) => {
  await cardByText(page, text).click({ button: 'right' })
  await expect(page.locator('[role="menu"]').first()).toBeVisible()
  await page.waitForTimeout(250)
  return menuTexts(page)
}

const closeMenu = async (page) => {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
}

const clickMenuItem = async (page, label) => {
  const item = page.locator('[role="menuitem"]').filter({ hasText: label }).first()
  await expect(item).toBeVisible()
  await item.click()
  await page.waitForTimeout(350)
}

const selectCards = async (page, a, b) => {
  await cardByText(page, a).click()
  await page.waitForTimeout(150)
  await cardByText(page, b).click({ modifiers: ['Control'] })
  await page.waitForTimeout(220)
}

const clipboardText = (page) => page.evaluate(() => window.api.photos.getClipboardText())

const reloadAndWaitCards = async (page, minCards) => {
  await page.reload()
  await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
    timeout: 30_000
  })
  await page.waitForFunction(
    (n) => document.querySelectorAll('[data-photo-id]').length >= n,
    minCards,
    { timeout: 20_000 }
  )
  await page.waitForTimeout(500)
}

test('单选类型裁剪、正文启用引导与纯类型多选批量动作', async () => {
  test.setTimeout(240_000)
  const userDataDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-menu-user-'))
  const libraryDir = mkdtempSync(join(tmpdir(), 'leaf-e2e-menu-lib-'))
  let app = null

  try {
    mkdirSync(join(libraryDir, 'images'), { recursive: true })
    writeFileSync(
      join(userDataDir, 'libraries.json'),
      JSON.stringify({
        activeLibraryId: 'probe',
        libraries: [
          {
            id: 'probe',
            name: '右键菜单探针库',
            path: libraryDir,
            legacy: false,
            createdAt: Date.now(),
            lastOpenedAt: Date.now()
          }
        ]
      })
    )

    const srcDir = join(libraryDir, '素材源')
    mkdirSync(srcDir, { recursive: true })
    const fixture = (rel) => join(ROOT, 'e2e/fixtures', rel)
    copyFileSync(fixture('audio-1h/speech1.wav'), join(srcDir, 'speech1.wav'))
    copyFileSync(fixture('audio-1h/speech1.wav'), join(srcDir, 'speech2.wav'))
    copyFileSync(fixture('office-matrix/01-中文段落.docx'), join(srcDir, '报告.docx'))
    copyFileSync(fixture('office-matrix/02-english.docx'), join(srcDir, '报告2.docx'))
    copyFileSync(fixture('pdf-matrix/01-basic.pdf'), join(srcDir, 'sample.pdf'))
    const bookmark1Name = '1797478210370_fd899206_示例书签.png'
    const bookmark2Name = '1797478210371_0123abcd_第二书签.png'
    copyFileSync(fixture('ai-eval/images/apple-01.png'), join(srcDir, bookmark1Name))
    copyFileSync(fixture('ai-eval/images/apple-02.png'), join(srcDir, bookmark2Name))
    const fontSrc = findSystemFont()
    if (fontSrc) {
      copyFileSync(fontSrc, join(srcDir, 'ProbeSans.ttf'))
      copyFileSync(fontSrc, join(srcDir, 'ProbeSerif.ttf'))
    }

    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    app = await electron.launch({
      args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
      launchOptions: { env }
    })
    const page = await getMainWindow(app)
    await page.waitForFunction(() => !!document.querySelector('#app .LeafAppShell'), undefined, {
      timeout: 30_000
    })
    const clipboardAvailable = await app.evaluate(({ clipboard }) => {
      const probe = `leaf-clipboard-probe-${Date.now()}`
      clipboard.writeText(probe)
      return clipboard.readText() === probe
    })
    test.skip(
      !clipboardAvailable,
      '系统剪贴板不可用（远程/无桌面剪贴板会话），跳过需要回读剪贴板的右键动作断言'
    )
    await page.evaluate(async () => {
      if (window.api?.preferences?.setOnboardingCompleted) {
        await window.api.preferences.setOnboardingCompleted()
      }
    })

    const importPaths = [
      'speech1.wav',
      'speech2.wav',
      '报告.docx',
      '报告2.docx',
      'sample.pdf',
      bookmark1Name,
      bookmark2Name,
      ...(fontSrc ? ['ProbeSans.ttf', 'ProbeSerif.ttf'] : [])
    ].map((name) => join(srcDir, name))
    await page.evaluate(async (paths) => await window.api.photos.importPaths(paths), importPaths)

    // 造两个离线书签（不依赖外网），随后 reload 让渲染层重新拉库
    const db = new Database(join(libraryDir, 'library.db'))
    try {
      // 只改 kind/source/source_url，不碰 file_name（避免触发依赖主进程 leaf_bigram 的 FTS 触发器）
      const update = db.prepare(
        "UPDATE photo_photos SET kind = 'bookmark', source = 'bookmark', source_url = ? WHERE file_name = ?"
      )
      update.run('https://example.com/', bookmark1Name)
      update.run('https://example.org/', bookmark2Name)
    } finally {
      db.close()
    }

    const expectedCards = 7 + (fontSrc ? 2 : 0)
    await reloadAndWaitCards(page, expectedCards)

    // ── 1. 单选音频：专属动作 + 复制时长 ──
    const audioMenu = await rightClickCard(page, 'speech1.wav')
    expect(audioMenu).toContain('播放音频')
    expect(audioMenu).toContain('复制时长')
    expect(audioMenu.some((t) => t.includes('文档正文'))).toBe(false)
    expect(audioMenu).not.toContain('安装字体')
    await clickMenuItem(page, '复制时长')
    expect(await clipboardText(page)).toMatch(/^\d+:\d{2}$/)
    await closeMenu(page)

    // ── 2. 单选字体：专属动作 + 复制字体信息 ──
    if (fontSrc) {
      const fontMenu = await rightClickCard(page, 'ProbeSans.ttf')
      expect(fontMenu).toContain('安装字体')
      expect(fontMenu).toContain('复制字体信息')
      expect(fontMenu).not.toContain('播放音频')
      await clickMenuItem(page, '复制字体信息')
      const fontInfo = await clipboardText(page)
      expect(fontInfo).toContain('字体族：')
      expect(fontInfo).toContain('安装状态：')
      await closeMenu(page)
    }

    // ── 3. 单选书签：专属动作 + 清理后的标题 ──
    const bookmarkMenu = await rightClickCard(page, '示例书签')
    expect(bookmarkMenu).toContain('打开来源链接')
    expect(bookmarkMenu).toContain('复制来源链接')
    expect(bookmarkMenu).toContain('复制书签标题')
    await clickMenuItem(page, '复制来源链接')
    expect(await clipboardText(page)).toBe('https://example.com/')
    await rightClickCard(page, '示例书签')
    await clickMenuItem(page, '复制书签标题')
    expect(await clipboardText(page)).toBe('示例书签')
    await closeMenu(page)

    // ── 4. PDF 不展示 Office 动作 ──
    const pdfMenu = await rightClickCard(page, 'sample.pdf')
    expect(pdfMenu.some((t) => t.includes('文档正文'))).toBe(false)
    await closeMenu(page)

    // ── 5. Office 单文件：未开启正文抽取 → 启用并重试 → 可复制正文 ──
    const singleDocMenu = await rightClickCard(page, '报告.docx')
    expect(singleDocMenu).toContain('提取文档正文')
    expect(singleDocMenu).not.toContain('复制文档正文')
    await clickMenuItem(page, '提取文档正文')
    await expect(page.getByText('文档正文抽取未开启')).toBeVisible()
    const enableBtn = page.getByRole('button', { name: '启用并重试' }).first()
    await expect(enableBtn).toBeVisible()
    await enableBtn.click()
    const docId = await cardByText(page, '报告.docx').getAttribute('data-photo-id')
    await expect
      .poll(
        async () =>
          (
            await page.evaluate(
              async (id) => (await window.api.photos.getById(id))?.docText ?? '',
              docId
            )
          ).length > 0,
        { timeout: 15_000 }
      )
      .toBe(true)

    await reloadAndWaitCards(page, expectedCards)
    const docReadyMenu = await rightClickCard(page, '报告.docx')
    expect(docReadyMenu).toContain('复制文档正文')
    expect(docReadyMenu).toContain('重新提取文档正文')
    await clickMenuItem(page, '复制文档正文')
    expect((await clipboardText(page)).length).toBeGreaterThan(0)
    await closeMenu(page)

    // ── 6. 纯类型多选：音频批量复制时长（不再出现单文件「播放音频」） ──
    await selectCards(page, 'speech1.wav', 'speech2.wav')
    const audioMultiMenu = await rightClickCard(page, 'speech2.wav')
    expect(audioMultiMenu).toContain('复制时长（2 项）')
    expect(audioMultiMenu).not.toContain('播放音频')
    await clickMenuItem(page, '复制时长（2 项）')
    const audioLines = (await clipboardText(page)).split('\n')
    expect(audioLines).toHaveLength(2)
    expect(audioLines.some((l) => l.startsWith('speech1.wav\t'))).toBe(true)
    expect(audioLines.some((l) => l.startsWith('speech2.wav\t'))).toBe(true)
    await closeMenu(page)

    // ── 7. 纯类型多选：字体信息 / 书签标题批量复制 ──
    if (fontSrc) {
      await selectCards(page, 'ProbeSans.ttf', 'ProbeSerif.ttf')
      const fontMultiMenu = await rightClickCard(page, 'ProbeSerif.ttf')
      expect(fontMultiMenu).toContain('安装字体（2 项）')
      expect(fontMultiMenu).toContain('复制字体信息（2 项）')
      await clickMenuItem(page, '安装字体（2 项）')
      await expect(page.getByText('批量安装字体', { exact: true })).toBeVisible()
      await expect(page.getByText(/单次最多安装 5 个/)).toBeVisible()
      await page.getByRole('button', { name: '取消' }).click()
      await page.waitForTimeout(200)
      await rightClickCard(page, 'ProbeSerif.ttf')
      await clickMenuItem(page, '复制字体信息（2 项）')
      const fontBlocks = await clipboardText(page)
      expect(fontBlocks).toContain('ProbeSans.ttf')
      expect(fontBlocks).toContain('ProbeSerif.ttf')
      expect(fontBlocks).toContain('字体族：')
      await closeMenu(page)
    }

    await selectCards(page, '示例书签', '第二书签')
    const bookmarkMultiMenu = await rightClickCard(page, '第二书签')
    expect(bookmarkMultiMenu).toContain('打开来源链接（2 项）')
    expect(bookmarkMultiMenu).toContain('复制书签标题（2 项）')
    await clickMenuItem(page, '打开来源链接（2 项）')
    await expect(page.getByText('批量打开书签链接', { exact: true })).toBeVisible()
    await expect(page.getByText(/单次最多打开 10 个/)).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()
    await page.waitForTimeout(200)
    await rightClickCard(page, '第二书签')
    await clickMenuItem(page, '复制书签标题（2 项）')
    expect(await clipboardText(page)).toBe('示例书签\n第二书签')
    await closeMenu(page)

    // ── 8. Office 多选：部分有正文时按实际篇数展示，提取整批后全部可复制 ──
    await selectCards(page, '报告.docx', '报告2.docx')
    const partialDocMenu = await rightClickCard(page, '报告2.docx')
    expect(partialDocMenu).toContain('复制文档正文（1 项）')
    expect(partialDocMenu).toContain('提取文档正文（2 项）')
    await clickMenuItem(page, '复制文档正文（1 项）')
    expect((await clipboardText(page)).length).toBeGreaterThan(0)

    await selectCards(page, '报告.docx', '报告2.docx')
    await rightClickCard(page, '报告2.docx')
    await clickMenuItem(page, '提取文档正文（2 项）')
    await expect
      .poll(
        async () =>
          await page.evaluate(async () => {
            const all = await window.api.photos.getAll()
            return all
              .filter((p) => p.fileName === '报告.docx' || p.fileName === '报告2.docx')
              .every((p) => Boolean(p.docText?.trim()))
          }),
        { timeout: 15_000 }
      )
      .toBe(true)

    await reloadAndWaitCards(page, expectedCards)
    await selectCards(page, '报告.docx', '报告2.docx')
    const readyDocMenu = await rightClickCard(page, '报告2.docx')
    expect(readyDocMenu).toContain('复制文档正文（2 项）')
    expect(readyDocMenu).toContain('重新提取文档正文（2 项）')
    await clickMenuItem(page, '复制文档正文（2 项）')
    const allDocText = await clipboardText(page)
    expect(allDocText).toContain('---')
    await closeMenu(page)

    // ── 9. 混合类型多选：隐藏所有类型专属动作 ──
    await selectCards(page, 'speech1.wav', '报告.docx')
    const mixedMenu = await rightClickCard(page, '报告.docx')
    for (const label of [
      '播放音频',
      '复制时长',
      '安装字体',
      '复制字体信息',
      '打开来源链接',
      '复制来源链接',
      '复制书签标题',
      '复制文档正文',
      '提取文档正文'
    ]) {
      expect(
        mixedMenu.some((t) => t.includes(label)),
        `混合多选不应出现「${label}」`
      ).toBe(false)
    }
    await closeMenu(page)
  } finally {
    if (app) await app.close().catch(() => {})
    rmSync(userDataDir, { recursive: true, force: true })
    rmSync(libraryDir, { recursive: true, force: true })
  }
})
