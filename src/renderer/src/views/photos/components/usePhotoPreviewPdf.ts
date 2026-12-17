/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { ref, computed, watch } from 'vue'
import type { Photo } from '../../../types/photo'
import { encodeMediaPath } from '@renderer/utils/mediaPath'

export function usePhotoPreviewPdf(props: { photo: Photo | null }) {
  // —— 阶段 4.3：PDF/AI 多页预览（pdfjs 渲染 + 翻页；rawfile:// 加载原文件） ——
  const isPdf = computed(() => /\.(pdf|ai)$/i.test(props.photo?.fileName ?? ''))

  type PdfJsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
  let pdfjsMod: PdfJsModule | null = null
  /** pdfjs worker（每次打开文档时按需新建，closePdf 显式 terminate + 回收 blob） */
  let pdfWorker: Worker | null = null
  let pdfWorkerBlobUrl: string | null = null

  /**
   * 预置 pdfjs 的 worker。pdfjs v6 在 try 块外解构 GlobalWorkerOptions.workerSrc，
   * 没有 worker 时 getDocument 直接同步抛错 → 预览整体打不开。
   *
   * 走 workerPort 而不是 workerSrc：worker 源码以 ?raw 内联成 blob module worker
   * （pdf.worker.mjs 零静态依赖，不需要 pdfjs 的 CDN wrapper 二次 import()，
   * 也不用往 CSP 里加 file:/http 源）。必须是**真 worker**而不是主线程 fake worker：
   * ICC/wasm 取数用同步 XHR，Chromium 只在 worker 里允许给它设 responseType。
   */
  async function ensurePdfWorker(mod: PdfJsModule): Promise<void> {
    if (pdfWorker) return
    const src = await import('pdfjs-dist/legacy/build/pdf.worker.mjs?raw')
    pdfWorkerBlobUrl = URL.createObjectURL(new Blob([src.default], { type: 'text/javascript' }))
    pdfWorker = new Worker(pdfWorkerBlobUrl, { type: 'module' })
    mod.GlobalWorkerOptions.workerPort = pdfWorker as unknown as Worker & { port?: never }
  }
  let pdfDoc: Awaited<ReturnType<PdfJsModule['getDocument']>['promise']> | null = null
  let pdfLoadingTask: { destroy: () => Promise<void> } | null = null

  const pdfCanvas = ref<HTMLCanvasElement | null>(null)
  const pdfLoading = ref(false)
  const pdfError = ref('')
  const pdfPage = ref(1)
  const pdfPageCount = ref(0)
  // F-10：加密 PDF 在 pdf.js 回调里要密码，不把 PasswordException 直接甩给用户
  const pdfNeedPassword = ref(false)
  const pdfPassword = ref('')
  const pdfPasswordError = ref('')
  let pdfPasswordUpdate: ((password: string) => void) | null = null

  // F-10：PDF 文本搜索 + 可选中文本（pdfjs getTextContent，不依赖额外 text layer）
  const pdfQuery = ref('')
  const pdfPageText = ref('')
  const pdfShowText = ref(false)
  const pdfSearched = ref(false)
  const pdfMatches = ref<Array<{ page: number; snippet: string }>>([])
  const pdfMatchIndex = ref(0)
  let pdfSearchToken = 0

  async function pdfTextOfPage(pageNumber: number): Promise<string> {
    if (!pdfDoc) return ''
    const page = await pdfDoc.getPage(pageNumber)
    const content = await page.getTextContent()
    return (content.items as Array<{ str?: string }>)
      .map((item) => item.str ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  async function searchPdf(): Promise<void> {
    const q = pdfQuery.value.trim()
    const token = ++pdfSearchToken
    pdfSearched.value = true
    pdfMatches.value = []
    pdfMatchIndex.value = 0
    if (!q || !pdfDoc) return
    const needle = q.toLowerCase()
    const maxPages = Math.min(pdfPageCount.value, 500)
    const matches: Array<{ page: number; snippet: string }> = []
    for (let p = 1; p <= maxPages; p++) {
      if (token !== pdfSearchToken || props.photo?.id == null) return
      let text = ''
      try {
        text = await pdfTextOfPage(p)
      } catch {
        // 文档被关闭/切换时停止，不把 pdfjs 的销毁异常抛到 UI
        if (token !== pdfSearchToken) return
        continue
      }
      let from = 0
      while (matches.length < 200) {
        const hit = text.toLowerCase().indexOf(needle, from)
        if (hit < 0) break
        const start = Math.max(0, hit - 24)
        matches.push({ page: p, snippet: text.slice(start, start + q.length + 48) })
        from = hit + Math.max(1, q.length)
      }
      if (matches.length >= 200) break
    }
    if (token !== pdfSearchToken) return
    pdfMatches.value = matches
    if (matches.length > 0) {
      pdfPage.value = matches[0].page
      await renderPdfPage()
    }
  }

  function gotoPdfMatch(delta: -1 | 1): void {
    if (pdfMatches.value.length === 0) return
    const count = pdfMatches.value.length
    pdfMatchIndex.value = (pdfMatchIndex.value + delta + count) % count
    const target = pdfMatches.value[pdfMatchIndex.value]
    if (target && target.page !== pdfPage.value) {
      pdfPage.value = target.page
      void renderPdfPage()
    }
  }

  function submitPdfPassword(): void {
    if (!pdfPasswordUpdate || !pdfPassword.value) return
    pdfPasswordError.value = ''
    pdfNeedPassword.value = false
    pdfLoading.value = true
    pdfPasswordUpdate(pdfPassword.value)
    pdfPassword.value = ''
  }

  /** 渲染当前页到 canvas（按视口等比缩放到长边 ≤ 1600）。
   *  串行化（审查 P3-53）：pdf.js 不允许并发渲染同一 canvas，快速翻页时
   *  旧实现并发 render 会抛错并显示「页面渲染失败」 */
  let pdfRenderChain: Promise<void> = Promise.resolve()

  function renderPdfPage(): Promise<void> {
    const run = pdfRenderChain.then(async () => {
      const canvas = pdfCanvas.value
      if (!canvas || !pdfDoc) return
      const pageNumber = pdfPage.value
      pdfLoading.value = true
      pdfError.value = ''
      try {
        const page = await pdfDoc.getPage(pageNumber)
        const base = page.getViewport({ scale: 1 })
        const scale = Math.min(1600 / Math.max(base.width, base.height), 2)
        const viewport = page.getViewport({ scale })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        await page.render({ canvas, canvasContext: ctx, viewport }).promise
        if (pdfPage.value !== pageNumber) return
        const content = await page.getTextContent()
        pdfPageText.value = (content.items as Array<{ str?: string }>)
          .map((item) => item.str ?? '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      } catch (err) {
        pdfError.value = `页面渲染失败：${(err as Error).message}`
      } finally {
        if (pdfPage.value === pageNumber) pdfLoading.value = false
      }
    })
    pdfRenderChain = run.catch(() => {})
    return run
  }

  function gotoPdfPage(delta: -1 | 1): void {
    const next = pdfPage.value + delta
    if (next < 1 || next > pdfPageCount.value) return
    pdfPage.value = next
    void renderPdfPage()
  }

  async function openPdf(): Promise<void> {
    await closePdf()
    pdfSearchToken++
    pdfQuery.value = ''
    pdfPageText.value = ''
    pdfSearched.value = false
    pdfMatches.value = []
    pdfMatchIndex.value = 0
    const p = props.photo
    if (!p) return
    pdfLoading.value = true
    pdfError.value = ''
    try {
      if (!pdfjsMod) pdfjsMod = await import('pdfjs-dist/legacy/build/pdf.mjs')
      await ensurePdfWorker(pdfjsMod)
      const url = `rawfile://${encodeMediaPath(p.filePath)}`
      // pdfres:// 协议（protocols.ts）暴露 pdfjs-dist 的辅助资源：缺了它们，
      // 含 CJK cmap/非嵌入标准字体的 PDF 预览缺字，JPEG2000/JBIG2 图像解不出。
      // useWorkerFetch 显式 true：pdfjs 默认只对 http(s) 判定为可 fetch，
      // false 时辅助资源会改走页面上下文的同步 XHR（拿不到 ICC/wasm）
      const task = pdfjsMod.getDocument({
        url,
        useWorkerFetch: true,
        cMapUrl: 'pdfres://cmaps/',
        standardFontDataUrl: 'pdfres://standard_fonts/',
        wasmUrl: 'pdfres://wasm/',
        iccUrl: 'pdfres://iccs/'
      })
      task.onPassword = (updatePassword, reason) => {
        pdfPasswordUpdate = updatePassword
        pdfNeedPassword.value = true
        pdfLoading.value = false
        pdfPasswordError.value = reason === 2 ? '密码错误，请重试' : ''
      }
      pdfLoadingTask = task
      pdfDoc = await task.promise
      pdfPageCount.value = pdfDoc.numPages
      pdfPage.value = 1
      await renderPdfPage()
    } catch (err) {
      pdfError.value = `PDF 打开失败：${(err as Error).message}`
    } finally {
      pdfLoading.value = false
    }
  }

  async function closePdf(): Promise<void> {
    try {
      await pdfLoadingTask?.destroy()
    } catch {
      /* ignore */
    }
    pdfLoadingTask = null
    pdfDoc = null
    // port 形态的 worker 不会被 pdfjs 回收（它只 terminate 自己 new出来的 #webWorker）
    if (pdfWorker) {
      pdfWorker.terminate()
      pdfWorker = null
    }
    if (pdfWorkerBlobUrl) {
      URL.revokeObjectURL(pdfWorkerBlobUrl)
      pdfWorkerBlobUrl = null
    }
    if (pdfjsMod) pdfjsMod.GlobalWorkerOptions.workerPort = null
    pdfPageCount.value = 0
    pdfPage.value = 1
    pdfError.value = ''
    pdfNeedPassword.value = false
    pdfPassword.value = ''
    pdfPasswordError.value = ''
    pdfPasswordUpdate = null
    // F-10：搜索/文本状态跟文档生命周期走，切文件不残留旧结果
    pdfSearchToken++
    pdfQuery.value = ''
    pdfPageText.value = ''
    pdfSearched.value = false
    pdfMatches.value = []
    pdfMatchIndex.value = 0
  }

  // 切照片 / 卸载时释放 PDF 文档
  watch(
    [isPdf, () => props.photo?.id],
    async ([isPdfAsset]) => {
      if (!isPdfAsset) {
        await closePdf()
        return
      }
      await openPdf()
    },
    { immediate: true }
  )
  return {
    isPdf,
    pdfCanvas,
    pdfLoading,
    pdfError,
    pdfPage,
    pdfPageCount,
    pdfNeedPassword,
    pdfPassword,
    pdfPasswordError,
    pdfQuery,
    pdfPageText,
    pdfShowText,
    pdfSearched,
    pdfMatches,
    pdfMatchIndex,
    searchPdf,
    gotoPdfMatch,
    submitPdfPassword,
    gotoPdfPage,
    openPdf,
    closePdf
  }
}
