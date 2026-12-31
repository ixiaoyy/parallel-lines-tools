import { ICON_BACK, ICON_CHECK, ICON_CLOSE, ICON_COPY } from '../shared/icons.js'
import { revealSentenceWord } from './floating-placement.js'
import type { SelectionSnapshot } from './selection.js'
import { pronounce } from '../shared/local-speech.js'
import { COMPARE, SHINE, STAR } from '../shared/reading-icons.js'
import { lookupSegments } from '../shared/vocab-context.js'
import { utf8ByteLength, vocabularySegmenter } from '../shared/languages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type { TranslateSuccessPayload as Result } from '../shared/types.js'

/** 影子浮窗操作仅响应真实点击；动态数据一律走 textContent。 */
export function control(label: string, icon: string, run: () => void, text = '', cls = 'px-icon-btn') {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = cls
  b.title = label
  b.setAttribute('aria-label', label)
  b.innerHTML = icon
  if (text) b.append(document.createTextNode(text))
  b.addEventListener('click', e => { if (e.isTrusted && b.isConnected) run() })
  return b
}

function block(className: string, text?: string): HTMLDivElement {
  const node = document.createElement('div')
  node.className = className
  if (text) node.textContent = text
  return node
}

// 位置只绑定到当前选区或一次翻译结果；不保存正文、网址和跨会话阅读记录。
const paneOwner = new WeakMap<HTMLElement, object>()
const readingOffset = new WeakMap<object, { top: number; left: number }>()

/** 菜单、收藏、异步回包都会重绘。先记录旧面板的读到位置，在新布局完成后按原结果恢复。 */
export function redrawCard(layer: HTMLElement, paint: () => void): void {
  const engineMenu = () => layer.querySelector<HTMLElement>('.px-engine-options')
  const prior = engineMenu()
  const priorScroll = prior?.scrollTop
  const previousSentence = layer.querySelector<HTMLElement>('.px-sentence')
  const sentenceScroll = previousSentence?.scrollTop ?? 0
  const sentenceHeight = previousSentence?.clientHeight
  const panes = () => layer.querySelectorAll<HTMLElement>('.px-translation,.px-original-text,.px-definition,.px-senses')
  for (const pane of panes()) {
    const owner = paneOwner.get(pane)
    if (owner) readingOffset.set(owner, { top: pane.scrollTop, left: pane.scrollLeft })
  }
  paint()
  const sentence = layer.querySelector<HTMLElement>('.px-sentence')
  if (sentence && sentence.scrollHeight > sentence.clientHeight) {
    // 原句尚在时沿用阅读位置；同一词的收藏或菜单重绘不把用户拉回选词处。
    const same = previousSentence && sentence.textContent === previousSentence.textContent
    if (same) sentence.scrollTop = sentenceScroll
    const offset = (el: HTMLElement) => el.querySelector<HTMLElement>('[aria-current]')?.dataset.offset
    if (!same || sentenceHeight !== sentence.clientHeight || offset(sentence) !== offset(previousSentence)) {
      revealSentenceWord(sentence)
    }
  }
  // 菜单避让完成后，只在首次展开或当前项刚加载时定位。重绘时按原位置继续浏览。
  const menu = engineMenu()
  if (menu && menu.scrollHeight > menu.clientHeight) {
    const selected = '.px-engine-option[aria-pressed=true]'
    const active = menu.querySelector<HTMLElement>(selected)
    if (active && !prior?.querySelector(selected)) {
      if (active.offsetTop + active.offsetHeight > menu.clientHeight) {
        menu.scrollTop = active.offsetTop - (menu.clientHeight - active.offsetHeight) / 2
      }
    } else if (priorScroll !== undefined) menu.scrollTop = priorScroll
  }
  for (const pane of panes()) {
    const owner = paneOwner.get(pane)
    if (!owner) continue
    // 可滚动的原文与译文各自可用 Tab 聚焦，短文不增加键盘停靠点。
    if (pane.getAttribute('role') === 'region' && (pane.scrollHeight > pane.clientHeight || pane.scrollWidth > pane.clientWidth)) pane.tabIndex = 0
    const offset = readingOffset.get(owner)
    if (offset) pane.scrollTo(offset.left, offset.top)
  }
}

interface Actions {
  sourceOwner: object
  table?: SelectionSnapshot['table']
  formatting?: SelectionSnapshot['formatting']
  source: string
  sourceLang: string
  sentence?: string
  wordOffset?: number
  previousLabel: string
  fixed: Result | null
  other: Result | null
  otherIsCurrent: boolean
  onCompare: () => void
  onLookup: (text: string, offset: number) => void
  returnWord?: { text: string; run: () => void }
  sentenceTranslation?: string
  onCopyState: (failed: boolean) => void
  saved: boolean
  canAdd: boolean
  onBookmark: () => void
}

function star(o: Actions, word: boolean) {
  const label = o.canAdd ? '补存原句' : o.saved ? '取消收藏'
    : !word ? '收藏原文和译文' : o.sentence ? '记单词和原句' : '记单词'
  const b = control(label, STAR, o.onBookmark)
  b.classList.add('px-star')
  b.setAttribute('aria-pressed', String(o.saved))
  return b
}

/** 复制反馈跟随按钮而不是译文内容，相同译文也能独立复制；不重绘整个浮窗。 */
export function copyAction(
  label: string, value: () => string, onState: (failed: boolean) => void, caption = '',
) {
  let timer: number | undefined
  let revision = 0
  const button = control(label, ICON_COPY, async () => {
    const text = value()
    if (!text.trim() || button.hasAttribute('aria-busy')) return
    const attempt = ++revision
    clearTimeout(timer)
    button.setAttribute('aria-busy', 'true')
    try {
      await navigator.clipboard.writeText(text)
      if (!button.isConnected || revision !== attempt || value() !== text) return
      onState(false)
      button.setAttribute('aria-label', '已复制')
      button.title = '已复制'
      button.innerHTML = ICON_CHECK
      if (caption) button.append('已复制')
      button.classList.add('px-copied')
      timer = window.setTimeout(reset, 1500)
    } catch {
      if (button.isConnected && revision === attempt && value() === text) {
        reset()
        onState(true)
      }
    } finally {
      button.removeAttribute('aria-busy')
    }
  }, caption, caption ? 'px-action-link' : 'px-icon-btn')
  function reset() {
    revision++
    clearTimeout(timer)
    button.setAttribute('aria-label', label)
    button.title = label
    button.innerHTML = ICON_COPY
    if (caption) button.append(caption)
    button.classList.remove('px-copied')
  }
  button.classList.add('px-copy')
  return Object.assign(button, { resetFeedback: reset })
}

/** 返回值仍按原始文本复制。只有行列结构与选区完全相同的结果才对齐展示。 */
function readingText(className: string, text: string, { table: shape, formatting }: Actions): HTMLElement {
  if (!shape) {
    const pane = block(className, text)
    if (formatting) {
      // 代码原本不折行时保留横向滚动；允许软换行的段落在窄浮窗内继续折行。
      if (!formatting.wrap) pane.classList.add('px-formatted')
      pane.style.tabSize = formatting.tabSize
    }
    return pane
  }
  const lines = text.split(/\r?\n/).map(line => line.split('\t'))
  if (lines.length !== shape.rows || lines.some(line => line.length !== shape.columns)) return block(className, text)
  const pane = block(className)
  const table = document.createElement('table')
  table.className = 'px-selection-table'
  // 宽表可横向查看，不把数值和单位压成逐字换行。
  table.style.minWidth = `${shape.columns * 6}em`
  for (const [i, line] of lines.entries()) {
    const row = table.insertRow()
    for (const value of line) {
      const cell = document.createElement(i === 0 && shape.heading ? 'th' : 'td')
      cell.textContent = value
      row.append(cell)
    }
  }
  pane.append(table)
  return pane
}

/** 只复制已显示的内容，译文尚未就绪时不显示双语操作，也不触发翻译。 */
function sourceTools(label: string, text: string, translated: string | undefined, o: Actions) {
  const tools = block('px-original-tools')
  if (translated) {
    tools.append(copyAction('复制双语', () => text + '\n\n' + translated, o.onCopyState, '复制双语'))
  }
  tools.append(copyAction(label, () => text, o.onCopyState))
  return tools
}

/** 展开时只读本次选区的原文快照；截图场景为用户提交的修正文本。 */
export function originalText(body: HTMLElement, o: Actions, current?: Result): void {
  const section = block('px-original')
  const heading = block('px-result-head', '原文')
  heading.append(sourceTools('复制原文', o.source, current?.translation, o))
  const original = readingText('px-original-text', o.source, o)
  original.setAttribute('role', 'region')
  original.setAttribute('aria-label', '原文')
  paneOwner.set(original, o.sourceOwner)
  section.append(heading, original)
  body.append(section)
}

/** 来源和复制始终绑定同一份结果，不能从正在请求的引擎推断。 */
function translationHeading(result: Result, o: Actions, label: string): HTMLElement {
  const name = PROVIDER_LABELS[result.provider]
  const head = block('px-result-head', label + ' · ' + name)
  head.append(copyAction('复制 ' + name + ' 译文', () => result.translation, o.onCopyState))
  return head
}

/** 只在选择对照或保留旧结果时显示来源，两条译文各自复制。 */
function translation(body: HTMLElement, result: Result, o: Actions, label?: string) {
  const section = block('px-result')
  if (label) section.append(translationHeading(result, o, label))
  const text = readingText('px-translation', result.translation, o)
  text.setAttribute('role', 'region')
  text.setAttribute('aria-label', PROVIDER_LABELS[result.provider] + ' 译文')
  paneOwner.set(text, result)
  section.append(text)
  body.append(section)
}

/** 当前选中了固定项时，另一份是上一条；换语言和失败后也不能将旧结果标成当前译文。 */
function otherLabel(o: Actions): string | undefined {
  if (!o.otherIsCurrent) return o.previousLabel
  return o.fixed ? '当前' : undefined
}

/** 两个引擎分别显示；只有单条结果且语言方向不变时才把等待中的来源和复制放到页脚。 */
export function translationPair(body: HTMLElement, foot: HTMLElement, o: Actions, switching: boolean) {
  if (o.fixed) translation(body, o.fixed, o, '固定')
  if (!o.other || o.other === o.fixed) return
  if (switching && !o.fixed) {
    foot.prepend(translationHeading(o.other, o, o.previousLabel))
    translation(body, o.other, o)
  } else {
    translation(body, o.other, o, otherLabel(o))
  }
}

/** 词卡和译文卡共用对照状态；只切换显示，不触发新请求。 */
export function compareAction(o: Actions) {
  const label = o.fixed ? '退出对照' : '对照'
  const b = control(label, COMPARE, o.onCompare, label, 'px-action-link px-compare')
  b.setAttribute('aria-pressed', String(!!o.fixed))
  return b
}

export function textTools(foot: HTMLElement, result: Result, o: Actions) {
  foot.append(pronounce(o.source, o.sourceLang), star(o, false))
  if (!o.fixed) foot.append(copyAction('复制译文', () => result.translation, o.onCopyState))
  foot.append(compareAction(o))
}

/** 原句只用文本节点；以选区的实际位置高亮。同一句其他词只在明确点击时单独提交。 */
function renderSentence(o: Actions, engine: Result['provider']) {
  const context = block('px-example')
  const heading = block('px-result-head')
  const title = block('px-sentence-title', '原句')
  if (o.returnWord) {
    // 返回按钮只在原词已有当前引擎缓存时出现，长词的完整拼写在标题和辅助标签中保留。
    const back = control('返回选词 ' + o.returnWord.text, ICON_BACK, o.returnWord.run, '', 'px-word-back')
    const name = document.createElement('span')
    name.textContent = o.returnWord.text
    back.append(name)
    title.append(back)
  }
  heading.append(title)
  const text = o.sentence!
  heading.append(sourceTools('复制原句', text, o.sentenceTranslation, o))
  const line = block('px-context px-sentence')
  const segmenter = vocabularySegmenter(o.sourceLang, 'word')
  const start = o.wordOffset
  const source = o.source.replace(/\s+/gu, ' ').trim()
  const marked = start !== undefined && text.slice(start, start + source.length) === source
  const end = marked ? start + source.length : 0
  // 整句分词后定位选区。部分选中或跨词时，不能把选区两侧的残片变成可查询的单词。
  let cursor = 0
  for (const { segment, isWordLike, index } of lookupSegments(segmenter, text)) {
    if (marked && start < index + segment.length && index < end) {
      if (cursor <= start) {
        const mark = document.createElement('strong')
        mark.dataset.offset = String(start)
        mark.tabIndex = 0
        mark.setAttribute('aria-current', 'true')
        mark.textContent = source
        line.append(text.slice(cursor, start), mark)
        cursor = end
      }
      continue
    }
    if (!isWordLike || utf8ByteLength(segment) > 256) continue
    const label = '查词 ' + segment + ' · ' + PROVIDER_LABELS[engine]
    const word = control(label, '', () => o.onLookup(segment, index), segment, 'px-context-word')
    word.tabIndex = -1
    word.dataset.offset = String(index)
    line.append(text.slice(cursor, index), word)
    cursor = index + segment.length
  }
  line.append(text.slice(cursor))
  if (!marked) {
    const first = line.querySelector('button')
    if (first) first.tabIndex = 0
  }
  context.append(heading, line)
  if (o.sentenceTranslation) context.append(block('px-example-trans', o.sentenceTranslation))
  return context
}

/** 复制词卡里实际显示的全部义项，不用模型返回的简译替代词性和释义。 */
function copySenses(label: string, result: Result, o: Actions) {
  return copyAction(label, () => result.dictionary!.senses
    .map(sense => sense.pos ? sense.pos + ' ' + sense.meaning : sense.meaning)
    .join('\n'), o.onCopyState)
}

/** 同词切换时保留原有释义。每组明确标出引擎，复制操作只绑定对应的结果。 */
function wordDefinitions(body: HTMLElement, o: Actions) {
  const paired = o.fixed?.dictionary && o.other?.dictionary && o.fixed !== o.other
  const append = (result: Result, label?: string) => {
    const section = block('px-result')
    const dictionary = result.dictionary!
    const engine = PROVIDER_LABELS[result.provider]
    if (label) {
      const heading = block('px-result-head', label + ' · ' + engine)
      if (paired && dictionary.senses.length > (o.sentence ? 2 : 3)) {
        heading.append(block('px-sense-count', dictionary.senses.length + ' 条'))
      }
      heading.append(copySenses('复制 ' + engine + ' 释义', result, o))
      section.append(heading)
    }
    // 只有真正对照时才分开滚动；标题与复制留在区域外，切换、重绘后按各自结果恢复位置。
    const senses = paired ? block('px-senses') : section
    if (paired) {
      senses.setAttribute('role', 'region')
      senses.setAttribute('aria-label', engine + ' 释义')
      paneOwner.set(senses, dictionary)
      section.append(senses)
    }
    for (const sense of dictionary.senses) {
      const line = block('px-sense')
      if (sense.pos) line.append(block('px-pos', sense.pos))
      line.append(block('px-meaning', sense.meaning))
      senses.append(line)
    }
    body.append(section)
  }
  if (o.fixed?.dictionary) append(o.fixed, '固定')
  if (o.other?.dictionary && o.other !== o.fixed) {
    append(o.other, otherLabel(o))
  }
}

/** 同词换引擎保留上一条；换词已清空旧结果。等待期间不能误收藏到新引擎的词本。 */
export function pendingWord(
  o: Actions, engine: Result['provider'], picker: HTMLElement, onClose: () => void, action: HTMLButtonElement,
) {
  const head = block('px-word-head')
  const title = block('px-word-title')
  title.append(block('px-word', o.source), pronounce(o.source, o.sourceLang))
  head.append(title, control('关闭翻译浮层', ICON_CLOSE, onClose))
  const body = block('px-card-body px-definition')
  const feedback = block('px-lookup-status')
  body.append(feedback)
  wordDefinitions(body, o)
  if (o.sentence) body.append(renderSentence(o, engine))
  const foot = block('px-card-foot px-word-foot')
  foot.append(action)
  if (o.fixed) foot.append(compareAction(o))
  foot.append(picker)
  return { head, body, foot, feedback }
}

/** 词卡不补造音标和例句；仅展示引擎所给释义及网页上的实际上下文。 */
export function dictionary(
  result: Result, o: Actions, engineMenu: HTMLElement, onClose: () => void, onAI: () => void, signedIn: boolean,
) {
  const head = block('px-word-head')
  const dict = result.dictionary!
  const title = block('px-word-title')
  title.append(block('px-word', o.source))
  if (dict.phonetic) title.append(block('px-phonetic', dict.phonetic))
  title.append(pronounce(o.source, o.sourceLang))
  head.append(title, star(o, true), control('关闭翻译浮层', ICON_CLOSE, onClose))
  const body = block('px-card-body px-definition')
  paneOwner.set(body, result)
  wordDefinitions(body, o)
  if (o.sentence) body.append(renderSentence(o, result.provider))
  if (dict.example) {
    const sample = block('px-example')
    sample.append(block('px-result-head', 'AI 用法示例'), block('px-context', dict.example.phrase),
      block('px-example-trans', dict.example.translation))
    body.append(sample)
  }

  const foot = block('px-card-foot px-word-foot')
  if (o.saved) {
    const status = control(o.canAdd ? '补存原句' : '取消收藏', ICON_CHECK, o.onBookmark,
      o.canAdd ? '补存原句' : '已存入生词本', 'px-action-link px-saved')
    foot.append(status)
  }
  if (!o.fixed) foot.append(copySenses('复制释义', result, o))
  foot.append(compareAction(o), engineMenu)
  if (result.provider !== 'platform') {
    const ai = control(signedIn ? 'AI 详解 · 本人额度' : '登录平行线 · AI 详解', SHINE, onAI, 'AI 详解', 'px-action-link')
    foot.append(ai)
  }
  return { head, body, foot }
}
