import { ICON_CHECK, ICON_CHEVRON_DOWN, ICON_LOCK } from '../shared/icons.js'
import { MORE, SHINE } from '../shared/reading-icons.js'
import { isCloudEngine, PROVIDER_LABELS, usesProjectTranslationKey } from '../shared/providers.js'
import type { CloudEngine, ComparisonEngine, SiteRuntimeState } from '../shared/types.js'

const quick: ComparisonEngine[] = ['native', 'indextranslate', 'baidu', 'youdao', 'aliyun', 'platform']
const short: Partial<Record<ComparisonEngine, string>> = {
  native: '本机', baidu: '百度', youdao: '有道', aliyun: '阿里', platform: 'AI', byok: 'API',
  rapidapi: 'RapidAPI', indextranslate: 'B 站', libretranslate: 'Libre', google: '谷歌', microsoft: '微软',
}

/** 当前面板或选区内只复用列表请求。刷新不调用翻译、不改变默认引擎。 */
export class EngineCatalog {
  private lookup?: Promise<CloudEngine[] | null>
  enabled: CloudEngine[] | null = null
  failed = false

  constructor(private readonly redraw: () => void) {}

  /** 切换选区或账号后作废旧回包。 */
  reset(): void {
    this.enabled = null
    this.failed = false
    this.lookup = undefined
  }

  /** 失败后仅在用户请求刷新或主动重试云翻译时再查。并发点击共用一次在途请求。 */
  load(ocrId?: string, requested?: CloudEngine | 'refresh'): Promise<CloudEngine[] | null> {
    if (this.lookup) return this.lookup
    if (this.enabled && (!requested || (requested !== 'refresh' && this.enabled.includes(requested)))) {
      return Promise.resolve(this.failed ? null : this.enabled)
    }
    const request = chrome.runtime.sendMessage({ type: 'px:cloud-engines', ocrId })
      .then(reply => reply?.ok && Array.isArray(reply.engines) ? reply.engines.filter(isCloudEngine) : null)
      .catch(() => null)
    this.lookup = request
    void request.then(rows => {
      if (this.lookup !== request) return
      this.failed = rows === null
      this.enabled = rows ?? []
      this.lookup = undefined
      this.redraw()
    })
    return request
  }
}

interface EnginePickerOptions {
  state: SiteRuntimeState
  selected: ComparisonEngine
  catalog: EngineCatalog
  ocrId?: string
  open: boolean
  compact?: boolean
  preferences?: boolean
  onToggle: () => void
  onSelect: (engine: ComparisonEngine, locked: boolean) => void
}

/** 同一组快捷项用于主面板设默认值和浮窗单次翻译。切换菜单本身不发送文字。 */
export function renderEnginePicker(o: EnginePickerOptions): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'px-engines' + (o.compact ? ' compact' : '')
  const { account, byok } = o.state
  const { enabled, failed } = o.catalog
  const extras: ComparisonEngine[] = [...(enabled ?? []).filter(k => !quick.includes(k))]
  if (o.preferences || byok.hasKey || o.selected === 'byok') extras.push('byok')
  // 本机旁只显示主站确认启用的免登录引擎。已选项在刷新期间保留位置，不改变用户偏好。
  const choices = quick.filter(k => !isCloudEngine(k) || o.selected === k ||
    (enabled ? enabled.includes(k) : k !== 'indextranslate'))
  if (!o.compact && choices.includes('indextranslate')) wrap.classList.add('with-index')
  const make = (key: ComparisonEngine, menu: boolean) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    const active = key === o.selected
    const locked = !account && (usesProjectTranslationKey(key) || key === 'platform')
    btn.className = menu ? 'px-engine-option' : 'px-engine'
    btn.dataset.engine = key
    if (locked) btn.classList.add('locked')
    btn.setAttribute('aria-pressed', String(active))
    const label = PROVIDER_LABELS[key]
    const action = o.preferences ? '设为默认引擎' : '翻译选区'
    const detail = key === 'platform' ? ' · 本人额度' : key === 'byok' ? ' · ' + byok.host : ''
    btn.title = locked ? '登录平行线 · ' + label : label + ' · ' + action + detail
    btn.setAttribute('aria-label', label + (locked ? ' · 登录平行线' : detail))
    btn.disabled = !locked && isCloudEngine(key) && enabled !== null && !enabled.includes(key)
    if (key === 'platform') btn.innerHTML = SHINE
    btn.append(document.createTextNode(menu ? label : short[key] ?? label))
    if (locked) btn.insertAdjacentHTML('beforeend', ICON_LOCK)
    else if (active && menu) btn.insertAdjacentHTML('beforeend', ICON_CHECK)
    btn.addEventListener('click', e => { if (e.isTrusted && btn.isConnected && !btn.disabled) o.onSelect(key, locked) })
    return btn
  }
  if (!o.compact) for (const key of choices) wrap.append(make(key, false))
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'px-engine px-more'
  more.setAttribute('aria-label', '更多引擎 · ' + PROVIDER_LABELS[o.selected])
  more.setAttribute('aria-expanded', String(o.open))
  if (o.compact || !quick.includes(o.selected)) {
    more.innerHTML = (short[o.selected] ?? PROVIDER_LABELS[o.selected]) + ICON_CHEVRON_DOWN
    more.setAttribute('aria-pressed', 'true')
  } else more.innerHTML = MORE
  more.title = PROVIDER_LABELS[o.selected] + ' · 切换引擎'
  more.addEventListener('click', e => { if (e.isTrusted) o.onToggle() })
  const hasMenu = o.compact || extras.length > 0 || failed
  if (hasMenu || !quick.includes(o.selected)) {
    more.disabled = !hasMenu
    if (!hasMenu) more.textContent = short[o.selected] ?? PROVIDER_LABELS[o.selected]
    // 列表暂不可用时快捷项较少，保持更多按钮与右对齐的弹出菜单相邻。
    if (failed && !o.compact) more.style.marginLeft = 'auto'
    wrap.append(more)
  }
  if (o.open && hasMenu) {
    const menu = document.createElement('div')
    menu.className = 'px-engine-options'
    for (const key of o.compact ? [...choices, ...extras] : extras) menu.append(make(key, true))
    if (failed) {
      const refresh = document.createElement('button')
      refresh.type = 'button'
      refresh.className = 'px-engine-option px-refresh-engines'
      refresh.textContent = '刷新引擎'
      refresh.addEventListener('click', e => {
        if (!e.isTrusted || !refresh.isConnected || refresh.disabled) return
        refresh.disabled = true
        refresh.setAttribute('aria-busy', 'true')
        void o.catalog.load(o.ocrId, 'refresh')
      })
      menu.append(refresh)
    }
    wrap.append(menu)
  }
  return wrap
}
