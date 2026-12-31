import { ICON_CHEVRON_DOWN, ICON_CHECK, ICON_SPARKLE } from '../shared/icons.js'
import { PROVIDER_LABELS, usesProjectTranslationKey } from '../shared/providers.js'
import { CLOUD_ENGINES } from '../shared/types.js'
import type { CloudEngine, ComparisonEngine } from '../shared/types.js'

interface EnginePickerOptions {
  selected: ComparisonEngine
  enabled: CloudEngine[] | null
  open: boolean
  busy: boolean
  signedIn: boolean
  onToggle: () => void
  onSelect: (engine: ComparisonEngine) => void
}

/** 只负责展示选项和发出选择事件，不发送文字。 */
export function renderEnginePicker(options: EnginePickerOptions): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'px-engine-picker'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'px-source px-engine-button'
  button.setAttribute('aria-label', `切换翻译引擎 · ${PROVIDER_LABELS[options.selected]}`)
  button.title = PROVIDER_LABELS[options.selected]
  button.setAttribute('aria-expanded', String(options.open))
  button.disabled = options.busy
  // 头部留给语种选择；菜单、提示和结果保留完整服务名。
  const shortLabel = options.selected === 'rapidapi' ? 'Text Translator'
    : options.selected === 'indextranslate' ? 'Index-Translate' : PROVIDER_LABELS[options.selected]
  button.innerHTML = `${ICON_SPARKLE}<span>${shortLabel}</span>${ICON_CHEVRON_DOWN}`
  button.addEventListener('click', (event) => { if (event.isTrusted) options.onToggle() })
  wrap.append(button)
  if (!options.open) return wrap

  const menu = document.createElement('div')
  menu.className = 'px-lang-menu px-engine-menu'
  for (const engine of ['native', ...CLOUD_ENGINES] as const) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = `px-lang-item px-engine-item${engine === options.selected ? ' active' : ''}`
    const ready = engine === 'native' || options.enabled?.includes(engine)
    const locked = ready && usesProjectTranslationKey(engine) && !options.signedIn
    row.disabled = !ready || Boolean(locked)
    row.innerHTML = `<span>${PROVIDER_LABELS[engine]}</span>`
    if (engine === options.selected) row.insertAdjacentHTML('beforeend', ICON_CHECK)
    if (row.disabled) {
      const status = document.createElement('small')
      status.textContent = locked ? '登录后可用' : options.enabled === null ? '检查中' : '未启用'
      if (locked) row.title = '在扩展弹窗登录平行线'
      row.append(status)
    }
    row.addEventListener('click', event => { if (event.isTrusted) options.onSelect(engine) })
    menu.append(row)
  }
  wrap.append(menu)
  return wrap
}
