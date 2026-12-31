import { utf8ByteLength } from '../shared/languages.js'
import { normalizeVocabSentence } from '../shared/vocab-context.js'

export interface SubtitleWordSelection {
  word: string
  language: string
  sentence?: string
  rect: DOMRect
}

export interface SubtitleWordArea {
  top: number
  bottom: number
}

/** 在原字幕保留标点和空格，只把可辨识的词变成可信点击入口。 */
export function renderSubtitleWords(
  line: HTMLElement,
  original: string,
  segmenter: Intl.Segmenter,
  language: string,
  onWord: (selection: SubtitleWordSelection) => void,
): void {
  if (original.length > 4096) {
    line.textContent = original
    return
  }
  const frag = document.createDocumentFragment()
  const sentence = normalizeVocabSentence(original)
  for (const { segment, isWordLike } of segmenter.segment(original)) {
    if (!isWordLike || utf8ByteLength(segment) > 256) {
      frag.append(document.createTextNode(segment))
      continue
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'px-sub-word'
    button.textContent = segment
    button.title = '查词'
    button.setAttribute('aria-label', `查词 ${segment}`)
    button.addEventListener('click', (event) => {
      if (!event.isTrusted || !line.isConnected || line.hidden) return
      event.stopPropagation()
      onWord({ word: segment, language, sentence, rect: button.getBoundingClientRect() })
    })
    frag.append(button)
  }
  line.replaceChildren(frag)
}
