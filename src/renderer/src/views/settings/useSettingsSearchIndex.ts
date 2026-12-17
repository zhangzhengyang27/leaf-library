import type { VectorStatus } from '@shared/vectorTypes'
import type { SettingsCtx } from './settingsCtx'
import { ref } from 'vue'
import { useToast } from '@composables/useToast'

export function useSettingsSearchIndex(_ctx: SettingsCtx): SettingsCtx {
  // ── F12：OCR 文字识别（图片内文字可搜索/可复制） ──

  const ocrStatus = ref<{
    enabled: boolean
    pending: number
    ready: boolean
    languages: string[]
    minConfidence: number
    pendingTotal: number
  } | null>(null)
  const ocrBusy = ref(false)

  /** D-12：与主进程 OcrService.OCR_LANGUAGE_OPTIONS 同序；设置页只做开关 */
  const OCR_LANGUAGE_OPTIONS = [
    { id: 'chi_sim', label: '简体中文' },
    { id: 'chi_tra', label: '繁体中文' },
    { id: 'eng', label: 'English' },
    { id: 'jpn', label: '日本語' },
    { id: 'kor', label: '한국어' },
    { id: 'chi_sim_vert', label: '简体竖排' },
    { id: 'jpn_vert', label: '日文竖排' }
  ] as const

  async function toggleOcrLanguage(id: string): Promise<void> {
    if (!ocrStatus.value) return
    const current = ocrStatus.value.languages
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    if (next.length === 0) {
      useToast().warning('至少保留一种识别语言')
      return
    }
    try {
      ocrStatus.value = await window.api.photos.setOcrLanguages(next)
      useToast().success('识别语言已更新，下次识别生效')
    } catch (error) {
      useToast().error('更新识别语言失败', { description: (error as Error).message })
    }
  }

  async function changeOcrMinConfidence(event: Event): Promise<void> {
    const value = Number((event.target as HTMLSelectElement).value)
    try {
      ocrStatus.value = await window.api.photos.setOcrMinConfidence(value)
    } catch (error) {
      useToast().error('更新置信度阈值失败', { description: (error as Error).message })
    }
  }

  async function loadOcrStatus(): Promise<void> {
    try {
      ocrStatus.value = await window.api.photos.ocrStatus()
    } catch {
      ocrStatus.value = null
    }
  }

  async function toggleOcr(on: boolean): Promise<void> {
    try {
      ocrStatus.value = await window.api.photos.setOcrEnabled(on)
      useToast().success(on ? '文字识别已开启' : '文字识别已关闭')
    } catch (error) {
      useToast().error('切换失败', { description: (error as Error).message })
    }
  }

  async function runOcrAll(): Promise<void> {
    ocrBusy.value = true
    try {
      const r = await window.api.photos.runOcr()
      useToast().info(`已加入识别队列 ${r.queued} 张`, {
        description: '识别在后台低优先级进行，完成后即可按图片内文字搜索'
      })
    } catch (error) {
      useToast().error('加入识别队列失败', { description: (error as Error).message })
    } finally {
      ocrBusy.value = false
    }
  }

  // ── 文档正文抽取（officeparser，与 OCR 并列的第二条文本链路） ──

  const docTextStatus = ref<{ enabled: boolean; pending: number; pendingTotal: number } | null>(
    null
  )
  const docTextBusy = ref(false)

  async function loadDocTextStatus(): Promise<void> {
    try {
      docTextStatus.value = await window.api.photos.docTextStatus()
    } catch {
      docTextStatus.value = null
    }
  }

  async function toggleDocText(on: boolean): Promise<void> {
    try {
      docTextStatus.value = await window.api.photos.setDocTextEnabled(on)
      useToast().success(on ? '正文抽取已开启' : '正文抽取已关闭')
    } catch (error) {
      useToast().error('切换失败', { description: (error as Error).message })
    }
  }

  async function runDocTextAll(): Promise<void> {
    docTextBusy.value = true
    try {
      const r = await window.api.photos.runDocText()
      useToast().info(`已加入抽取队列 ${r.queued} 个`, {
        description: '后台低优先级进行，完成后文档正文与图片内文字一样可全文搜索'
      })
    } catch (error) {
      useToast().error('加入抽取队列失败', { description: (error as Error).message })
    } finally {
      docTextBusy.value = false
    }
  }

  // ── G1：图文向量档（中文文搜图 / 找相似第二档 / 本地以图搜图的底座） ──

  const vecStatus = ref<VectorStatus | null>(null)
  /** 当前在跑的长任务：只用来把按钮按住，真进度从 status 轮询回来 */
  const vecBusy = ref<'' | 'download' | 'index'>('')
  /** 点了建索引却迟迟等不到第一次进度的宽限计数：超了按没在跑收尾，别永远转圈 */
  let vecQuietTicks = 0
  let vecTimer: number | undefined

  const vecMb = (bytes: number): number => Math.round(bytes / 1024 / 1024)

  async function loadVectorStatus(): Promise<void> {
    try {
      vecStatus.value = await window.api.vectors.status()
    } catch {
      // 主进程没起来/通道缺失时整块隐藏，而不是显示一排 0 让人以为坏了
      vecStatus.value = null
    }
  }

  /**
   * 轮询而不是推进度事件：下载是百 MB 级、建索引是万级条目，
   * 推事件要把回调穿过 IPC 再排队，而 UI 只关心"现在到哪了"，1.5s 粒度足够。
   */
  function watchVectorProgress(): void {
    if (vecTimer !== undefined) return
    vecTimer = window.setInterval(async () => {
      await loadVectorStatus()
      const s = vecStatus.value
      const pr = s?.progress ?? null
      if (vecBusy.value === 'download') return
      // 三种「没在跑」要分开：刚点下去时 indexAll 还没回报第一次进度（pr 仍是 null），
      // 这时候当结束会把轮询停掉、按钮态清掉，后台任务反而看不见在跑。
      if (vecBusy.value === 'index' && pr === null && ++vecQuietTicks < 10) return
      const running = vecBusy.value === 'index' && pr !== null && pr.done < pr.total
      if (!running) {
        // 收尾必须放掉 vecBusy：只在点击的 catch 分支复位的话，
        // 一轮「补齐缺失」正常跑完按钮会永久停在 loading，只能切页重进才恢复
        vecBusy.value = ''
        vecQuietTicks = 0
        if (vecTimer !== undefined) {
          window.clearInterval(vecTimer)
          vecTimer = undefined
        }
      }
    }, 1500)
  }

  async function downloadVectorModel(): Promise<void> {
    vecBusy.value = 'download'
    try {
      const r = await window.api.vectors.download()
      if (r.ok) useToast().success('视觉模型已就绪', { description: '现在可以给全库建向量索引了' })
      else useToast().error('模型下载失败', { description: r.error ?? '' })
    } catch (error) {
      useToast().error('模型下载失败', { description: (error as Error).message })
    } finally {
      vecBusy.value = ''
      await loadVectorStatus()
    }
  }

  async function startIndex(rebuild: boolean): Promise<void> {
    vecBusy.value = 'index'
    vecQuietTicks = 0
    try {
      const r = await window.api.vectors.indexAll(rebuild)
      if (!r.ok) {
        useToast().info(r.error ?? '索引任务已在跑')
        return
      }
      watchVectorProgress()
    } catch (error) {
      useToast().error('启动索引失败', { description: (error as Error).message })
      vecBusy.value = ''
    }
  }

  async function cancelIndex(): Promise<void> {
    await window.api.vectors.cancelIndex()
    useToast().info('已请求停止索引')
  }

  async function clearVectors(): Promise<void> {
    const r = await window.api.vectors.clearVectors()
    useToast().info(`已清空 ${r.removed} 条向量`, { description: '模型文件保留，可重新建索引' })
    await loadVectorStatus()
  }

  async function removeVectorModel(): Promise<void> {
    await window.api.vectors.removeModel()
    useToast().info('模型文件已删除')
    await loadVectorStatus()
  }
  function stopVectorTimer(): void {
    if (vecTimer !== undefined) {
      window.clearInterval(vecTimer)
      vecTimer = undefined
    }
  }

  return {
    stopVectorTimer,
    ocrStatus,
    ocrBusy,
    OCR_LANGUAGE_OPTIONS,
    toggleOcrLanguage,
    changeOcrMinConfidence,
    loadOcrStatus,
    toggleOcr,
    runOcrAll,
    docTextStatus,
    docTextBusy,
    loadDocTextStatus,
    toggleDocText,
    runDocTextAll,
    vecStatus,
    vecBusy,
    vecQuietTicks,
    vecMb,
    loadVectorStatus,
    watchVectorProgress,
    downloadVectorModel,
    startIndex,
    cancelIndex,
    clearVectors,
    removeVectorModel
  }
}
