/**
 * Frond · 数据加密工具
 *
 * AES-256-GCM 对称加密，用于敏感数据本地存储加密：
 * - 剪贴板历史文本内容
 * - 片段内容
 * - WebDAV 密码
 * - AI API Key
 *
 * 密钥管理：
 * - 首次使用时生成 32 字节随机密钥，存储在 userData/.frond-key
 * - 密钥文件权限设为 0600（仅所有者可读）
 *
 * 加密格式：base64(iv + authTag + ciphertext)，前缀 "enc:" 标识
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'
import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'fs'
import { log } from '../services/LogService'

const ALGO = 'aes-256-gcm'
const IV_LEN = 12
const TAG_LEN = 16
const KEY_LEN = 32
const ENC_PREFIX = 'enc:'

let cachedKey: Buffer | null = null

function getKeyPath(): string {
  // 优先使用合并后的新密钥文件；旧 Frond 安装目录里的 .frond-key 仍兼容读取，
  // 首次在新路径生成后即固定使用新文件（不迁移源机器数据时互不影响）。
  const primary = join(app.getPath('userData'), '.leaf-frond-key')
  if (existsSync(primary)) return primary
  const legacy = join(app.getPath('userData'), '.frond-key')
  if (existsSync(legacy)) return legacy
  return primary
}

/** 获取或生成加密密钥 */
function getKey(): Buffer {
  if (cachedKey) return cachedKey

  const keyPath = getKeyPath()
  if (existsSync(keyPath)) {
    try {
      const raw = readFileSync(keyPath, 'utf8').trim()
      cachedKey = Buffer.from(raw, 'hex')
      if (cachedKey.length === KEY_LEN) return cachedKey
    } catch (e) {
      // 批 7b 空 catch 清账（原注释：* 密钥文件损坏，重新生成）
      log.debug('crypto', '* 密钥文件损坏，重新生成', e)
    }
  }

  // 生成新密钥
  const newKey = randomBytes(KEY_LEN)
  const dir = app.getPath('userData')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  writeFileSync(keyPath, newKey.toString('hex'), { mode: 0o600 })
  try {
    chmodSync(keyPath, 0o600)
  } catch (e) {
    // 批 7b 空 catch 清账（原注释：* 权限设置失败不影响功能）
    log.debug('crypto', '* 权限设置失败不影响功能', e)
  }
  cachedKey = newKey
  return newKey
}

/**
 * 加密文本
 * @param plaintext 明文
 * @returns 加密后的字符串（enc: 前缀 + base64）
 */
export function encryptText(plaintext: string): string {
  if (!plaintext) return plaintext
  // 注意：总是加密。此前「enc: 开头则原样返回」的短路会让恰好以 enc: 开头的
  // 明文不加密落盘；防重复加密由调用方负责（如 AIService 的 startsWith 判断）
  try {
    const key = getKey()
    const iv = randomBytes(IV_LEN)
    const cipher = createCipheriv(ALGO, key, iv)
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    const combined = Buffer.concat([iv, tag, encrypted])
    return ENC_PREFIX + combined.toString('base64')
  } catch (err) {
    // 加密失败绝不能静默降级为明文落盘——那会让「敏感数据加密」变成摆设。
    // 唯一正确的语义是让写入显式失败，密钥环境损坏时尽快暴露。
    throw new Error(`加密失败，拒绝明文落盘: ${(err as Error)?.message ?? String(err)}`)
  }
}

/**
 * 解密文本
 * @param ciphertext 加密后的字符串（enc: 前缀 + base64）
 * @returns 明文；非加密格式原样返回（明文旧数据），解密失败返回空串
 */
export function decryptText(ciphertext: string): string {
  if (!ciphertext || !ciphertext.startsWith(ENC_PREFIX)) return ciphertext
  try {
    const key = getKey()
    const raw = Buffer.from(ciphertext.slice(ENC_PREFIX.length), 'base64')
    if (raw.length < IV_LEN + TAG_LEN) {
      // 底层工具不经 LogService（会构成 crypto→LogService→database→migrations→crypto 环，批 7a）；
      // console 由主进程日志管道镜像
      console.error('[crypto] decrypt failed: payload too short')
      return ''
    }
    const iv = raw.subarray(0, IV_LEN)
    const tag = raw.subarray(IV_LEN, IV_LEN + TAG_LEN)
    const encrypted = raw.subarray(IV_LEN + TAG_LEN)
    const decipher = createDecipheriv(ALGO, key, iv)
    decipher.setAuthTag(tag)
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
    return decrypted.toString('utf8')
  } catch {
    // 解密失败 = 密钥丢失/轮换或数据损坏，唯一诚实的语义是空串：
    // 返回密文字符串会让 UI 显示乱码、让密码字段拿乱码去静默连接
    console.error('[crypto] decrypt failed: key mismatch or corrupted data')
    return ''
  }
}
