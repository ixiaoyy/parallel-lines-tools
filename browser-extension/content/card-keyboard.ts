/** 只接管浮窗或主面板引擎栏中明确获得焦点的操作。方向键只导航，交给原生按钮处理 Enter / 空格。 */
export function installCardKeys(layer: HTMLElement): void {
  const handle = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const from = event.target
    if (!(from instanceof HTMLElement) || from.matches('textarea,input,select')) return
    if (event.key === 'Enter' || event.key === ' ') {
      // 长按不能连续触发切换、收藏或计费。
      if (event.type === 'keydown' && event.repeat) event.preventDefault()
      event.stopPropagation()
      return
    }
    const group = from.closest('.px-context,.px-engine-options,.px-engines,.px-lang-menu')
    if (!group) return
    const context = group.matches('.px-context')
    const vertical = group.matches('.px-engine-options,.px-lang-menu')
    const keys = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
    const crossRow = group.matches('.px-engines') && (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    if (!crossRow && !keys.includes(event.key)) return
    const selector = context ? '[data-offset]' : ':scope > button:enabled'
    const controls = Array.from(group.querySelectorAll<HTMLElement>(selector))
    const i = controls.indexOf(from)
    if (i < 0) return
    // 只在实际换行时接管纵向键；上下行按钮数可能不同，按中心距离选最近的入口。
    if (crossRow) {
      const adjacent = controls.filter(button => Math.abs(button.offsetTop - from.offsetTop) >= from.offsetHeight / 2)
      if (!adjacent.length) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type !== 'keydown') return
      const down = event.key === 'ArrowDown'
      const center = from.offsetLeft + from.offsetWidth / 2
      const distance = (button: HTMLElement) => Math.abs(button.offsetLeft + button.offsetWidth / 2 - center)
      const target = adjacent.filter(button => (button.offsetTop > from.offsetTop) === down)
        .sort((a, b) => distance(a) - distance(b))[0]
      target?.focus({ preventScroll: true })
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.type !== 'keydown') return
    const next = controls[(i + (event.key === keys[0] ? -1 : 1) + controls.length) % controls.length]
    if (context) {
      from.tabIndex = -1
      next.tabIndex = 0
    }
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  // 方向键与按钮激活在按下时处理，松开时只阻止网页再响应一次，不重复移动或提交。
  layer.addEventListener('keydown', handle)
  layer.addEventListener('keyup', handle)
}

/** 只收起失去焦点的菜单，保留接下来将要操作的按钮和当前译文。 */
export function installMenuDismissal(host: HTMLElement, layer: HTMLElement, close: () => void): void {
  const outside = (event: Event) => {
    if (!(event.target instanceof Element)) return
    const menu = layer.querySelector('.px-engine-options,.px-lang-menu')
    if (!menu || menu.contains(event.target)) return
    if (!event.target.closest('[aria-expanded="true"]')) close()
  }
  layer.addEventListener('pointerdown', outside, true)
  layer.addEventListener('focusin', outside)
  document.addEventListener('focusin', event => {
    if (event.target !== host && layer.childElementCount) close()
  }, true)

  // 点开菜单重绘后焦点可能短暂落在 body。阻止页面同时触发退出快捷键，由既有 keyup 逐层收起。
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || !layer.childElementCount) return
    if (event.target !== host && event.target !== document.body && event.target !== document.documentElement) return
    event.preventDefault()
    event.stopPropagation()
  }, true)
}

/** 重绘后把键盘焦点还给对应的操作，不从网页或编辑框抢焦点。 */
export function retainCardFocus(root: ShadowRoot | HTMLElement): () => void {
  // 主面板只恢复语种和引擎操作，不把设置页或生词本的焦点带入新界面。
  const el = root instanceof ShadowRoot ? root.activeElement
    : root.querySelector<HTMLElement>('.home-pair :focus-visible,.px-engines :focus-visible')
  if (!(el instanceof HTMLElement) || !el.matches(':focus-visible') || el.matches('input,textarea')) return () => {}
  const opened = el.getAttribute('aria-expanded') === 'true'
  const offset = el.dataset.offset
  const label = el.getAttribute('aria-label')
  const engine = el.dataset.engine
  const oldMenu = el.closest('.px-engine-options,.px-lang-menu')
  const sameMenu = oldMenu?.matches('.px-engine-options') ? '.px-engine-options' : '.px-lang-menu'
  const group = el.closest('.px-engines,.px-card-head,.px-word-head,.px-card-foot')
  const oldHead = group?.matches('.px-word-head') ? '.px-word-head' : '.px-card-head'
  return () => {
    const find = (selector: string) => root.querySelector<HTMLElement>(selector)
    const menu = find('.px-engine-options,.px-lang-menu')
    let target: HTMLElement | null = null
    if (menu && !opened && el.matches('.px-more,.px-lang-btn')) {
      target = menu.querySelector('button[aria-pressed=true],button.active') ?? menu.querySelector('button:enabled')
    } else if (offset !== undefined) {
      target = find('[data-offset="' + offset + '"]')
      if (target) {
        for (const word of root.querySelectorAll<HTMLElement>('[data-offset]')) word.tabIndex = word === target ? 0 : -1
      }
    } else if (engine) {
      target = find((menu && oldMenu ? sameMenu : '.px-engines') + ' > button[data-engine="' + engine + '"]:enabled')
    } else if (el.matches('.px-more,.px-lang-btn,.px-star,.px-compare,.px-view-original')) {
      target = find('.' + el.classList[el.classList.length - 1] + ':enabled')
    } else if (el.matches('[aria-pressed]') && group) {
      target = find(oldHead + ' .px-icon-btn[aria-pressed]')
    } else if (label) {
      target = Array.from(root.querySelectorAll<HTMLElement>('button:enabled,select:enabled')).find(b => b.getAttribute('aria-label') === label) ?? null
    }
    if (!target && oldMenu && !menu) target = find(oldMenu.matches('.px-lang-menu') ? '.px-lang-btn' : '.px-more')
    target ??= find('.px-context [aria-current],.px-engines > button[aria-pressed=true]:enabled,.px-trigger-btn')
    target ??= find('.px-more,.px-card button:enabled')
    target?.focus({ preventScroll: true })
    if (target && menu?.contains(target)) target.scrollIntoView({ block: 'nearest' })
  }
}
