/**
 * A-03：首启漏斗（本地、无上报）。
 *
 * 只记录三个「第一次」时间点：导入成功、首次搜索、首次 AI 动作。
 * 存在 localStorage，设置 › 快捷键页可读；用于验证新用户是否走完
 * 「导入 → 搜索 → AI」主路径，不采集素材内容、不上传。
 */
export type FunnelStep = 'import' | 'search' | 'ai'

export interface FunnelState {
  startedAt: number
  import?: number
  search?: number
  ai?: number
}

const KEY = 'leaf.onboarding-funnel.v1'

function read(): FunnelState | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as FunnelState
    if (!parsed || typeof parsed.startedAt !== 'number') return null
    return parsed
  } catch {
    return null
  }
}

export function markFunnel(step: FunnelStep): void {
  try {
    const state: FunnelState = read() ?? { startedAt: Date.now() }
    if (state[step]) return
    state[step] = Date.now()
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* 隐私模式/配额满不影响主流程 */
  }
}

export function readFunnel(): FunnelState | null {
  return read()
}

export function resetFunnel(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

/** 给设置页的一句话摘要：已完成 n/3，耗时按相邻步骤计算 */
export function funnelSummary(state: FunnelState | null): string {
  if (!state) return '尚未开始：导入第一个素材后开始计时'
  const done = (['import', 'search', 'ai'] as const).filter((k) => state[k]).length
  const parts = [`已完成 ${done}/3`]
  if (state.import && state.search)
    parts.push(`导入→搜索 ${Math.max(0, Math.round((state.search - state.import) / 1000))}s`)
  if (state.search && state.ai)
    parts.push(`搜索→AI ${Math.max(0, Math.round((state.ai - state.search) / 1000))}s`)
  return parts.join(' · ')
}
