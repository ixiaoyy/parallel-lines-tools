import { ICON_BACK, ICON_CHECK, ICON_CLOSE, ICON_SPARKLE } from '../shared/icons.js'
import { TARGET_LANGUAGES, formatTimecode, languageLabel } from '../shared/languages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type {
  SiteRuntimeState,
  SubtitleDisplayMode,
  SubtitleSessionConfig,
  VideoSubtitleProbe,
} from '../shared/types.js'

export interface SubtitleViewProps {
  state: SiteRuntimeState
  probe: VideoSubtitleProbe
  onBack: () => void
  onClose: () => void
  onStart: (config: SubtitleSessionConfig) => Promise<string | null>
  onSetDisplayMode: (mode: SubtitleDisplayMode) => Promise<void>
  onStop: () => Promise<void>
}

/** 03B 开启前确认范围 & 06C 播放中调整显示和停止 */
export function renderSubtitleView(root: HTMLElement, props: SubtitleViewProps): void {
  if (props.probe.activeSession) {
    renderActiveSubtitleView(root, props)
  } else {
    renderSubtitleSetupView(root, props)
  }
}

function renderSubtitleSetupView(root: HTMLElement, props: SubtitleViewProps): void {
  let selectedTrackId = props.probe.tracks[0]?.trackId ?? ''
  let sourceOverride = ''
  const native = props.state.provider === 'native'
  let targetLang = props.state.targetLang
  let displayMode: SubtitleDisplayMode = 'bilingual'
  let durationMinutes = 5
  let errorText = ''

  function computeWindow(): { start: number; end: number } {
    const start = Math.max(0, props.probe.currentTime)
    const rawEnd = start + durationMinutes * 60
    const end =
      props.probe.duration > 0 ? Math.min(props.probe.duration, rawEnd) : rawEnd
    return { start, end }
  }

  function draw(): void {
    root.replaceChildren()

    const head = document.createElement('header')
    head.className = 'px-head'
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'px-head-back'
    backBtn.setAttribute('aria-label', '返回')
    backBtn.innerHTML = ICON_BACK
    backBtn.addEventListener('click', props.onBack)

    const title = document.createElement('h1')
    title.className = 'px-head-title'
    title.textContent = '字幕翻译'

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'px-head-close'
    closeBtn.setAttribute('aria-label', '关闭弹窗')
    closeBtn.innerHTML = ICON_CLOSE
    closeBtn.addEventListener('click', props.onClose)
    head.append(backBtn, title, closeBtn)

    const body = document.createElement('main')
    body.className = 'px-body'

    const sourceBadge = document.createElement('div')
    sourceBadge.className = 'px-source-title'
    sourceBadge.innerHTML = `${ICON_SPARKLE}<span>${PROVIDER_LABELS[props.state.provider]}</span>`
    body.append(sourceBadge)

    // 字幕来源
    const trackRow = document.createElement('div')
    trackRow.className = 'px-setting-row'
    trackRow.innerHTML = `<span class="px-setting-label">字幕来源</span>`
    const trackSelect = document.createElement('select')
    trackSelect.className = 'px-select'
    for (const track of props.probe.tracks) {
      trackSelect.add(new Option(track.label, track.trackId))
    }
    trackSelect.value = selectedTrackId
    trackSelect.addEventListener('change', () => {
      selectedTrackId = trackSelect.value
      sourceOverride = ''
      if (native) draw()
    })
    trackRow.append(trackSelect)

    // 译成
    const langRow = document.createElement('div')
    langRow.className = 'px-setting-row'
    langRow.innerHTML = `<span class="px-setting-label">译成</span>`
    const langSelect = document.createElement('select')
    langSelect.className = 'px-select'
    for (const lang of TARGET_LANGUAGES) {
      langSelect.add(new Option(lang.label, lang.code))
    }
    langSelect.value = targetLang
    langSelect.addEventListener('change', () => {
      targetLang = langSelect.value
    })
    langRow.append(langSelect)

    // 显示方式
    const modeRow = document.createElement('div')
    modeRow.className = 'px-setting-row'
    modeRow.innerHTML = `<span class="px-setting-label">显示方式</span>`
    const modeSelect = document.createElement('select')
    modeSelect.className = 'px-select'
    modeSelect.add(new Option('双语字幕', 'bilingual'))
    modeSelect.add(new Option('仅译文', 'translated'))
    modeSelect.add(new Option('仅原字幕', 'original'))
    modeSelect.value = displayMode
    modeSelect.addEventListener('change', () => {
      displayMode = modeSelect.value as SubtitleDisplayMode
    })
    modeRow.append(modeSelect)

    // 本次翻译范围卡片（固定授权窗口，不随播放滚动延长）
    const win = computeWindow()
    const winCard = document.createElement('div')
    winCard.className = 'px-window-card'

    const winHead = document.createElement('div')
    winHead.className = 'px-window-head'
    const winTitle = document.createElement('span')
    winTitle.textContent = '本次翻译范围'
    const durSelect = document.createElement('select')
    durSelect.className = 'px-select'
    durSelect.style.color = '#245FD2'
    durSelect.add(new Option('接下来 3 分钟', '3'))
    durSelect.add(new Option('接下来 5 分钟', '5'))
    durSelect.add(new Option('接下来 10 分钟', '10'))
    durSelect.value = String(durationMinutes)
    durSelect.addEventListener('change', () => {
      durationMinutes = Number(durSelect.value)
      draw()
    })
    winHead.append(winTitle, durSelect)

    const winRange = document.createElement('div')
    winRange.className = 'px-window-range'
    winRange.textContent = `${formatTimecode(win.start)} – ${formatTimecode(win.end)} · 仅此视频`

    const winNote = document.createElement('div')
    winNote.className = 'px-window-note'
    const billingText =
      props.state.provider === 'byok'
        ? `由 ${props.state.byok.host || '自有 API'} 服务商计费`
        : props.state.account?.displayName
          ? `扣除 ${props.state.account.displayName} 的本人额度`
          : '使用本人额度'
    winNote.textContent = native
      ? '只在本机翻译这段字幕。如需下载语言包，在视频中点「准备语言包」。'
      : `随播放进度发送这段字幕文字，${billingText}。不发送音频或画面。`
    winCard.append(winHead, winRange, winNote)

    body.append(trackRow)
    if (native) {
      const sourceRow = document.createElement('div')
      sourceRow.className = 'px-setting-row'
      sourceRow.innerHTML = '<span class="px-setting-label">原文语言</span>'
      const source = document.createElement('select')
      source.className = 'px-select'
      source.setAttribute('aria-label', '原文语言')
      const trackLang = props.probe.tracks.find((track) => track.trackId === selectedTrackId)?.language || 'auto'
      source.add(new Option(trackLang === 'auto' ? '自动检测' : '随轨道 · ' + languageLabel(trackLang), ''))
      for (const { label, code } of TARGET_LANGUAGES) source.add(new Option(label, code))
      source.value = sourceOverride
      source.addEventListener('change', () => { sourceOverride = source.value })
      sourceRow.append(source)
      body.append(sourceRow)
    }
    body.append(langRow, modeRow, winCard)

    if (errorText) {
      const err = document.createElement('div')
      err.className = 'px-err-inline'
      err.textContent = errorText
      body.append(err)
    }

    const startBtn = document.createElement('button')
    startBtn.type = 'button'
    startBtn.className = 'px-btn-primary'
    startBtn.innerHTML = `${ICON_SPARKLE}<span>开启字幕翻译</span>`
    startBtn.disabled = win.end <= win.start
    startBtn.addEventListener('click', async () => {
      startBtn.disabled = true
      const track = props.probe.tracks.find((t) => t.trackId === selectedTrackId)
      if (!track) {
        errorText = '未找到可读取的字幕轨。'
        draw()
        return
      }
      const range = computeWindow()
      const err = await props.onStart({
        videoId: props.probe.videoId,
        trackId: track.trackId,
        trackLabel: track.label,
        sourceLang: track.language || 'auto',
        ...(native && sourceOverride ? { sourceOverride } : {}),
        targetLang,
        displayMode,
        windowStart: range.start,
        windowEnd: range.end,
        provider: props.state.provider,
        billingLabel: props.state.billingLabel,
        billingContext: props.state.billingContext,
      })
      if (err) {
        errorText = err
        draw()
      }
    })

    body.append(startBtn)
    root.append(head, body)
  }

  draw()
}

function renderActiveSubtitleView(root: HTMLElement, props: SubtitleViewProps): void {
  const session = props.probe.activeSession!
  let currentMode: SubtitleDisplayMode = session.displayMode

  function draw(): void {
    root.replaceChildren()

    const head = document.createElement('header')
    head.className = 'px-head'
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'px-head-back'
    backBtn.setAttribute('aria-label', '返回')
    backBtn.innerHTML = ICON_BACK
    backBtn.addEventListener('click', props.onBack)

    const title = document.createElement('h1')
    title.className = 'px-head-title'
    title.textContent = '本次字幕翻译'

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'px-head-close'
    closeBtn.setAttribute('aria-label', '关闭弹窗')
    closeBtn.innerHTML = ICON_CLOSE
    closeBtn.addEventListener('click', props.onClose)
    head.append(backBtn, title, closeBtn)

    const body = document.createElement('main')
    body.className = 'px-body'

    const topRow = document.createElement('div')
    topRow.className = 'px-site-row'
    topRow.innerHTML = `<span class="px-source-title">${ICON_SPARKLE}<span>${PROVIDER_LABELS[session.provider]}</span></span>`
    const languages = document.createElement('span')
    languages.className = 'px-setting-val'
    languages.textContent = languageLabel(session.sourceOverride || session.sourceLang) + ' → ' + languageLabel(session.targetLang)
    topRow.append(languages)

    const rangeRow = document.createElement('div')
    rangeRow.className = 'px-big-range'
    rangeRow.innerHTML = `<strong>${formatTimecode(session.windowStart)} – ${formatTimecode(session.windowEnd)}</strong><span class="px-setting-val">本次授权范围</span>`

    const modeTitle = document.createElement('div')
    modeTitle.className = 'px-setting-label'
    modeTitle.textContent = '显示方式'

    const list = document.createElement('div')
    list.className = 'px-radio-list'
    const options: Array<{ mode: SubtitleDisplayMode; label: string }> = [
      { mode: 'bilingual', label: '双语字幕' },
      { mode: 'translated', label: '仅译文' },
      { mode: 'original', label: '仅原字幕' },
    ]
    for (const opt of options) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `px-radio-item${opt.mode === currentMode ? ' active' : ''}`
      btn.innerHTML = `<span>${opt.label}</span>${opt.mode === currentMode ? ICON_CHECK : ''}`
      btn.addEventListener('click', async () => {
        currentMode = opt.mode
        await props.onSetDisplayMode(opt.mode)
        draw()
      })
      list.append(btn)
    }

    const note = document.createElement('p')
    note.className = 'px-helper-copy'
    note.textContent = session.billingLabel + '。切回原字幕即停止新请求。'

    const stopBtn = document.createElement('button')
    stopBtn.type = 'button'
    stopBtn.className = 'px-btn-outline-blue'
    stopBtn.textContent = '停止字幕翻译'
    stopBtn.addEventListener('click', () => void props.onStop())

    body.append(topRow, rangeRow, modeTitle, list, note, stopBtn)
    root.append(head, body)
  }

  draw()
}
