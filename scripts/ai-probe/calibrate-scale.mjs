/**
 * D-05 · 语义阈值在 1k / 1万 / 5万 库上的漂移标定
 *
 * 为什么用“受控标注集”：真实素材的人工标注（E-20）成本高、且每次换模型都要重标；
 * 阈值漂移是**排序+分布**问题，可以用已知类别的单位向量稳定复现：
 * - 512 维、40 个语义簇，簇心随机但固定种子；
 * - 每条库向量 = 簇心 + 噪声，归一化；标签=簇号；
 * - 查询 20 条有目标（同簇扰动）+ 20 条无目标（未入库的第 41 簇）；
 * - 全量暴力 cosine（不用 ANN），只回答“阈值该定在哪、随库增大怎么漂”。
 *
 * 输出：`e2e/fixtures/ai-eval/semantic-scale-report.json`
 * 运行：`node scripts/ai-probe/calibrate-scale.mjs`
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DIM = 512
const CLUSTERS = 40
const SCALES = [1_000, 10_000, 50_000]
const HIT_QUERIES = 20
const MISS_QUERIES = 20
const THRESHOLDS = [0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8]
const SEED = 20261205

function mulberry32(a) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gaussian(rng) {
  // Box-Muller
  const u = Math.max(rng(), 1e-9)
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

function unit(vec) {
  let n = 0
  for (let i = 0; i < vec.length; i++) n += vec[i] * vec[i]
  n = Math.sqrt(n) || 1
  for (let i = 0; i < vec.length; i++) vec[i] /= n
  return vec
}

function normalizeCopy(src) {
  const out = new Float32Array(src.length)
  out.set(src)
  return unit(out)
}

function dot(a, b) {
  let s = 0
  for (let i = 0; i < DIM; i++) s += a[i] * b[i]
  return s
}

const rng = mulberry32(SEED)
const centers = Array.from({ length: CLUSTERS + 1 }, () => {
  const v = new Float32Array(DIM)
  for (let i = 0; i < DIM; i++) v[i] = gaussian(rng)
  return unit(v)
})

function makeItem(cluster, noise = 0.05) {
  const v = new Float32Array(DIM)
  const c = centers[cluster]
  for (let i = 0; i < DIM; i++) v[i] = c[i] + gaussian(rng) * noise
  return unit(v)
}

function buildQueries() {
  const hits = []
  for (let i = 0; i < HIT_QUERIES; i++) {
    const cluster = i % CLUSTERS
    hits.push({ cluster, vec: makeItem(cluster, 0.04) })
  }
  const misses = []
  for (let i = 0; i < MISS_QUERIES; i++) {
    // 第 41 簇从未入库：语义上“库里没有”，但和其他簇并非正交
    misses.push({ cluster: CLUSTERS, vec: makeItem(CLUSTERS, 0.05) })
  }
  return { hits, misses }
}

function evaluate(pool, labels, queries) {
  const rows = []
  for (const th of THRESHOLDS) {
    let hitTop1 = 0
    let hitTop3 = 0
    let missFp = 0
    let missScored = 0
    let hitScored = 0
    for (const q of queries.hits) {
      const best = [
        { score: -Infinity, label: -1 },
        { score: -Infinity, label: -1 },
        { score: -Infinity, label: -1 }
      ]
      for (let i = 0; i < pool.length; i++) {
        const s = dot(q.vec, pool[i])
        if (s > best[2].score) {
          best[2] = { score: s, label: labels[i] }
          best.sort((a, b) => b.score - a.score)
        }
      }
      if (best[0].score >= th) hitScored++
      if (best[0].score >= th && best[0].label === q.cluster) hitTop1++
      if (best[0].score >= th && best.some((b) => b.label === q.cluster)) hitTop3++
    }
    for (const q of queries.misses) {
      let max = -Infinity
      for (let i = 0; i < pool.length; i++) {
        const s = dot(q.vec, pool[i])
        if (s > max) max = s
      }
      if (max >= th) missFp++
      if (max >= th) missScored++
    }
    rows.push({
      threshold: th,
      top1: +(hitTop1 / queries.hits.length).toFixed(4),
      top3: +(hitTop3 / queries.hits.length).toFixed(4),
      /** 查询明明有目标、却因为阈值被挡掉的比例 */
      hitDropped: +(1 - hitScored / queries.hits.length).toFixed(4),
      /** 库里没有目标、却返回了结果的比例（越低越好） */
      missFalsePositive: +(missFp / queries.misses.length).toFixed(4)
    })
  }
  return rows
}

const queries = buildQueries()
const report = {
  generatedAt: new Date().toISOString(),
  seed: SEED,
  dim: DIM,
  clusters: CLUSTERS,
  queries: { hits: HIT_QUERIES, misses: MISS_QUERIES },
  note: '受控标注集：簇心+噪声，标签已知；用于阈值随库规模漂移，不代表真实图片语义质量（见 E-20）',
  scales: []
}

for (const n of SCALES) {
  const t0 = performance.now()
  const pool = new Array(n)
  const labels = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const cluster = i % CLUSTERS
    pool[i] = makeItem(cluster, 0.05)
    labels[i] = cluster
  }
  const buildMs = Math.round(performance.now() - t0)
  const t1 = performance.now()
  const rows = evaluate(pool, labels, queries)
  const evalMs = Math.round(performance.now() - t1)
  // 选“无目标误放 ≤5% 前提下 top1 最高”，再优先高阈值
  const eligible = rows.filter((r) => r.missFalsePositive <= 0.05)
  const recommended = (eligible.length ? eligible : rows).reduce((a, b) =>
    b.top1 > a.top1 || (b.top1 === a.top1 && b.threshold > a.threshold) ? b : a
  )
  report.scales.push({
    size: n,
    buildMs,
    evalMs,
    recommended: recommended.threshold,
    recommendedTop1: recommended.top1,
    recommendedFalsePositive: recommended.missFalsePositive,
    rows
  })
  console.log(
    `n=${n} build=${buildMs}ms eval=${evalMs}ms → 推荐阈值 ${recommended.threshold} (top1=${recommended.top1}, FP=${recommended.missFalsePositive})`
  )
}

const outDir = join(process.cwd(), 'e2e', 'fixtures', 'ai-eval')
mkdirSync(outDir, { recursive: true })
const out = join(outDir, 'semantic-scale-report.json')
writeFileSync(out, JSON.stringify(report, null, 2))
console.log(`报告 → ${out}`)
