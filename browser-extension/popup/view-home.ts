import { ICON_CHEVRON_DOWN, ICON_CHEVRON_RIGHT, ICON_CLOSE, ICON_GEAR, ICON_USER } from '../shared/icons.js'
import { BOOK, CC, SWAP, TRAY } from '../shared/reading-icons.js'
import { TARGET_LANGUAGES } from '../shared/languages.js'
import { isCloudEngine, usesProjectTranslationKey } from '../shared/providers.js'
import type { ComparisonEngine, SiteRuntimeState, TranslateSettings, VideoSubtitleProbe } from '../shared/types.js'
import { installCardKeys, retainCardFocus } from '../content/card-keyboard.js'
import { changePair } from '../content/language-menu.js'
import { EngineCatalog, renderEnginePicker } from '../content/engine-picker.js'
import { renderScreenshotEntry } from './screenshot-entry.js'
import { siteSwitch } from './view-onboarding.js'

export interface HomeViewProps {
  afterPress: (draw: () => void) => void
  state: SiteRuntimeState
  canUseSite: boolean
  videoProbe: VideoSubtitleProbe | null
  onToggleSite: (enabled: boolean) => Promise<void>
  onApply: (patch: Partial<TranslateSettings>) => Promise<void>
  onOpenSettings: () => void
  onOpenByok: () => void
  onOpenAccount: () => void
  onOpenVocab: (engine: ComparisonEngine) => void
  onOpenSubtitle: () => void
  onOpenCapture: () => void
  onLogin: () => Promise<void>
  onScreenshot: () => Promise<void>
  actionError: string
  onClose: () => void
}

function action(label: string, html: string, fn: () => void) {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.setAttribute('aria-label', label)
  btn.title = label
  btn.innerHTML = html
  btn.addEventListener('click', e => { if (e.isTrusted) fn() })
  return btn
}

/** 调整默认语种只影响下次翻译，自动检测时以英语和简中为常用交换对。 */
function languagePair({ state, onApply }: HomeViewProps) {
  const row = document.createElement('div')
  row.className = 'home-pair'
  // 连续改两端或交换时，以面板刚选中的完整语言对为准，不能沿用打开面板时的旧值。
  let { sourceLang, targetLang } = state
  const apply = (side: 'source' | 'target', value: string) => {
    const [from, to] = changePair(sourceLang, targetLang, side, value)
    source.select.value = sourceLang = from
    target.select.value = targetLang = to
    void onApply({ sourceLang, targetLang })
  }
  const lang = (source: boolean) => {
    const select = document.createElement('select')
    select.setAttribute('aria-label', source ? '原文语言' : '默认译成')
    if (source) select.add(new Option('自动检测', 'auto'))
    for (const { code, label } of TARGET_LANGUAGES) select.add(new Option(label, code))
    select.value = source ? state.sourceLang : state.targetLang
    select.addEventListener('change', () => apply(source ? 'source' : 'target', select.value))
    const wrap = document.createElement('div')
    wrap.innerHTML = ICON_CHEVRON_DOWN
    wrap.append(select)
    return { wrap, select }
  }
  const source = lang(true), target = lang(false)
  const swap = action('交换语言', SWAP, () => apply('source', targetLang))
  row.append(source.wrap, swap, target.wrap)
  return row
}

export function renderHomeView(root: HTMLElement, props: HomeViewProps): void {
  const restoreHome = retainCardFocus(root)
  const { state, videoProbe } = props
  const panel = document.createElement('main')
  panel.className = 'home'
  const head = document.createElement('header')
  head.innerHTML = '<img src="icon.png" alt=""><h1>平行线翻译</h1>'
  head.append(action('翻译设置', ICON_GEAR, props.onOpenSettings), action('关闭弹窗', ICON_CLOSE, props.onClose))

  const engines = document.createElement('section')
  engines.className = 'home-engines'
  const title = document.createElement('div')
  title.textContent = '默认引擎'
  engines.append(title)
  let open = false
  let choice = 0
  let selected = state.selectionEngine
  const catalog = new EngineCatalog(() => {
    if (panel.isConnected) props.afterPress(drawEngines)
  })
  async function choose(key: ComparisonEngine) {
    const turn = ++choice
    if ((key === 'platform' || usesProjectTranslationKey(key)) && !state.account) {
      open = false
      drawEngines()
      void props.onLogin()
      return
    }
    if (key === 'byok' && !state.byok.hasKey) return props.onOpenByok()
    if (key === selected) { open = false; drawEngines(); return }
    // 列表尚在返回时保留本次点击；离开主面板或改选后不得回写旧偏好。
    if (isCloudEngine(key) && !(await catalog.load())?.includes(key)) return
    if (!panel.isConnected || choice !== turn) return
    // 保存等待期间再点回原引擎也是有效选择；锁定项与尚未核实的服务不进入此状态。
    selected = key
    open = false
    drawEngines()
    void props.onApply(isCloudEngine(key) ? { provider: 'native', cloudEngine: key } : { provider: key })
  }
  function drawEngines() {
    const restore = retainCardFocus(engines)
    engines.querySelector('.px-engines')?.remove()
    engines.append(renderEnginePicker({
      state, selected, catalog, open, preferences: true,
      onSelect: choose, onToggle: () => { open = !open; drawEngines() },
    }))
    restore()
    // 鼠标打开也要让后续 Esc 能传到菜单；已用键盘聚焦的选项不移动。
    if (open && !engines.contains(document.activeElement)) engines.querySelector<HTMLElement>('.px-more')?.focus()
  }
  installCardKeys(engines)
  engines.addEventListener('keydown', event => {
    if (!open || event.isComposing || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    open = false
    drawEngines()
    engines.querySelector<HTMLElement>('.px-more')?.focus({ preventScroll: true })
  })
  panel.addEventListener('focusin', event => {
    if (open && event.target instanceof Node && !engines.contains(event.target)) {
      open = false
      drawEngines()
    }
  })
  drawEngines()
  void catalog.load()
  panel.addEventListener('click', e => {
    const hit = e.target instanceof Element && e.target.closest('.px-more,.px-engine-options')
    if (open && !hit) { open = false; drawEngines() }
  })

  const tools = document.createElement('nav')
  const subs = action(videoProbe?.activeSession ? '管理本次字幕' : '字幕翻译',
    `<span class="home-glyph">${CC}</span>${videoProbe?.activeSession ? '管理字幕' : '字幕翻译'}`,
    props.onOpenSubtitle)
  const vocab = action('生词本', `<span class="home-glyph">${BOOK}</span>生词本`, () => props.onOpenVocab(selected))
  tools.append(renderScreenshotEntry(props.onScreenshot), subs, vocab)
  const foot = document.createElement('footer')
  const account = action(state.account ? '平行线账号' : '登录平行线',
    `<span class="home-avatar">${ICON_USER}</span><span></span>${ICON_CHEVRON_RIGHT}`, state.account ? props.onOpenAccount : props.onLogin)
  const display = state.account?.displayName
  if (display) account.firstElementChild!.textContent = Array.from(display)[0]
  account.children[1].textContent = display || '登录平行线'
  foot.append(account, action('网页采集', TRAY + '网页采集', props.onOpenCapture))
  panel.append(head, siteSwitch(state, props.canUseSite, props.onToggleSite), languagePair(props), engines, tools)
  if (props.actionError) {
    const error = document.createElement('p')
    error.className = 'px-err-inline'
    error.setAttribute('role', 'status')
    error.textContent = props.actionError
    panel.append(error)
  }
  panel.append(foot)
  root.replaceChildren(panel)
  restoreHome()
}
