/**
 * Leaf × Frond · 词典服务
 *
 * - 英文释义查询走免费在线 API（dictionaryapi.dev，无需 Key，8 秒超时）
 * - macOS 可用系统词典打开；其它平台回退到在线词典页面
 */
import { shell } from 'electron'
import https from 'node:https'
import type { DictionaryDefinition } from '@shared/frond/wire/dictionary'

const MAX_WORD_LEN = 64
const TIMEOUT_MS = 8000

function sanitizeWord(word: unknown): string {
  if (typeof word !== 'string') return ''
  return word.trim().slice(0, MAX_WORD_LEN)
}

export function queryDictionary(word: string): Promise<DictionaryDefinition[]> {
  const w = sanitizeWord(word)
  if (!w) return Promise.resolve([])
  return new Promise((resolve) => {
    const req = https.get(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`,
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          resolve([])
          return
        }
        let data = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          data += chunk
          if (data.length > 512 * 1024) {
            res.destroy()
            resolve([])
          }
        })
        res.on('end', () => {
          try {
            const parsed: unknown = JSON.parse(data)
            if (!Array.isArray(parsed)) {
              resolve([])
              return
            }
            // 只传回渲染端需要展示的字段，避免把整包原样透传
            const defs: DictionaryDefinition[] = parsed.slice(0, 3).map((raw) => {
              const item = (raw ?? {}) as Record<string, unknown>
              const phonetics = Array.isArray(item.phonetics) ? item.phonetics : []
              const phonetic =
                typeof item.phonetic === 'string'
                  ? item.phonetic
                  : (phonetics.find(
                      (p): p is { text: string } =>
                        typeof p === 'object' &&
                        p !== null &&
                        typeof (p as { text?: unknown }).text === 'string'
                    )?.text ?? '')
              const meanings = Array.isArray(item.meanings)
                ? item.meanings.slice(0, 3).map((m) => {
                    const meaning = (m ?? {}) as Record<string, unknown>
                    const ds = Array.isArray(meaning.definitions) ? meaning.definitions : []
                    return {
                      partOfSpeech:
                        typeof meaning.partOfSpeech === 'string'
                          ? meaning.partOfSpeech
                          : undefined,
                      definitions: ds.slice(0, 3).map((d) => {
                        const def = (d ?? {}) as Record<string, unknown>
                        return {
                          definition: typeof def.definition === 'string' ? def.definition : '',
                          example: typeof def.example === 'string' ? def.example : undefined
                        }
                      })
                    }
                  })
                : []
              return {
                word: typeof item.word === 'string' ? item.word : w,
                phonetic,
                meanings
              }
            })
            resolve(defs)
          } catch {
            resolve([])
          }
        })
      }
    )
    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy()
      resolve([])
    })
    req.on('error', () => resolve([]))
  })
}

export async function openInDictionary(word: string): Promise<boolean> {
  const w = sanitizeWord(word)
  if (!w) return false
  const url =
    process.platform === 'darwin'
      ? `dict://${encodeURIComponent(w)}`
      : `https://www.merriam-webster.com/dictionary/${encodeURIComponent(w)}`
  await shell.openExternal(url)
  return true
}