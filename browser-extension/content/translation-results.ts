import { ICON_BOOKMARK_FILLED, ICON_BOOKMARK_OUTLINE, ICON_CHECK, ICON_COPY } from '../shared/icons.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type { TranslateSuccessPayload } from '../shared/types.js'

/** 本次只复制指定译文，不依赖浮窗当前选择的引擎。 */
export function renderCopyAction(
  result: TranslateSuccessPayload,
  copied: boolean,
  onCopy: (value: TranslateSuccessPayload) => void,
  compact = false,
): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'px-action-link px-copy-result'
  button.setAttribute('aria-label', `复制 ${PROVIDER_LABELS[result.provider]} 译文`)
  button.innerHTML = copied ? `${ICON_CHECK}<span>已复制</span>`
    : `${ICON_COPY}<span>${compact ? '复制' : '复制译文'}</span>`
  button.addEventListener('click', event => { if (event.isTrusted) onCopy(result) })
  return button
}

interface TranslationPanelOptions {
  role: 'fixed' | 'current' | 'previous'
  label: string
  copied: boolean
  onCopy: (result: TranslateSuccessPayload) => void
  onUnpin?: () => void
  content?: HTMLElement
}

/** 各译文独立标注来源和复制按钮；固定项的标题和位置不会随引擎切换而变。 */
export function renderTranslationPanel(
  result: TranslateSuccessPayload, options: TranslationPanelOptions,
): HTMLElement {
  const section = document.createElement('section')
  section.className = 'px-result-panel'
  section.dataset.resultRole = options.role
  if (options.role !== 'current') section.classList.add('px-prev-block', 'px-engine-previous')

  const head = document.createElement('div')
  head.className = 'px-result-head'
  const label = document.createElement('div')
  label.className = 'px-prev-label'
  label.textContent = options.label
  const actions = document.createElement('div')
  actions.className = 'px-result-actions'
  if (options.onUnpin) {
    const unpin = document.createElement('button')
    unpin.type = 'button'
    unpin.className = 'px-action-link px-unpin-translation'
    unpin.textContent = '取消固定'
    unpin.addEventListener('click', event => { if (event.isTrusted) options.onUnpin?.() })
    actions.append(unpin)
  }
  actions.append(renderCopyAction(result, options.copied, options.onCopy, true))
  head.append(label, actions)

  const content = options.content || document.createElement('div')
  if (!options.content) {
    content.className = 'px-translation'
    content.textContent = result.translation
  }
  section.append(head, content)
  return section
}

/** 词卡只展示译文和收藏入口，存储和账号隔离仍由调用方负责。 */
export function renderDictionaryBody(
  body: HTMLElement,
  dict: NonNullable<TranslateSuccessPayload['dictionary']>,
  options: {
    isSaved: boolean
    canAddSentence: boolean
    sourceSentence?: string
    onToggleBookmark: () => void
  },
): void {
  const wordHead = document.createElement('div')
  wordHead.className = 'px-word-head'
  const titleWrap = document.createElement('div')
  titleWrap.className = 'px-word-title'
  const wordEl = document.createElement('span')
  wordEl.className = 'px-word-text'
  wordEl.textContent = dict.word
  titleWrap.append(wordEl)
  if (dict.phonetic) {
    const phon = document.createElement('span')
    phon.className = 'px-phonetic'
    phon.textContent = dict.phonetic
    titleWrap.append(phon)
  }
  const bookmarkBtn = document.createElement('button')
  bookmarkBtn.type = 'button'
  bookmarkBtn.className = 'px-bookmark-btn'
  bookmarkBtn.innerHTML = options.canAddSentence
    ? `${ICON_BOOKMARK_OUTLINE}<span>补存原句</span>`
    : options.isSaved
    ? `${ICON_BOOKMARK_FILLED}<span>已记录</span>`
    : `${ICON_BOOKMARK_OUTLINE}<span>${options.sourceSentence ? '记单词和原句' : '记单词'}</span>`
  bookmarkBtn.addEventListener('click', options.onToggleBookmark)
  wordHead.append(titleWrap, bookmarkBtn)
  body.append(wordHead)

  const senses = document.createElement('div')
  senses.className = 'px-senses'
  for (const sense of dict.senses) {
    const row = document.createElement('div')
    row.className = 'px-sense-row'
    if (sense.pos) {
      const posEl = document.createElement('span')
      posEl.className = 'px-pos'
      posEl.textContent = sense.pos
      row.append(posEl)
    }
    row.append(document.createTextNode(sense.meaning))
    senses.append(row)
  }
  body.append(senses)
  if (options.sourceSentence) {
    const context = document.createElement('div')
    context.className = 'px-example-box'
    const heading = document.createElement('div')
    heading.className = 'px-example-tag'
    heading.textContent = '原句'
    const sentence = document.createElement('div')
    sentence.className = 'px-example-phrase px-word-context'
    sentence.textContent = options.sourceSentence
    context.append(heading, sentence)
    body.append(context)
  }
  if (dict.example) {
    const box = document.createElement('div')
    box.className = 'px-example-box'
    const tag = document.createElement('div')
    tag.className = 'px-example-tag'
    tag.textContent = 'AI 用法示例'
    const phrase = document.createElement('div')
    phrase.className = 'px-example-phrase'
    phrase.textContent = dict.example.phrase
    const trans = document.createElement('div')
    trans.className = 'px-example-trans'
    trans.textContent = dict.example.translation
    box.append(tag, phrase, trans)
    body.append(box)
  }
}
