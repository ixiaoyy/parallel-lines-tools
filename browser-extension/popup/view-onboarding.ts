import { POINTER } from '../shared/reading-icons.js'
import type { SiteRuntimeState } from '../shared/types.js'

/** 首次授权和日常开关共用一行；只在点击时请求当前站点权限。 */
export function siteSwitch(state: SiteRuntimeState, canUse: boolean, toggle: (enabled: boolean) => Promise<void>) {
  const row = document.createElement('div')
  row.className = 'home-site'
  row.innerHTML = `<span class="home-glyph">${POINTER}</span><div><strong>划词翻译</strong><small></small></div>`
  const host = row.querySelector('small')!
  host.title = host.textContent = canUse ? state.host : '当前页面不支持划词'
  const button = document.createElement('button')
  button.className = 'px-switch'
  button.type = 'button'
  button.setAttribute('role', 'switch')
  button.setAttribute('aria-checked', String(state.siteEnabled))
  button.setAttribute('aria-label', '在此网站启用划词翻译')
  button.disabled = !canUse
  button.addEventListener('click', async e => {
    if (!e.isTrusted) return
    button.disabled = true
    try { await toggle(!state.siteEnabled) } finally { button.disabled = false }
  })
  row.append(button)
  return row
}
