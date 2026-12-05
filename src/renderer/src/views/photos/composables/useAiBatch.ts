/**
 * Leaf 素材库 · AI 批量摘要与打标（DeepSeek 文本链，D-017；视觉链，M3 看图工作流）
 *
 * 主进程串行跑（单并发 + 200 条上限），这里只管三件事：
 * 触发前的成本确认、进度流、跑完刷新素材。
 * run() 走文本链（正文/OCR）；runVision() 位图走视觉链（带缩略图请求）、
 * 其余并到文本链，两段串行、确认与用量合并。
 */
import { ref } from 'vue'
import { useToast } from '@composables/useToast'
import { useDialogs } from './useDialogs'
import { usePhotoData } from './usePhotoData'
import { useOperationLog } from './useOperationLog'
import { markFunnel } from '@renderer/utils/onboardingFunnel'

const progress = ref<{ done: number; total: number } | null>(null)
let running = false
/** 与主进程 BATCH_LIMIT 同步：确认框与实际处理上限必须说同一个数 */
const AI_BATCH_LIMIT = 1000

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式 API 返回对象由实现推导
function build() {
  const toast = useToast()
  const { requestConfirm } = useDialogs()
  const data = usePhotoData()
  const operationLog = useOperationLog()

  /** 订阅主进程进度（index.vue 挂载时绑定一次） */
  function bind(): () => void {
    return window.api.ai.onBatch((p) => {
      progress.value = p.phase === 'running' ? { done: p.done, total: p.total } : null
    })
  }

  /**
   * E-12：确认框要说清当前描述策略，不能固定写“描述为空时才写入”——
   * 用户改成覆盖/追加后，这句话会与实际行为相反。
   */
  async function descriptionPolicyHint(): Promise<string> {
    try {
      const policy = await window.api.ai.getDescriptionPolicy()
      switch (policy) {
        case 'overwrite':
          return 'AI 描述会覆盖已有备注'
        case 'append':
          return 'AI 描述会追加到已有备注后'
        case 'keep':
          return '保留已有备注，不写入 AI 描述'
        default:
          return '描述为空时才写入摘要，已有备注不覆盖'
      }
    } catch {
      return '描述为空时才写入摘要，已有备注不覆盖'
    }
  }

  /**
   * E-09：执行前成本预估。优先用同任务历史均价（含输入/输出 token 与缓存命中），
   * 没有历史时只说明“将调用 N 次”，不编造单价。预算已超限时明确提示会被拦截。
   */
  async function costHint(task: 'text' | 'vision', count: number): Promise<string> {
    if (count <= 0) return ''
    try {
      const usage = await window.api.ai.usage()
      const stat = usage.byTask[task]
      if (stat.calls > 0) {
        const avg = stat.estimatedCost / stat.calls
        return `按历史均价约 ¥${(avg * count).toFixed(4)}（${count} 次）`
      }
      return `将调用 ${count} 次；暂无历史均价，费用以实际 token 为准`
    } catch {
      return `将调用 ${count} 次；费用以实际 token 为准`
    }
  }

  async function run(ids: string[]): Promise<void> {
    if (running || ids.length === 0) return
    const policyHint = await descriptionPolicyHint()
    const estimate = await costHint('text', Math.min(ids.length, AI_BATCH_LIMIT))
    requestConfirm(
      'AI 批量摘要与标签',
      `将对 ${ids.length} 个素材逐个调用 DeepSeek（每条一次请求，最多 ${AI_BATCH_LIMIT} 条）。` +
        `\n\n${estimate}；只有带正文或 OCR 文字的素材会被处理；${policyHint}；` +
        '标签按同名复用、重复跑不会长重复行。',
      '开始',
      async () => {
        running = true
        progress.value = { done: 0, total: Math.min(ids.length, AI_BATCH_LIMIT) }
        try {
          const r = await window.api.ai.batchMeta(ids)
          await data.loadPhotos()
          if (r.done > 0) markFunnel('ai')
          const parts = [`已生成 ${r.done} 条`]
          if (r.skipped) parts.push(`无文字跳过 ${r.skipped}`)
          if (r.failed) parts.push(`失败 ${r.failed}`)
          if (r.cancelled) parts.push('已取消，已完成部分保留')
          if (r.requested < ids.length)
            parts.push(`超上限，本次只处理 ${r.requested}/${ids.length}`)
          operationLog.logOperation({
            action: 'ai-batch',
            label: 'AI 批量摘要与标签',
            detail: parts.join(' · '),
            affected: r.done
          })
          // token 数按 API 回的 usage 累加：这是唯一能就地看见成本的地方
          const used = r.tokens.prompt + r.tokens.completion
          const failedIds = r.failedIds ?? []
          toast.success(parts.join(' · '), {
            description:
              used > 0
                ? `消耗 ${used.toLocaleString()} tokens（输入 ${r.tokens.prompt.toLocaleString()} / 输出 ${r.tokens.completion.toLocaleString()}）`
                : undefined,
            action:
              failedIds.length > 0
                ? { label: `重试失败 ${failedIds.length} 条`, onClick: () => void run(failedIds) }
                : undefined
          })
        } catch (error) {
          toast.error('批量摘要失败', { description: (error as Error).message })
        } finally {
          running = false
          progress.value = null
        }
      }
    )
  }

  /**
   * M3 看图工作流：位图走视觉链（每条带一次缩略图请求），其余素材走文本链，
   * 两段串行、成本确认与 token 用量合并成一次。visionIds 由调用方按 kind==='image'
   * 筛好，且只在视觉模型已配置时才会被调用（入口门禁在 index.vue）。
   */
  async function runVision(visionIds: string[], textIds: string[]): Promise<void> {
    if (running || (visionIds.length === 0 && textIds.length === 0)) return
    const visionCount = Math.min(visionIds.length, AI_BATCH_LIMIT)
    const textCount = Math.min(textIds.length, AI_BATCH_LIMIT)
    const routes: string[] = []
    if (visionCount) routes.push(`${visionCount} 张图片走视觉模型`)
    if (textCount) routes.push(`${textCount} 个素材走文本模型`)
    const scope = routes.join('，')
    const policyHint = await descriptionPolicyHint()
    const visionEstimate = await costHint('vision', visionCount)
    const textEstimate = await costHint('text', textCount)
    const estimate = [visionEstimate, textEstimate].filter(Boolean).join('；')
    requestConfirm(
      'AI 摘要与标签',
      `将对 ${scope}（每条一次请求，最多 ${AI_BATCH_LIMIT} 条）。` +
        `\n\n${estimate ? `${estimate}。` : ''}看图打标只把库内缩略图（≤768px）发给模型，原图不出库；` +
        `${policyHint}；标签按同名复用、重复跑不会长重复行。`,
      '开始',
      async () => {
        running = true
        // 预置合并总数让 chip 立即出现；两段各自的 running 事件会先后接管计数
        progress.value = { done: 0, total: visionCount + textCount }
        try {
          let done = 0
          let skipped = 0
          let failed = 0
          let prompt = 0
          let completion = 0
          let cancelled = false
          const failedVision: string[] = []
          const failedText: string[] = []
          for (const [fn, ids] of [
            [window.api.ai.batchVision, visionIds],
            [window.api.ai.batchMeta, textIds]
          ] as const) {
            if (ids.length === 0) continue
            const r = await fn(ids)
            done += r.done
            skipped += r.skipped
            failed += r.failed
            if (fn === window.api.ai.batchVision) failedVision.push(...(r.failedIds ?? []))
            else failedText.push(...(r.failedIds ?? []))
            prompt += r.tokens.prompt
            completion += r.tokens.completion
            if (r.cancelled) {
              cancelled = true
              break
            }
          }
          await data.loadPhotos()
          if (done > 0) markFunnel('ai')
          const parts = [`已生成 ${done} 条`]
          if (skipped) parts.push(`跳过 ${skipped}`)
          if (failed) parts.push(`失败 ${failed}`)
          if (cancelled) parts.push('已取消，已完成部分保留')
          operationLog.logOperation({
            action: 'ai-vision-batch',
            label: 'AI 看图摘要与标签',
            detail: `${scope} · ${parts.join(' · ')}`,
            affected: done
          })
          const used = prompt + completion
          toast.success(parts.join(' · '), {
            description:
              used > 0
                ? `消耗 ${used.toLocaleString()} tokens（输入 ${prompt.toLocaleString()} / 输出 ${completion.toLocaleString()}）`
                : undefined,
            action:
              failedVision.length + failedText.length > 0
                ? {
                    label: `重试失败 ${failedVision.length + failedText.length} 条`,
                    onClick: () => void runVision(failedVision, failedText)
                  }
                : undefined
          })
        } catch (error) {
          toast.error('批量打标失败', { description: (error as Error).message })
        } finally {
          running = false
          progress.value = null
        }
      }
    )
  }

  return { progress, run, runVision, bind }
}

type AiBatch = ReturnType<typeof build>

let singleton: AiBatch | null = null

export function useAiBatch(): AiBatch {
  if (!singleton) singleton = build()
  return singleton
}
