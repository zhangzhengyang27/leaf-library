/** 流式计算文件 md5（去重/重定位匹配用，非安全用途），内存常数级 */
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'

export async function hashFileStreaming(filePath: string): Promise<string> {
  const hasher = createHash('md5')
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hasher.update(chunk))
    stream.on('end', () => resolve())
    stream.on('error', reject)
  })
  return hasher.digest('hex')
}
