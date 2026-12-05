/**
 * H-07：全局图片解码并发闸。
 *
 * sharp/libvips 解码 100MP 图时内存占用可达数百 MB；缩略图、预览、视觉输入、
 * 格式转换若各自并发，很容易把 8GB 机器打爆。这里用进程级信号量把「解码 +
 * 缩放 + 编码」压到固定并发，队列按 FIFO 排队。
 *
 * 只包 CPU/内存密集的 sharp 调用，不包网络/数据库，避免把普通任务也串死。
 */
import { totalmem } from 'node:os'

export class Semaphore {
  private active = 0
  private readonly queue: Array<() => void> = []

  constructor(private readonly limit: number) {
    if (!Number.isInteger(limit) || limit < 1) throw new Error('semaphore limit must be >= 1')
  }

  get pending(): number {
    return this.queue.length
  }

  get running(): number {
    return this.active
  }

  async run<T>(fn: () => Promise<T> | T): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve))
    }
    this.active += 1
    try {
      return await fn()
    } finally {
      this.active -= 1
      const next = this.queue.shift()
      if (next) next()
    }
  }
}

/** 8GB 以下机器只开 2 路，避免同时解两张 100MP 就 OOM */
export const IMAGE_DECODE_CONCURRENCY = totalmem() < 8 * 1024 ** 3 ? 2 : 4

export const imageDecodeSemaphore = new Semaphore(IMAGE_DECODE_CONCURRENCY)

export function withImageDecode<T>(fn: () => Promise<T> | T): Promise<T> {
  return imageDecodeSemaphore.run(fn)
}
