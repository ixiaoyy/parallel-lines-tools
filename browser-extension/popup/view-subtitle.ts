import { ICON_BACK, ICON_CHECK, ICON_CLOSE, ICON_SPARKLE } from '../shared/icons.js'
import { notices } from '../material.js'
import { TARGET_LANGUAGES, formatTimecode, languageLabel } from '../shared/languages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type {
  SiteRuntimeState,
  SubtitleDisplayMode,
  SubtitleSessionConfig,
  SubtitleTrackInfo,
  VideoSubtitleProbe,
} from '../shared/types.js'

/** 仅保留本次设置页的选择；时段起点一律从新探测结果读取。 */
export interface SubtitleDraft {
  videoId?: string
  track?: SubtitleTrackInfo
  sourceOverride: string
  targetLang: string
  displayMode: SubtitleDisplayMode
  durationMinutes: number
}

export interface SubtitleViewProps {
  state: SiteRuntimeState
  probe: VideoSubtitleProbe | null
  canUseSite: boolean
  draft?: SubtitleDraft
  onRefresh: (draft: SubtitleDraft) => Promise<void>
  onBack: () => void
  onClose: () => void
  onStart: (config: SubtitleSessionConfig) => Promise<string | null>
  onSetDisplayMode: (mode: SubtitleDisplayMode) => Promise<void>
  onStop: () => Promise<void>
}

/** 03B 开启前确认范围 & 06C 播放中调整显示和停止 */
export function renderSubtitleView(root: HTMLElement, props: SubtitleViewProps): void {
  const { probe } = props
  if (probe?.activeSession) {
    renderActiveSubtitleView(root, { ...props, probe })
  } else {
    renderSubtitleSetupView(root, props)
  }
}

function renderSubtitleSetupView(root: HTMLElement, props: SubtitleViewProps): void {
  const sources = props.probe?.sources ?? []
  // 播放状态会改变视频排序。按身份而非列表位置恢复，轨道被替换或改名时不沿用语言纠正。
  const draft = props.draft
  const initial = sources.find(item => item.videoId === draft?.videoId) ?? props.probe
  const previous = draft?.track
  const matched = previous && initial?.videoId === draft.videoId && initial?.tracks.find(track =>
    track.trackId === previous.trackId && track.language === previous.language && track.label === previous.label)
  const native = props.state.provider === 'native'
  let selectedVideo = initial?.videoId
  let selectedTrackId = (matched || initial?.tracks[0])?.trackId ?? ''
  let sourceOverride = native && matched ? draft.sourceOverride : ''
  let targetLang = props.draft?.targetLang ?? props.state.targetLang
  let displayMode: SubtitleDisplayMode = props.draft?.displayMode ?? 'bilingual'
  let durationMinutes = props.draft?.durationMinutes ?? 5
  let errorText = ''

  /** 重新检测只更新候选和时间预览，不能把之前的点击用来启动新视频。 */
  function refreshButton(style: string, body: HTMLElement, tracks: SubtitleTrackInfo[]): HTMLButtonElement {
    const refresh = document.createElement('button')
    refresh.type = 'button'
    refresh.className = style
    refresh.textContent = props.state.siteEnabled ? '重新检测' : '在此网站启用划词翻译'
    refresh.addEventListener('click', async () => {
      // 更新预览期间不能提交旧范围，返回和关闭仍可使用。
      const controls = body.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button:enabled,select:enabled')
      controls.forEach(control => { control.disabled = true })
      try {
        await props.onRefresh({
          videoId: selectedVideo, track: tracks.find(t => t.trackId === selectedTrackId),
          sourceOverride, targetLang, displayMode, durationMinutes,
        })
      } finally {
        controls.forEach(control => { control.disabled = false })
      }
    })
    return refresh
  }

  function computeWindow(probe: VideoSubtitleProbe): { start: number; end: number } {
    const start = Math.max(0, probe.currentTime)
    const rawEnd = start + durationMinutes * 60
    const end =
      probe.duration > 0 ? Math.min(probe.duration, rawEnd) : rawEnd
    return { start, end }
  }

  function draw(): void {
    const source = sources.find(item => item.videoId === selectedVideo)
    const probe = source ? { hasVideo: true, ...source } : props.probe
    const tracks = probe?.tracks ?? []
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
    body.className = 'px-body px-subtitle-settings'

    const sourceBadge = document.createElement('div')
    sourceBadge.className = 'px-source-title'
    sourceBadge.innerHTML = `${ICON_SPARKLE}<span>${PROVIDER_LABELS[props.state.provider]}</span>`
    const sourceRow = document.createElement('div')
    sourceRow.className = 'px-site-row'
    sourceRow.append(sourceBadge)
    if (props.canUseSite && tracks.length) sourceRow.append(refreshButton('px-text-link', body, tracks))
    body.append(sourceRow)

    // 切换视频只重建预览；沿用显示方式、时长、目标语言，轨道与原文纠正不跨视频。
    if (sources.length > 1) {
      const row = document.createElement('div')
      row.className = 'px-setting-row'
      row.innerHTML = '<span class="px-setting-label">视频来源</span>'
      const select = document.createElement('select')
      select.className = 'px-select'
      select.setAttribute('aria-label', '视频来源')
      for (const [i, item] of sources.entries()) {
        const label = `视频 ${i + 1} · ${item.position} · ${item.playing ? '播放中' : '已暂停'} · ${formatTimecode(item.currentTime)}`
        select.add(new Option(label, item.videoId))
      }
      select.value = probe!.videoId
      select.addEventListener('change', () => {
        const next = sources.find(item => item.videoId === select.value)
        if (!next) return
        selectedVideo = next.videoId
        selectedTrackId = next.tracks[0]?.trackId ?? ''
        sourceOverride = errorText = ''
        draw()
        root.querySelector<HTMLSelectElement>('[aria-label="视频来源"]')?.focus({ preventScroll: true })
      })
      row.append(select)
      body.append(row)
    }

    // 字幕来源
    const trackRow = document.createElement('div')
    trackRow.className = 'px-setting-row'
    trackRow.innerHTML = `<span class="px-setting-label">字幕来源</span>`
    const trackSelect = document.createElement('select')
    trackSelect.className = 'px-select'
    trackSelect.setAttribute('aria-label', '字幕来源')
    for (const track of tracks) {
      trackSelect.add(new Option(track.label, track.trackId))
    }
    trackSelect.value = selectedTrackId
    trackSelect.title = trackSelect.selectedOptions[0]?.text ?? ''
    trackSelect.addEventListener('change', () => {
      selectedTrackId = trackSelect.value
      trackSelect.title = trackSelect.selectedOptions[0]?.text ?? ''
      sourceOverride = ''
    })
    trackRow.append(trackSelect)

    // 译成
    const langRow = document.createElement('div')
    langRow.className = 'px-setting-row'
    langRow.innerHTML = `<span class="px-setting-label">译成</span>`
    const langSelect = document.createElement('select')
    langSelect.className = 'px-select'
    langSelect.setAttribute('aria-label', '译成')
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
    modeSelect.setAttribute('aria-label', '显示方式')
    modeSelect.add(new Option('双语字幕', 'bilingual'))
    modeSelect.add(new Option('仅译文', 'translated'))
    modeSelect.add(new Option('仅原字幕', 'original'))
    modeSelect.value = displayMode
    modeSelect.addEventListener('change', () => {
      displayMode = modeSelect.value as SubtitleDisplayMode
    })
    modeRow.append(modeSelect)

    // 没有视频时也允许提前选择语言和显示方式。重新检测只刷新轨道，不自动开启翻译。
    if (!probe || !tracks.length) {
      body.append(langRow, modeRow)
      const note = document.createElement('p')
      note.className = 'px-helper-copy'
      note.setAttribute('role', 'status')
      note.textContent = !props.canUseSite ? notices.blocked
        : !props.state.siteEnabled ? '当前网站未启用字幕翻译。'
        : !probe ? '无法连接到当前标签页。'
        : !probe.hasVideo ? '当前页面未找到可播放的视频。' : '未找到可读取的字幕轨。'
      body.append(note)
      if (props.canUseSite) body.append(refreshButton('px-btn-primary', body, tracks))
      root.append(head, body)
      return
    }

    // 本次翻译范围卡片（固定授权窗口，不随播放滚动延长）
    const win = computeWindow(probe)
    const winCard = document.createElement('div')
    winCard.className = 'px-window-card'

    const winHead = document.createElement('div')
    winHead.className = 'px-window-head'
    const winTitle = document.createElement('span')
    winTitle.textContent = '本次翻译范围'
    const durSelect = document.createElement('select')
    durSelect.className = 'px-select'
    durSelect.setAttribute('aria-label', '本次翻译范围')
    durSelect.add(new Option('接下来 3 分钟', '3'))
    durSelect.add(new Option('接下来 5 分钟', '5'))
    durSelect.add(new Option('接下来 10 分钟', '10'))
    durSelect.value = String(durationMinutes)
    winHead.append(winTitle, durSelect)

    const winRange = document.createElement('div')
    winRange.className = 'px-window-range'
    winRange.textContent = `${formatTimecode(win.start)} – ${formatTimecode(win.end)} · 仅此视频`

    // 只改时间预览，不重建下拉框；始终使用用户打开设置时确认的同一起点。
    durSelect.addEventListener('change', () => {
      durationMinutes = Number(durSelect.value)
      const next = computeWindow(probe)
      winRange.textContent = `${formatTimecode(next.start)} – ${formatTimecode(next.end)} · 仅此视频`
    })

    const winNote = document.createElement('div')
    winNote.className = 'px-window-note'
    const billingText =
      props.state.provider === 'byok'
        ? `由 ${props.state.byok.host || '自有 API'} 服务商计费`
        : props.state.account?.displayName
          ? `扣除 ${props.state.account.displayName} 的本人额度`
          : '使用本人额度'
    winNote.textContent = native
      ? '如需下载语言包，在视频中点「准备语言包」。'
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
      const follow = new Option('', '')
      source.add(follow)
      // 切轨时清空该轨的手动纠正，保留译入语言、显示方式和当前键盘焦点。
      const syncTrack = () => {
        const lang = tracks.find(track => track.trackId === trackSelect.value)?.language || 'auto'
        follow.text = lang === 'auto' ? '自动检测' : '随轨道 · ' + languageLabel(lang)
        source.value = ''
      }
      syncTrack()
      trackSelect.addEventListener('change', syncTrack)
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
      // 启动确认在途时不允许重新探测或更改已提交的范围。
      for (const control of body.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button,select')) control.disabled = true
      const track = tracks.find((t) => t.trackId === selectedTrackId)
      if (!track) {
        errorText = '未找到可读取的字幕轨。'
        draw()
        return
      }
      const range = computeWindow(probe)
      const err = await props.onStart({
        videoId: probe.videoId,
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
      if (err && startBtn.isConnected) {
        errorText = err
        draw()
      }
    })

    body.append(startBtn)
    root.append(head, body)
  }

  draw()
}

function renderActiveSubtitleView(root: HTMLElement, props: SubtitleViewProps & { probe: VideoSubtitleProbe }): void {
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
    body.className = 'px-body px-subtitle-settings'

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
      btn.setAttribute('aria-pressed', String(opt.mode === currentMode))
      btn.className = `px-radio-item${opt.mode === currentMode ? ' active' : ''}`
      btn.innerHTML = `<span>${opt.label}</span>${opt.mode === currentMode ? ICON_CHECK : ''}`
      btn.addEventListener('click', async () => {
        currentMode = opt.mode
        await props.onSetDisplayMode(opt.mode)
        if (!btn.isConnected || currentMode !== opt.mode) return
        const focused = btn.matches(':focus-visible')
        draw()
        if (focused) root.querySelector<HTMLElement>('.px-radio-item.active')?.focus({ preventScroll: true })
      })
      list.append(btn)
    }

    body.append(topRow, rangeRow, modeTitle, list)
    // 当前引擎已在顶部说明，只有远程服务需在管理时保留计费主体。
    if (session.provider !== 'native') {
      const note = document.createElement('p')
      note.className = 'px-helper-copy'
      note.textContent = session.billingLabel + '。切回原字幕即停止新请求。'
      body.append(note)
    }

    const stopBtn = document.createElement('button')
    stopBtn.type = 'button'
    stopBtn.className = 'px-btn-outline-blue'
    stopBtn.textContent = '停止字幕翻译'
    stopBtn.addEventListener('click', () => void props.onStop())

    body.append(stopBtn)
    root.append(head, body)
  }

  draw()
}
