/**
 * I-03：备份完整性 manifest（SHA256）。
 *
 * 每份备份旁边写 `<backup>.json`：
 * { v:1, file, sha256, size, createdAt, encrypted }
 * - 恢复前用 sha256 比对，不匹配时让用户二次确认；
 * - manifest 本身不加密（只含哈希/大小/时间，不含路径与内容）。
 */
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

export interface BackupManifest {
  v: 1
  file: string
  sha256: string
  size: number
  createdAt: number
  encrypted: boolean
}

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export function manifestPathFor(backupPath: string): string {
  return `${backupPath}.json`
}

export function writeBackupManifest(
  backupPath: string,
  sha256: string,
  encrypted: boolean
): BackupManifest {
  const manifest: BackupManifest = {
    v: 1,
    file: basename(backupPath),
    sha256,
    size: statSync(backupPath).size,
    createdAt: Date.now(),
    encrypted
  }
  writeFileSync(manifestPathFor(backupPath), JSON.stringify(manifest, null, 2), 'utf8')
  return manifest
}

export function readBackupManifest(backupPath: string): BackupManifest | null {
  const file = manifestPathFor(backupPath)
  if (!existsSync(file)) return null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<BackupManifest>
    if (raw.v !== 1 || typeof raw.sha256 !== 'string' || typeof raw.size !== 'number') return null
    return raw as BackupManifest
  } catch {
    return null
  }
}

export type BackupIntegrity = 'ok' | 'mismatch' | 'no-manifest' | 'missing-file'

export async function verifyBackup(backupPath: string): Promise<{
  status: BackupIntegrity
  expected?: string
  actual?: string
}> {
  if (!existsSync(backupPath)) return { status: 'missing-file' }
  const manifest = readBackupManifest(backupPath)
  if (!manifest) return { status: 'no-manifest' }
  const actual = await sha256File(backupPath)
  return {
    status: actual === manifest.sha256 ? 'ok' : 'mismatch',
    expected: manifest.sha256,
    actual
  }
}
