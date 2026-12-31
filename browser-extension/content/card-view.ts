import { ICON_CHEVRON_DOWN, ICON_CLOCK, ICON_CLOSE } from '../shared/icons.js'
import { PIN, SHINE } from '../shared/reading-icons.js'
import { languageLabel } from '../shared/languages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type { ComparisonEngine, SiteRuntimeState, TranslateSuccessPayload } from '../shared/types.js'
import { control } from './translation-results.js'
import { renderLanguageMenu } from './language-menu.js'

/** 默认远程引擎也必须由本人点选触发，光标停留和普通选区不提交。 */
export function trigger(state: SiteRuntimeState, engine: ComparisonEngine, word: boolean, submit: () => void) {
  const wrap = document.createElement('div')
  wrap.className = 'px-trigger-wrap'
  const label = word ? '查词' : '翻译'
  const name = PROVIDER_LABELS[engine]
  const action = engine === 'native' ? label : engine === 'platform' ? 'AI ' + label
    : name.endsWith('翻译') ? name.slice(0, -2) + label : name + ' · ' + label
  wrap.append(control(action, SHINE, submit, action, 'px-trigger-btn'))
  if (engine === 'platform' || engine === 'byok') {
    const hint = document.createElement('div')
    hint.className = 'px-trigger-hint'
    hint.textContent = engine === 'byok' ? state.byok.host + ' · 服务商计费' : '使用本人额度'
    wrap.append(hint)
  }
  return wrap
}

interface LanguageOptions {
  source: string
  detected?: string
  target: string
  open: boolean
  busy: boolean
  onToggle: () => void
  onLanguage: (from: string, to: string) => void
}

/** 词头与整句工具栏共用语种菜单；长词或音标占满首行时，语种按钮自然换到下一行。 */
export function attachLanguages(head: HTMLElement, o: LanguageOptions) {
  const source = o.source === 'auto' ? o.detected || 'auto' : o.source
  const label = languageLabel(source) + ' → ' + languageLabel(o.target)
  const language = control(label, '', o.onToggle, label, 'px-lang-btn')
  language.insertAdjacentHTML('beforeend', ICON_CHEVRON_DOWN)
  language.setAttribute('aria-expanded', String(o.open))
  language.disabled = o.busy
  const title = head.querySelector('.px-word-title')
  if (title) title.append(language)
  else head.prepend(language)
  if (o.open) head.append(renderLanguageMenu({
    source: o.source, target: o.target, onLanguage: o.onLanguage,
  }))
}

export function toolbar(o: {
  languages: LanguageOptions
  pinned: boolean
  showOriginal: boolean
  onOriginal: () => void
  onPin: () => void
  onClose: () => void
}) {
  const head = document.createElement('div')
  head.className = 'px-card-head'
  const pin = control(o.pinned ? '取消置顶' : '置顶', PIN, o.onPin)
  pin.setAttribute('aria-pressed', String(o.pinned))
  const original = control('原文', '', o.onOriginal, '原文', 'px-action-link px-view-original')
  original.setAttribute('aria-pressed', String(o.showOriginal))
  head.append(original, pin, control('关闭翻译浮层', ICON_CLOSE, o.onClose))
  attachLanguages(head, o.languages)
  return head
}

export function status(body: HTMLElement, loading: boolean, error: string, copyError: boolean) {
  if (loading) {
    const line = document.createElement('div')
    line.className = 'px-loading'
    line.setAttribute('role', 'status')
    line.innerHTML = ICON_CLOCK + '<span>正在翻译...</span>'
    body.append(line)
  }
  for (const message of [error, copyError ? '复制失败，请手动选中译文复制。' : '']) {
    if (!message) continue
    const el = document.createElement('div')
    el.className = 'px-error'
    el.setAttribute('role', 'status')
    el.textContent = message
    body.append(el)
  }
}

/** 成功结果统一进入词卡；普通翻译引擎没有词性时只使用真实返回的译义。 */
export function asWord(result: TranslateSuccessPayload, word: string): TranslateSuccessPayload {
  return {
    ...result, kind: 'word',
    dictionary: result.dictionary?.senses.length
      ? { ...result.dictionary, word }
      : { word, senses: [{ pos: '', meaning: result.translation }] },
  }
}
