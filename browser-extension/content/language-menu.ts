import { ICON_CHECK } from '../shared/icons.js'
import { TARGET_LANGUAGES } from '../shared/languages.js'

/** 同一语种选择规则可用于网页文字和截图识别后的文字。 */
export function renderLanguageMenu(options: {
  allowSource: boolean
  source: string
  target: string
  onSource: (code: string) => void
  onTarget: (code: string) => void
}): HTMLElement {
  const menu = document.createElement('div')
  menu.className = 'px-lang-menu'
  if (options.allowSource) {
    const source = document.createElement('select')
    source.className = 'px-lang-item px-source-select'
    source.setAttribute('aria-label', '原文语言')
    source.add(new Option('原文语言 · 自动检测', 'auto'))
    for (const { label, code } of TARGET_LANGUAGES) source.add(new Option(`原文语言 · ${label}`, code))
    source.value = options.source
    source.addEventListener('change', (event) => {
      if (event.isTrusted) options.onSource(source.value)
    })
    menu.append(source)
  }
  for (const option of TARGET_LANGUAGES) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = `px-lang-item${option.code === options.target ? ' active' : ''}`
    item.innerHTML = `<span>${option.label}</span>${option.code === options.target ? ICON_CHECK : ''}`
    item.addEventListener('click', (event) => {
      if (!event.isTrusted) return
      event.stopPropagation()
      options.onTarget(option.code)
    })
    menu.append(item)
  }
  return menu
}
