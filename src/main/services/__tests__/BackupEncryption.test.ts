// @vitest-environment node
/**
 * I-03：备份加密/完整性单测。
 *
 * 用可控 safeStorage 替身（base64 包裹）验证：
 * - 加密→解密 round-trip；
 * - 文件头/tag 被改后拒绝；
 * - manifest 校验能发现内容变更。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createCipheriv, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const state = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`wrapped:${s}`, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8').replace(/^wrapped:/, '')
  }
}))

import {
  decryptBackupFile,
  encryptBackupFile,
  isEncryptedBackupFile,
  loadOrCreateBackupKey
} from '../BackupEncryption'
import {
  readBackupManifest,
  sha256File,
  verifyBackup,
  writeBackupManifest
} from '../BackupIntegrity'

describe('I-03 backup encryption / integrity', () => {
  let root: string
  let src: string
  let enc: string
  let dec: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'leaf-backup-crypto-'))
    state.userData = root
    src = join(root, 'leaf.db')
    enc = join(root, 'leaf.leafbak')
    dec = join(root, 'leaf.dec.db')
    writeFileSync(src, 'leaf-database-bytes')
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('加密文件带 LEAFBK2 头，解密后与源文件一致', async () => {
    await encryptBackupFile(src, enc)
    expect(isEncryptedBackupFile(enc)).toBe(true)
    expect(readFileSync(enc).subarray(0, 7).toString('ascii')).toBe('LEAFBK2')
    await decryptBackupFile(enc, dec)
    expect(readFileSync(dec, 'utf8')).toBe('leaf-database-bytes')
  })

  it('v2 先 gzip 再加密：重复内容明显变小', async () => {
    const big = Buffer.alloc(512 * 1024, 'leaf-database-page-')
    writeFileSync(src, big)
    await encryptBackupFile(src, enc)
    expect(readFileSync(enc).length).toBeLessThan(big.length / 2)
    await decryptBackupFile(enc, dec)
    expect(readFileSync(dec).equals(big)).toBe(true)
  })

  it('兼容读取旧版 LEAFBK1 明文密文备份', async () => {
    const key = loadOrCreateBackupKey()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const ciphertext = Buffer.concat([cipher.update(readFileSync(src)), cipher.final()])
    writeFileSync(
      enc,
      Buffer.concat([Buffer.from('LEAFBK1', 'ascii'), iv, cipher.getAuthTag(), ciphertext])
    )
    expect(isEncryptedBackupFile(enc)).toBe(true)
    await decryptBackupFile(enc, dec)
    expect(readFileSync(dec, 'utf8')).toBe('leaf-database-bytes')
  })

  it('密文被篡改后解密抛错（GCM tag 不符）', async () => {
    await encryptBackupFile(src, enc)
    const bytes = readFileSync(enc)
    bytes[bytes.length - 1] ^= 0xff
    writeFileSync(enc, bytes)
    await expect(decryptBackupFile(enc, dec)).rejects.toThrow()
  })

  it('manifest 记录 SHA256；内容变了 verify 返回 mismatch', async () => {
    const hash = await sha256File(src)
    const manifest = writeBackupManifest(src, hash, false)
    expect(manifest.encrypted).toBe(false)
    expect(readBackupManifest(src)?.sha256).toBe(hash)
    expect((await verifyBackup(src)).status).toBe('ok')

    writeFileSync(src, 'tampered')
    const r = await verifyBackup(src)
    expect(r.status).toBe('mismatch')
    expect(r.expected).toBe(hash)
    expect(r.actual).not.toBe(hash)
  })

  it('没有 manifest 时 verify 明确返回 no-manifest', async () => {
    expect(await verifyBackup(src)).toEqual({ status: 'no-manifest' })
  })
})
