import { utf8ByteLength } from '../shared/languages.js'
import { lookupSegments, normalizeVocabSentence, sentenceOffset } from '../shared/vocab-context.js'

export interface SubtitleWordSelection {
  word: string
  language: string
  sourceOverride?: string
  localTranslation?: string
  sentence?: string
  wordOffset?: number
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
  for (const { segment, index, isWordLike } of lookupSegments(segmenter, original)) {
    if (!isWordLike || utf8ByteLength(segment) > 256) {
      frag.append(document.createTextNode(segment))
      continue
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'px-sub-word'
    button.tabIndex = -1
    button.textContent = segment
    button.title = '查词'
    button.setAttribute('aria-label', `查词 ${segment}`)
    button.addEventListener('click', (event) => {
      if (!event.isTrusted || !line.isConnected || line.hidden) return
      event.stopPropagation()
      onWord({
        word: segment, language, sentence, rect: button.getBoundingClientRect(),
        wordOffset: sentence ? sentenceOffset(original, index) : undefined,
      })
    })
    frag.append(button)
  }
  line.replaceChildren(frag)
}

/** 整组原字幕只占一个 Tab 位置。返回的同步函数在换句后恢复入口，不主动从网页抢焦点。 */
export function installSubtitleKeys(container: HTMLElement, original: HTMLElement, menu: HTMLElement): () => void {
  let stop: HTMLButtonElement | null = null
  original.addEventListener('focusin', event => {
    const next = event.target
    if (!(next instanceof HTMLButtonElement) || next === stop) return
    if (stop) stop.tabIndex = -1
    stop = next
    stop.tabIndex = 0
  })

  // 只处理已聚焦的字幕按钮。保留原生按钮键盘激活，避免冒泡后又触发播放器快进或暂停。
  const handle = (event: KeyboardEvent) => {
    const button = event.target
    if (!(button instanceof HTMLButtonElement) || !event.isTrusted || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation()
      if (event.repeat) event.preventDefault()
      return
    }
    const words = original.contains(button)
    if (!words && !menu.contains(button)) return
    const prev = words ? 'ArrowLeft' : 'ArrowUp'
    const next = words ? 'ArrowRight' : 'ArrowDown'
    if (event.key !== prev && event.key !== next) return
    event.stopPropagation()
    event.preventDefault()
    if (event.type !== 'keydown') return
    const group = words ? original : menu
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const index = buttons.indexOf(button)
    if (index < 0) return
    const target = buttons[(index + (event.key === prev ? -1 : 1) + buttons.length) % buttons.length]
    target.focus({ preventScroll: true })
    if (!words) target.scrollIntoView({ block: 'nearest' })
    else if (original.scrollHeight > original.clientHeight) {
      // 只滚动原字幕，避免键盘选词把整个播放器滚出网页视口。
      const line = original.getBoundingClientRect()
      const word = target.getBoundingClientRect()
      const offset = Math.min(0, word.top - line.top) || Math.max(0, word.bottom - line.bottom)
      original.scrollTop += offset * original.offsetHeight / line.height
    }
  }
  container.addEventListener('keydown', handle)
  container.addEventListener('keyup', handle)
  return () => {
    if (stop && original.contains(stop)) return
    stop = original.querySelector<HTMLButtonElement>('.px-sub-word')
    if (stop) stop.tabIndex = 0
  }
}
