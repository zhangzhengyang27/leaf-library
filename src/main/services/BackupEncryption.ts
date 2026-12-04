/**
 * I-03：备份文件加密（系统密钥，AES-256-GCM）。
 *
 * 密钥由 Electron safeStorage 包裹后落在 userData/backup-key.json：
 * - Windows: DPAPI（当前用户）
 * - macOS: Keychain
 * - Linux: libsecret；无可用 keyring 时 isBackupEncryptionAvailable() = false，
 *   调用方降级为明文备份并明确提示，不静默假装加密。
 *
 * 备份文件格式：
 * - v2（当前）：`LEAFBK2` + 12B IV + 16B GCM tag + gzip(ciphertext 前的明文 DB)
 * - v1（兼容读取）：`LEAFBK1` + 12B IV + 16B GCM tag + 明文 DB 密文
 *
 * 先压缩再加密：SQLite 页有大量重复，5 万条库通常能压到原体积的 1/3 左右；
 * 解密侧按 magic 自动区分，旧备份仍可恢复。
 * 注意：这是“同一 OS 用户可恢复”的本机备份，不是跨机迁移格式；
 * 换机/换用户请用「导出数据库」的明文 .db。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { app, safeStorage } from 'electron'

const MAGIC_V1 = Buffer.from('LEAFBK1', 'ascii')
const MAGIC_V2 = Buffer.from('LEAFBK2', 'ascii')
const IV_BYTES = 12
const TAG_BYTES = 16
const KEY_BYTES = 32
const KEY_FILE = 'backup-key.json'

export function isBackupEncryptionAvailable(): boolean {
  try {
    // 单元测试的 node 环境没有 Electron ready 生命周期；真实备份一定在 ready 后。
    if (!app.isReady()) return false
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function keyPath(): string {
  return join(app.getPath('userData'), KEY_FILE)
}

/** 读取/创建本机备份密钥；safeStorage 不可用时抛错，由调用方降级。 */
export function loadOrCreateBackupKey(): Buffer {
  const file = keyPath()
  if (existsSync(file)) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as { v?: number; wrapped?: string }
      if (raw.v !== 1 || !raw.wrapped) throw new Error('备份密钥格式不正确')
      const b64 = safeStorage.decryptString(Buffer.from(raw.wrapped, 'base64'))
      const key = Buffer.from(b64, 'base64')
      if (key.length !== KEY_BYTES) throw new Error('备份密钥长度不正确')
      return key
    } catch (err) {
      throw new Error(`备份密钥不可用：${(err as Error).message}`)
    }
  }

  const key = randomBytes(KEY_BYTES)
  const wrapped = safeStorage.encryptString(key.toString('base64'))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ v: 1, wrapped: wrapped.toString('base64') }), {
    encoding: 'utf8',
    mode: 0o600
  })
  return key
}

/** 加密 src → dest；返回 dest 的 SHA256（用于 manifest）。v2 先 gzip 再 AES-GCM。 */
export function encryptBackupFile(src: string, dest: string): string {
  const key = loadOrCreateBackupKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const plain = gzipSync(readFileSync(src), { level: 6 })
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  const payload = Buffer.concat([MAGIC_V2, iv, tag, ciphertext])
  writeFileSync(dest, payload, { mode: 0o600 })
  return sha256Buffer(payload)
}

/** 解密 src → dest；v2 自动 gunzip，v1 旧备份兼容；magic/tag 不对或密钥不匹配时抛错。 */
export function decryptBackupFile(src: string, dest: string): void {
  const key = loadOrCreateBackupKey()
  const payload = readFileSync(src)
  if (payload.length < MAGIC_V1.length + IV_BYTES + TAG_BYTES) {
    throw new Error('不是 Leaf 加密备份（文件过短）')
  }
  const head = payload.subarray(0, MAGIC_V1.length)
  const isV2 = head.equals(MAGIC_V2)
  if (!isV2 && !head.equals(MAGIC_V1)) {
    throw new Error('不是 Leaf 加密备份（文件头不匹配）')
  }
  const offset = MAGIC_V1.length
  const iv = payload.subarray(offset, offset + IV_BYTES)
  const tag = payload.subarray(offset + IV_BYTES, offset + IV_BYTES + TAG_BYTES)
  const ciphertext = payload.subarray(offset + IV_BYTES + TAG_BYTES)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  let plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  if (isV2) plain = gunzipSync(plain)
  writeFileSync(dest, plain)
}

export function isEncryptedBackupFile(path: string): boolean {
  try {
    const head = readFileSync(path).subarray(0, MAGIC_V1.length)
    return head.equals(MAGIC_V1) || head.equals(MAGIC_V2)
  } catch {
    return false
  }
}

function sha256Buffer(buf: Buffer): string {
  // 这里只对刚写出的 ciphertext 做校验和，量级是单份备份；同步可接受。
  // 大文件路径的流式 hash 在 backupIntegrity.ts，避免循环依赖。
  return createHash('sha256').update(buf).digest('hex')
}
