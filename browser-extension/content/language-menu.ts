import { ICON_CHECK } from '../shared/icons.js'
import { TARGET_LANGUAGES } from '../shared/languages.js'

/** 手动选到另一端的语言时互换；自动检测没有确定原语种，沿用主面板的中英交换规则。 */
export function changePair(
  source: string, target: string, side: 'source' | 'target', value: string,
): [string, string] {
  if (side === 'target') return value === source ? [target, value] : [source, value]
  if (value !== target) return [value, target]
  return [value, source === 'auto' ? target === 'en' ? 'zh-CN' : 'en' : source]
}

/** 一次提交两端的选择，不在中间状态触发翻译。 */
export function renderLanguageMenu(options: {
  source: string
  target: string
  onLanguage: (source: string, target: string) => void
}): HTMLElement {
  const menu = document.createElement('div')
  menu.className = 'px-lang-menu'
  const source = document.createElement('select')
  source.className = 'px-lang-item px-source-select'
  source.setAttribute('aria-label', '原文语言')
  source.add(new Option('原文语言 · 自动检测', 'auto'))
  for (const { label, code } of TARGET_LANGUAGES) source.add(new Option(`原文语言 · ${label}`, code))
  source.value = options.source
  source.addEventListener('change', (event) => {
    if (event.isTrusted) options.onLanguage(...changePair(options.source, options.target, 'source', source.value))
  })
  menu.append(source)
  for (const option of TARGET_LANGUAGES) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = `px-lang-item${option.code === options.target ? ' active' : ''}`
    item.innerHTML = `<span>${option.label}</span>${option.code === options.target ? ICON_CHECK : ''}`
    item.addEventListener('click', (event) => {
      if (!event.isTrusted) return
      event.stopPropagation()
      options.onLanguage(...changePair(options.source, options.target, 'target', option.code))
    })
    menu.append(item)
  }
  return menu
}
