/** 备份压缩：流式 gzip/gunzip，避免大库一次性读进内存。 */
import { createReadStream, createWriteStream } from 'node:fs'
import { createGzip, createGunzip } from 'node:zlib'
import { pipeline } from 'node:stream/promises'

export async function gzipFile(from: string, to: string): Promise<void> {
  await pipeline(createReadStream(from), createGzip({ level: 6 }), createWriteStream(to))
}

export async function gunzipFile(from: string, to: string): Promise<void> {
  await pipeline(createReadStream(from), createGunzip(), createWriteStream(to))
}
