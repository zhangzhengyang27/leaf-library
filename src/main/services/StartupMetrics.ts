/**
 * H-08：冷启动打点。以进程启动为 0，记录主进程关键里程碑；只保留内存，
 * 渲染层加载完成后写一条汇总日志，便于对比版本/机器。
 */
export interface StartupMark {
  name: string
  at: number
  ms: number
}

const startedAt = Date.now() - Math.round(process.uptime() * 1000)
const marks: StartupMark[] = [{ name: 'process-start', at: startedAt, ms: 0 }]

export function markStartup(name: string): void {
  const now = Date.now()
  marks.push({ name, at: now, ms: now - startedAt })
}

export function getStartupMetrics(): { totalMs: number; marks: StartupMark[] } {
  return {
    totalMs: Date.now() - startedAt,
    marks: marks.map((m) => ({ ...m }))
  }
}

/** 一行摘要：`app-ready=120ms db-ready=480ms ...` */
export function startupSummary(): string {
  return marks
    .slice(1)
    .map((m) => `${m.name}=${m.ms}ms`)
    .join(' ')
}
