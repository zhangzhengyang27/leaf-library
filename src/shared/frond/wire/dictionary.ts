export interface DictionaryMeaning {
  partOfSpeech?: string
  definitions?: Array<{ definition: string; example?: string }>
}

export interface DictionaryDefinition {
  word?: string
  phonetic?: string
  meanings?: DictionaryMeaning[]
}
