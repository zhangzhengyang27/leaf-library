/**
 * D-16：四朝向规范 pHash。
 *
 * pHash 对水平翻转的汉明距离实测可达 30（默认阈值 10），镜像/旋转过的同一张图
 * 会被漏掉。入库时多算 3 个朝向并取字典序最小，互为镜像的两张图会落到同一哈希。
 * 只对 1024 预览做，单条多 3 次 pHash；旧素材需要重新分析后才会换成规范哈希。
 */
import sharp from 'sharp'
import pHash from 'sharp-phash'
import { canonicalPhash } from '../db/photoSimilarity'

export async function canonicalPhashOf(source: string | Buffer): Promise<string> {
  const base = typeof source === 'string' ? await sharp(source).toBuffer() : source
  const hashes: string[] = [await pHash(base)]
  for (const op of ['flop', 'flip', 'rotate'] as const) {
    const pipeline = sharp(base)
    const buf =
      op === 'rotate'
        ? await pipeline.rotate(180).png().toBuffer()
        : await pipeline[op]().png().toBuffer()
    hashes.push(await pHash(buf))
  }
  return canonicalPhash(hashes)
}
