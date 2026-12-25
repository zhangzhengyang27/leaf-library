import { describe, expect, it } from 'vitest'
import { Semaphore } from '../decodeSemaphore'

describe('H-07 decode semaphore', () => {
  it('并发不超过 limit，全部任务都执行', async () => {
    const sem = new Semaphore(2)
    let active = 0
    let peak = 0
    const done: number[] = []

    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        sem.run(async () => {
          active += 1
          peak = Math.max(peak, active)
          await new Promise((r) => setTimeout(r, 5))
          done.push(i)
          active -= 1
        })
      )
    )

    expect(peak).toBe(2)
    expect(done.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(sem.pending).toBe(0)
    expect(sem.running).toBe(0)
  })

  it('任务抛错也会释放槽位', async () => {
    const sem = new Semaphore(1)
    await expect(
      sem.run(() => {
        throw new Error('boom')
      })
    ).rejects.toThrow('boom')
    await expect(sem.run(() => Promise.resolve('ok'))).resolves.toBe('ok')
    expect(sem.running).toBe(0)
  })
})
