import { detectSourceLanguage, selectionLanguageHint } from '../shared/languages.js'
import type { ComparisonEngine, TranslateSuccessPayload } from '../shared/types.js'
import type { SelectionSnapshot } from './selection.js'

type Point = Pick<SelectionSnapshot, 'text' | 'wordOffset' | 'languageHint' | 'sourceLang'>

/** 同一次选区内按引擎、语种和词头复用结果。自动检测时分开同形异义词。 */
export function lookupKey(selection: SelectionSnapshot, engine: ComparisonEngine, from: string, to: string): string {
  const word = selection.kind === 'word' ? selection.text : ''
  const hint = word && from === 'auto' ? selectionLanguageHint(word, selection.languageHint) : ''
  return [engine, from, to, hint, word].join(':')
}

/** 只记录本次选区最初的词头和位置，不另存网页节点或跨选区的历史记录。 */
export class SentenceLookup {
  private first?: Point

  get active(): boolean { return !!this.first }

  clear(): void { this.first = undefined }

  /** 只接受当前原句中实际存在的词，原文语言优先采用该词对应的行内标记。 */
  select(snapshot: SelectionSnapshot, text: string, offset: number): SelectionSnapshot | undefined {
    if (!snapshot.sourceSentence || snapshot.sourceSentence.slice(offset, offset + text.length) !== text) return
    this.first ??= {
      text: snapshot.text, wordOffset: snapshot.wordOffset,
      languageHint: snapshot.languageHint, sourceLang: snapshot.sourceLang,
    }
    const inline = snapshot.inlineLanguages?.find(run => run.start <= offset && run.end >= offset + text.length)
    const languageHint = inline?.hint ?? snapshot.sentenceHint ?? snapshot.languageHint
    return { ...snapshot, text, wordOffset: offset, languageHint, sourceLang: detectSourceLanguage(text, languageHint) }
  }

  /** 返回操作只读当前方向和引擎的成功缓存；原来的多词短语不受原句重新分词影响。 */
  original(snapshot: SelectionSnapshot, cache: ReadonlyMap<string, TranslateSuccessPayload>,
           engine: ComparisonEngine, from: string, to: string) {
    const first = this.first
    if (!first || (first.wordOffset === snapshot.wordOffset && first.text === snapshot.text)) return
    const selection = { ...snapshot, ...first }
    const result = cache.get(lookupKey(selection, engine, from, to))
    if (result) return { selection, result }
  }
}
