import { control, copyAction } from './translation-results.js'
import { changePair } from './language-menu.js'
import { SWAP } from '../shared/reading-icons.js'
import { ICON_CLOSE } from '../shared/icons.js'
import { TARGET_LANGUAGES } from '../shared/languages.js'
import { type OcrResult, SCREENSHOT_EMPTY, SCREENSHOT_FAILED, SCREENSHOT_OCR_FAILED } from '../shared/screenshot.js'

export type EditedOcr = {
  kind: 'text'
  text: string
  position: { start: number; end: number; direction: HTMLTextAreaElement['selectionDirection']; scroll: number }
}
export type OcrDraft = OcrResult | EditedOcr | { kind: 'reading' }

/** 只在截图编辑器挂载后定位。等待识别时已切到网页输入框，就保留网页焦点。 */
export function focusOcrEditor(layer: HTMLElement, draft: OcrDraft): void {
  const field = layer.querySelector<HTMLTextAreaElement>('.px-ocr-input')
  if (!field || document.hidden || !document.hasFocus() || document.activeElement !== document.body ||
      document.body.isContentEditable) return
  const pos = 'position' in draft ? draft.position : undefined
  field.setSelectionRange(pos?.start ?? 0, pos?.end ?? 0, pos?.direction)
  field.focus({ preventScroll: true })
  field.scrollTop = pos?.scroll ?? 0
}

// 双语 OCR 常在相邻汉字间插入一个半角空格。保留英文、数字、制表符和多空格列距。
const hanGap = /(?<=\p{Script=Han}) (?=\p{Script=Han})/gu

/** 只应用户点击处理段内换行。保留空行、列表和句末，不对词内连字符做猜测性删除。 */
function unwrapLines(text: string): string {
  return text.replace(/(\S)[^\S\n]*\n[^\S\n]*(?=\S)/gu, (match, last: string, index: number) => {
    const tail = text.slice(index + match.length, index + match.length + 12)
    if (/[。！？.!?;；:：]$/u.test(last) || /^(?:[-*•]|\d+[.)、])\s/u.test(tail)) return match
    const compact = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，、-]/u.test(last)
      || /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。！？、,.)]/u.test(tail)
    return last + (compact ? '' : ' ')
  })
}

/** 复用页面内的翻译卡样式，输入仅改文字，不触碰先前捕获的像素。 */
export function renderOcrEditor(options: {
  draft: OcrDraft
  dark: boolean
  serviceName: string
  sourceLanguage: string
  targetLanguage: string
  external: boolean
  onClose: () => void
  onTranslate: (draft: EditedOcr, sourceLanguage: string, targetLanguage: string) => void
}): HTMLElement {
  const card = document.createElement('section')
  card.className = `px-card px-ocr-card${options.dark ? ' dark' : ''}`
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-label', '截图翻译')

  const header = document.createElement('div')
  header.className = 'px-card-head px-ocr-head'
  const title = document.createElement('strong')
  title.textContent = '截图翻译'
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'px-icon-btn'
  close.setAttribute('aria-label', '关闭翻译浮层')
  close.innerHTML = ICON_CLOSE
  close.addEventListener('click', options.onClose)
  header.append(title, close)

  const body = document.createElement('div')
  body.className = 'px-card-body px-ocr-body'
  const notice = document.createElement('p')
  notice.className = 'px-ocr-notice'
  notice.setAttribute('role', 'status')
  const reading = options.draft.kind === 'reading'
  notice.textContent = reading ? '识别中…'
    : options.draft.kind === 'empty' ? SCREENSHOT_EMPTY
      : options.draft.kind === 'capture-failed' ? SCREENSHOT_FAILED
        : options.draft.kind === 'recognition-failed' ? SCREENSHOT_OCR_FAILED : ''
  notice.hidden = !notice.textContent
  body.append(notice)
  card.append(header, body)
  if (reading || options.draft.kind === 'capture-failed') return card

  // 只更新两个选择框，避免改语种时重建编辑器、丢失文本或撤销历史。
  const pair = document.createElement('div')
  pair.className = 'px-ocr-pair'
  const source = document.createElement('select')
  source.setAttribute('aria-label', '原文语言')
  source.add(new Option('自动检测', 'auto'))
  const target = document.createElement('select')
  target.setAttribute('aria-label', '译成')
  for (const language of TARGET_LANGUAGES) {
    source.add(new Option(language.label, language.code))
    target.add(new Option(language.label, language.code))
  }
  const swap = document.createElement('button')
  swap.type = 'button'
  swap.className = 'px-icon-btn px-ocr-swap'
  swap.title = '交换语言'
  swap.setAttribute('aria-label', swap.title)
  swap.innerHTML = SWAP
  let from = options.sourceLanguage, to = options.targetLanguage
  source.value = from
  target.value = to
  const updatePair = (side: 'source' | 'target', value: string) => {
    const [nextFrom, nextTo] = changePair(from, to, side, value)
    from = source.value = nextFrom
    to = target.value = nextTo
  }
  source.addEventListener('change', () => updatePair('source', source.value))
  target.addEventListener('change', () => updatePair('target', target.value))
  swap.addEventListener('click', () => updatePair('source', to))
  pair.append(source, swap, target)
  body.prepend(pair)

  const text = document.createElement('textarea')
  text.className = 'px-ocr-input'
  text.rows = 5
  text.spellcheck = false
  text.setAttribute('aria-label', '识别文字')
  text.value = options.draft.kind === 'text' ? options.draft.text : ''
  body.append(text)
  if (options.external) {
    const note = document.createElement('p')
    note.className = 'px-ocr-notice'
    note.textContent = `只将编辑后的文字发送给 ${options.serviceName}，不发送截图。`
    body.append(note)
  }

  const foot = document.createElement('div')
  foot.className = 'px-card-foot'
  const translate = document.createElement('button')
  translate.type = 'button'
  translate.className = 'px-primary-btn px-ocr-translate'
  translate.textContent = '翻译'
  const copy = copyAction('复制原文', () => text.value, failed => {
    if (!failed) { notice.hidden = true; return }
    // 网页拒绝剪贴板写入时保留选区，可直接使用系统复制快捷键。
    text.focus()
    text.select()
    notice.textContent = /Mac/.test(navigator.platform) ? '⌘ C' : 'Ctrl + C'
    notice.hidden = false
  }, '复制原文')
  // 两个开关从最近一次手动输入派生，分别撤销时不会覆盖另一项修改。
  let original = text.value
  let joined = false
  let cleaned = false
  const join = control('合并断行', '', () => {
    joined = !joined
    applyEdits()
  }, '', 'px-action-link px-ocr-join')
  const clean = control('清理空格', '', () => {
    cleaned = !cleaned
    applyEdits()
  }, '', 'px-action-link px-ocr-clean')

  /** 文本变化只更新本地操作状态，不提交、复制或重建编辑器。 */
  function update() {
    copy.resetFeedback()
    copy.disabled = translate.disabled = !text.value.trim()
    join.hidden = !joined && unwrapLines(original) === original
    clean.hidden = !cleaned && original.search(hanGap) < 0
    join.title = join.textContent = joined ? '撤销合并' : '合并断行'
    clean.title = cleaned ? '撤销清理' : '清理汉字之间的单个空格'
    clean.textContent = cleaned ? '撤销清理' : '清理空格'
    join.setAttribute('aria-label', join.textContent)
    clean.setAttribute('aria-label', clean.textContent)
  }

  /** 固定先清理再合并，先后点选的结果一致。 */
  function applyEdits() {
    const spaced = cleaned ? original.replace(hanGap, '') : original
    text.value = joined ? unwrapLines(spaced) : spaced
    notice.hidden = true
    update()
  }

  update()
  text.addEventListener('input', () => {
    original = text.value
    cleaned = joined = false
    notice.hidden = true
    update()
  })
  /** 位置只跟随本次编辑草稿，不随翻译请求发送。 */
  function submit(): void {
    if (!text.value.trim()) return
    options.onTranslate({
      kind: 'text', text: text.value,
      position: { start: text.selectionStart, end: text.selectionEnd, direction: text.selectionDirection, scroll: text.scrollTop },
    }, from, to)
  }

  // 保留原生编辑、选区和输入法行为，不让冒泡到网页的按键触发播放器等快捷键。
  for (const name of ['keyup', 'keypress', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend']) {
    text.addEventListener(name, event => event.stopPropagation())
  }
  translate.addEventListener('click', event => {
    if (event.isTrusted) submit()
  })
  // 松开回车再提交，否则按下时重绘会把这次 keyup 交给网页。失焦或输入法接管即取消。
  let armed = false
  text.addEventListener('blur', () => { armed = false })
  text.addEventListener('compositionstart', () => { armed = false })
  text.addEventListener('keyup', event => {
    if (!event.isTrusted || event.key !== 'Enter' || !armed) return
    armed = false
    if (!event.isComposing) submit()
  })
  card.addEventListener('keydown', (event) => {
    if (event.target === text) event.stopPropagation()
    if (!event.isTrusted || event.isComposing) return
    if (event.key === 'Enter' && event.target === text && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      if (!event.repeat) armed = true
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      options.onClose()
    }
  })
  translate.title = /Mac/.test(navigator.platform) ? '翻译 · ⌘ Enter' : '翻译 · Ctrl + Enter'
  foot.append(copy, join, clean, translate)
  card.append(foot)
  return card
}
