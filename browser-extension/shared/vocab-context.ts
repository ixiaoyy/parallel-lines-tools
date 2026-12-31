import { isLatinWord, utf8ByteLength } from './languages.js'

export const MAX_VOCAB_SENTENCE_BYTES = 2048

/** 词条附带单条完整原句；不把超长材料截成看似完整的句子。 */
export function normalizeVocabSentence(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const sentence = value.replace(/\s+/gu, ' ').trim()
  return sentence && utf8ByteLength(sentence) <= MAX_VOCAB_SENTENCE_BYTES ? sentence : undefined
}

/** 在原句或字幕的分词结果上合并紧邻的连字符复合词，保留首段的 UTF-16 偏移和原始拼写。 */
export function* lookupSegments(segmenter: Intl.Segmenter, text: string) {
  const parts = Array.from(segmenter.segment(text))
  for (let i = 0; i < parts.length; i++) {
    const { index, isWordLike } = parts[i]
    let segment = parts[i].segment
    if (isWordLike && isLatinWord(segment)) {
      // 只合并词内的短连字符。空格、标点、其他文字及独立数字沿用浏览器原始分段。
      while (i + 2 < parts.length) {
        const join = parts[i + 1].segment
        const next = parts[i + 2]
        if (!/^[-\u2010\u2011]$/u.test(join) || !next.isWordLike || !isLatinWord(next.segment)) break
        segment += join + next.segment
        i += 2
      }
    }
    yield { segment, index, isWordLike }
  }
}

/** 把选区或字幕的 UTF-16 偏移转换为原句折叠空白后的偏移，不按内容猜测重复词的位置。 */
export function sentenceOffset(raw: string, start: number): number {
  const prefix = raw.slice(0, start).replace(/\s+/gu, ' ').trimStart()
  return prefix.length
}

/** 保存和回看时都核对原句片段。旧词条补存的原句可与词头大小写不同，不猜测重复词的位置。 */
export function vocabWordRange(sentence: string | undefined, word: string, offset?: number) {
  if (!sentence || offset === undefined || !Number.isInteger(offset) || offset < 0) return
  const selected = word.trim().replace(/\s+/gu, ' ')
  const end = offset + selected.length
  if (!selected || sentence.slice(offset, end).toLowerCase() !== selected.toLowerCase()) return
  return { start: offset, end }
}
