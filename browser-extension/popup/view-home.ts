import {
  ICON_BOOKMARK_OUTLINE,
  ICON_CHEVRON_RIGHT,
  ICON_CLOSE,
  ICON_GEAR,
  ICON_GLOBE,
  ICON_SPARKLE,
  ICON_SUBTITLE,
  ICON_USER,
} from '../shared/icons.js'
import { languageLabel } from '../shared/languages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type { SiteRuntimeState, VideoSubtitleProbe } from '../shared/types.js'
import { renderScreenshotEntry } from './screenshot-entry.js'

export interface HomeViewProps {
  state: SiteRuntimeState
  canUseSite: boolean
  vocabCount: number
  videoProbe: VideoSubtitleProbe | null
  onToggleSite: (enabled: boolean) => Promise<void>
  onOpenSettings: () => void
  onOpenAccount: () => void
  onOpenVocab: () => void
  onOpenSubtitle: () => void
  onOpenCapture: () => void
  onScreenshot?: () => Promise<void>
  screenshotError: string
  onClose: () => void
}

export function renderHomeView(root: HTMLElement, props: HomeViewProps): void {
  root.replaceChildren()

  const head = document.createElement('header')
  head.className = 'px-head'
  head.innerHTML = `<img class="px-head-logo" src="icon.png" alt=""><h1 class="px-head-title">平行线翻译</h1>`
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'px-head-close'
  closeBtn.setAttribute('aria-label', '关闭弹窗')
  closeBtn.innerHTML = ICON_CLOSE
  closeBtn.addEventListener('click', props.onClose)
  head.append(closeBtn)

  const body = document.createElement('main')
  body.className = 'px-body'

  // 当前网站开关行（06A / 06B）
  const siteRow = document.createElement('div')
  siteRow.className = 'px-site-row'

  const hostWrap = document.createElement('div')
  hostWrap.className = 'px-site-host'
  hostWrap.innerHTML = ICON_GLOBE
  const hostSpan = document.createElement('span')
  hostSpan.textContent = props.canUseSite ? props.state.host : '当前页面不支持划词'
  hostWrap.append(hostSpan)

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'px-switch'
  toggle.setAttribute('role', 'switch')
  toggle.setAttribute('aria-checked', String(props.state.siteEnabled))
  toggle.setAttribute('aria-label', '在此网站启用划词翻译')
  toggle.disabled = !props.canUseSite
  toggle.addEventListener('click', () => void props.onToggleSite(!props.state.siteEnabled))

  siteRow.append(hostWrap, toggle)

  const siteSub = document.createElement('p')
  siteSub.className = 'px-site-sub'
  if (!props.canUseSite) {
    siteSub.textContent = '仅支持普通 HTTP/HTTPS 网页，浏览器内置页不注入脚本'
  } else if (props.state.siteEnabled) {
    siteSub.textContent = '已允许在此网站显示划词按钮'
  } else {
    siteSub.textContent = '开启后将申请当前网站权限，选中文字时显示翻译按钮'
  }

  // 当前翻译服务与费用来源
  const sourceCard = document.createElement('div')
  sourceCard.className = 'px-source-card'
  const sourceLeft = document.createElement('div')
  const sourceTitle = document.createElement('div')
  sourceTitle.className = 'px-source-title'
  const sourceName = PROVIDER_LABELS[props.state.provider]
  sourceTitle.innerHTML = `${ICON_SPARKLE}<span>${sourceName}</span>`
  const sourceMeta = document.createElement('div')
  sourceMeta.className = 'px-source-meta'
  sourceMeta.textContent = `译成${languageLabel(props.state.targetLang)}`
  sourceLeft.append(sourceTitle, sourceMeta)

  const gearBtn = document.createElement('button')
  gearBtn.type = 'button'
  gearBtn.className = 'px-source-gear'
  gearBtn.setAttribute('aria-label', '打开翻译设置')
  gearBtn.innerHTML = ICON_GEAR
  gearBtn.addEventListener('click', props.onOpenSettings)
  sourceCard.append(sourceLeft, gearBtn)

  body.append(siteRow, siteSub, sourceCard)

  // 06B：仅当检测到可读取字幕轨的视频时才显示「设置 AI 字幕」
  const hasReadableSubtitles = Boolean(
    props.canUseSite && props.videoProbe?.hasVideo && props.videoProbe.tracks.length > 0,
  )
  if (hasReadableSubtitles) {
    const subBtn = document.createElement('button')
    subBtn.type = 'button'
    subBtn.className = 'px-btn-primary'
    const label = props.videoProbe?.activeSession ? '管理本次字幕' : '设置字幕翻译'
    subBtn.innerHTML = `${ICON_SUBTITLE}<span>${label}</span>`
    subBtn.addEventListener('click', props.onOpenSubtitle)
    body.append(subBtn)
  } else {
    const guide = document.createElement('p')
    guide.className = 'px-helper-copy'
    guide.textContent = '在文章里选中单词或句子，点击旁边的蓝色按钮，直接查看释义或译文。'
    body.append(guide)
  }

  // 生词本 & 翻译设置入口
  const menu = document.createElement('div')
  menu.className = 'px-menu-list'

  const vocabRow = document.createElement('button')
  vocabRow.type = 'button'
  vocabRow.className = 'px-menu-row'
  vocabRow.innerHTML = `${ICON_BOOKMARK_OUTLINE}<span>生词本</span><span class="px-menu-row-right"><span>${props.vocabCount} 个词</span>${ICON_CHEVRON_RIGHT}</span>`
  vocabRow.addEventListener('click', props.onOpenVocab)

  const settingsRow = document.createElement('button')
  settingsRow.type = 'button'
  settingsRow.className = 'px-menu-row'
  settingsRow.innerHTML = `${ICON_GEAR}<span>翻译设置</span><span class="px-menu-row-right">${ICON_CHEVRON_RIGHT}</span>`
  settingsRow.addEventListener('click', props.onOpenSettings)

  const accountRow = document.createElement('button')
  accountRow.type = 'button'
  accountRow.className = 'px-menu-row'
  const accountLabel = props.state.account ? '平行线账号' : '登录平行线'
  accountRow.innerHTML = `${ICON_USER}<span>${accountLabel}</span><span class="px-menu-row-right"><span></span>${ICON_CHEVRON_RIGHT}</span>`
  accountRow.querySelector('.px-menu-row-right span')!.textContent = props.state.account?.displayName || ''
  accountRow.addEventListener('click', props.onOpenAccount)

  if (props.onScreenshot) menu.append(renderScreenshotEntry(props.onScreenshot, props.screenshotError))
  menu.append(vocabRow, settingsRow, accountRow)
  body.append(menu)

  // 底部说明 + 保留的旧网页采集入口（绝不阻塞翻译流程）
  const foot = document.createElement('div')
  foot.className = 'px-foot-bar'
  const note = document.createElement('span')
  note.textContent = props.state.provider === 'native' ? '选中不发送，点击才翻译' : '选中不扣费，点击才翻译'
  const captureLink = document.createElement('button')
  captureLink.type = 'button'
  captureLink.className = 'px-text-link'
  captureLink.textContent = '网页采集'
  captureLink.addEventListener('click', props.onOpenCapture)
  foot.append(note, captureLink)
  body.append(foot)

  root.append(head, body)
}
