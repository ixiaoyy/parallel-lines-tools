import { utf8ByteLength } from './languages.js'

export const MAX_VOCAB_SENTENCE_BYTES = 2048

/** 词条附带单条完整原句；不把超长材料截成看似完整的句子。 */
export function normalizeVocabSentence(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const sentence = value.replace(/\s+/gu, ' ').trim()
  return sentence && utf8ByteLength(sentence) <= MAX_VOCAB_SENTENCE_BYTES ? sentence : undefined
}

/** 语种未声明或标注异常时沿用浏览器默认的分段规则。 */
export function vocabularySegmenter(
  language: string, granularity: 'sentence' | 'word',
): Intl.Segmenter {
  try {
    return new Intl.Segmenter(language && language !== 'auto' ? language : undefined, { granularity })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return new Intl.Segmenter(undefined, { granularity })
  }
}
