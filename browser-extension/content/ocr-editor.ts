import { ICON_CLOSE } from '../shared/icons.js'
import { TARGET_LANGUAGES } from '../shared/languages.js'
import { type OcrResult, SCREENSHOT_EMPTY, SCREENSHOT_FAILED, SCREENSHOT_OCR_FAILED } from '../shared/screenshot.js'

export type OcrDraft = OcrResult | { kind: 'reading' }

/** 复用页面内的翻译卡样式，输入仅改文字，不触碰先前捕获的像素。 */
export function renderOcrEditor(options: {
  draft: OcrDraft
  dark: boolean
  serviceName: string
  targetLanguage: string
  external: boolean
  onClose: () => void
  onTranslate: (text: string, targetLanguage: string) => void
}): HTMLElement {
  const card = document.createElement('section')
  card.className = `px-card px-ocr-card${options.dark ? ' dark' : ''}`
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-label', '截图翻译')

  const header = document.createElement('div')
  header.className = 'px-card-head px-ocr-head'
  const title = document.createElement('strong')
  title.textContent = '截图翻译'
  const target = document.createElement('select')
  target.className = 'px-ocr-language'
  target.setAttribute('aria-label', '译成')
  for (const language of TARGET_LANGUAGES) target.add(new Option(language.label, language.code))
  target.value = options.targetLanguage
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'px-icon-btn'
  close.setAttribute('aria-label', '关闭翻译浮层')
  close.innerHTML = ICON_CLOSE
  close.addEventListener('click', options.onClose)
  header.append(title, target, close)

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

  const text = document.createElement('textarea')
  text.className = 'px-ocr-input'
  text.rows = 5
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
  translate.disabled = !text.value.trim()
  text.addEventListener('input', () => {
    translate.disabled = !text.value.trim()
    notice.hidden = true
  })
  translate.addEventListener('click', (event) => {
    if (event.isTrusted && text.value.trim()) options.onTranslate(text.value, target.value)
  })
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      options.onClose()
    }
  })
  foot.append(translate)
  card.append(foot)
  return card
}
