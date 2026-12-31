import { ICON_CLOSE, ICON_LOCK } from '../shared/icons.js'
import { languageLabel } from '../shared/languages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type { SiteRuntimeState } from '../shared/types.js'
import { renderScreenshotEntry } from './screenshot-entry.js'

export interface OnboardingViewProps {
  state: SiteRuntimeState
  onApprovePlatform: () => Promise<void>
  onOpenSettings: () => void
  onCancel: () => void
  onScreenshot?: () => Promise<void>
  screenshotError: string
}

/** 04A 首次启用 · 说明处理范围 */
export function renderOnboardingView(root: HTMLElement, props: OnboardingViewProps): void {
  root.replaceChildren()
  const native = props.state.provider === 'native'

  const head = document.createElement('header')
  head.className = 'px-head'
  head.innerHTML = `<img class="px-head-logo" src="icon.png" alt=""><h1 class="px-head-title">启用划词翻译</h1>`
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'px-head-close'
  closeBtn.setAttribute('aria-label', '关闭弹窗')
  closeBtn.innerHTML = ICON_CLOSE
  closeBtn.addEventListener('click', props.onCancel)
  head.append(closeBtn)

  const body = document.createElement('main')
  body.className = 'px-body'

  const title = document.createElement('h2')
  title.className = 'px-onboard-title'
  title.textContent = '在当前网站划词翻译'

  const desc = document.createElement('p')
  desc.className = 'px-helper-copy'
  desc.textContent = '允许扩展在此网站显示翻译按钮。选中文字后，点击才开始翻译。'

  const kv = document.createElement('div')
  kv.className = 'px-kv-box'
  kv.innerHTML = `
    <div class="px-kv-row"><span class="px-kv-label">当前网站</span><span class="px-kv-val"></span></div>
    <div class="px-kv-row"><span class="px-kv-label">翻译服务</span><span class="px-kv-val accent">${PROVIDER_LABELS[props.state.provider]}</span></div>
    <div class="px-kv-row"><span class="px-kv-label">默认译成</span><span class="px-kv-val">${languageLabel(props.state.targetLang)}</span></div>
  `
  kv.querySelector('.px-kv-val')!.textContent = props.state.host || '当前网页'

  const notice = document.createElement('div')
  notice.className = 'px-notice-box'
  notice.innerHTML = `${ICON_LOCK}<span>${native
    ? '无需登录，原文不离开浏览器。首次翻译可能需要下载语言包。'
    : '发送选中文字，按实际用量扣除本人额度。授权不扣费。'}</span>`

  const btnRow = document.createElement('div')
  btnRow.className = 'px-btn-row'

  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className = 'px-btn-secondary'
  cancelBtn.textContent = '取消'
  cancelBtn.addEventListener('click', props.onCancel)

  const approveBtn = document.createElement('button')
  approveBtn.type = 'button'
  approveBtn.className = 'px-btn-primary'
  approveBtn.textContent = native ? '在此网站启用' : '登录平行线并授权'
  approveBtn.addEventListener('click', () => void props.onApprovePlatform())

  btnRow.append(cancelBtn, approveBtn)

  const byokWrap = document.createElement('div')
  byokWrap.className = 'px-center-link'
  const byokBtn = document.createElement('button')
  byokBtn.type = 'button'
  byokBtn.className = 'px-text-link'
  byokBtn.textContent = '选择翻译服务'
  byokBtn.addEventListener('click', props.onOpenSettings)
  byokWrap.append(byokBtn)

  body.append(title, desc, kv, notice, btnRow, byokWrap)
  if (props.onScreenshot) body.append(renderScreenshotEntry(props.onScreenshot, props.screenshotError))
  root.append(head, body)
}
