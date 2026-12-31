import { ICON_CHECK, ICON_SPARKLE, ICON_SUBTITLE } from '../shared/icons.js'
import type { SubtitleDisplayMode } from '../shared/types.js'
import { protectPress } from '../shared/interaction.js'
import { vocabularySegmenter } from '../shared/languages.js'
import { OVERLAY_CSS, SUBTITLE_BOTTOM, SUBTITLE_BOTTOM_WITH_CONTROLS } from './overlay-styles.js'
import { installSubtitleKeys, renderSubtitleWords, type SubtitleWordArea, type SubtitleWordSelection } from './subtitle-words.js'

type CaptionLine = { original: string; translated?: string }

interface OverlayCallbacks {
  onDisplayModeChange: (mode: SubtitleDisplayMode) => void
  onRetryFailed: () => void
  onStop: () => void
  onWord: (selection: SubtitleWordSelection, area: SubtitleWordArea) => void
}

export class VideoSubtitleOverlay {
  private readonly host: HTMLDivElement
  private readonly shadow: ShadowRoot
  private readonly container: HTMLDivElement
  private readonly badge: HTMLDivElement
  private readonly notice = document.createElement('div')
  private readonly retry = document.createElement('button')
  private readonly noteText = document.createElement('span')
  private readonly stack: HTMLDivElement
  private readonly translatedLine: HTMLDivElement
  private readonly originalLine: HTMLDivElement
  private readonly afterWordPress: ReturnType<typeof protectPress>
  private displayed: CaptionLine[] = []
  private pending?: CaptionLine[]
  private readonly syncWordTab: () => void
  private readonly ctrlWrap: HTMLDivElement
  private readonly ctrlBtn: HTMLButtonElement
  private readonly menu: HTMLDivElement
  private readonly video: HTMLVideoElement
  private mountTarget: HTMLElement
  private previousPosition?: string
  private readonly callbacks: OverlayCallbacks
  private readonly resizeObserver: ResizeObserver
  private readonly treeObserver: MutationObserver
  private frame?: number
  private menuOpen = false
  private controlsTimer: number | undefined
  private displayMode: SubtitleDisplayMode = 'bilingual'
  private providerLabel = '平行线 AI'
  private failedCount = 0
  private readonly wordSegmenter: Intl.Segmenter

  constructor(video: HTMLVideoElement, private readonly sourceLanguage: string, callbacks: OverlayCallbacks) {
    this.video = video
    this.callbacks = callbacks
    this.wordSegmenter = vocabularySegmenter(sourceLanguage, 'word')
    this.mountTarget = this.resolveMountTarget(video)

    this.host = document.createElement('div')
    this.host.className = 'px-sub-overlay-root'
    this.host.style.position = 'absolute'
    this.host.style.inset = '0'
    this.host.style.pointerEvents = 'none'
    this.shadow = this.host.attachShadow({ mode: 'closed' })

    const style = document.createElement('style')
    style.textContent = OVERLAY_CSS

    this.container = document.createElement('div')
    this.container.className = 'px-sub-host'

    this.badge = document.createElement('div')
    this.badge.className = 'px-sub-badge'

    this.stack = document.createElement('div')
    this.stack.className = 'px-sub-stack'

    this.translatedLine = document.createElement('div')
    this.translatedLine.className = 'px-sub-line translated'
    this.translatedLine.hidden = true

    this.originalLine = document.createElement('div')
    this.originalLine.className = 'px-sub-line original'
    this.originalLine.hidden = true
    this.afterWordPress = protectPress(this.originalLine)

    this.stack.append(this.translatedLine, this.originalLine)

    // 鼠标移入原字幕时冻结当前位置，避免词在按下前跟着播放器控制条移动。
    this.originalLine.addEventListener('pointerenter', () => {
      if (this.video.controls) return
      clearTimeout(this.controlsTimer)
      const bottom = getComputedStyle(this.stack).bottom
      this.stack.style.transition = 'none'
      this.stack.style.bottom = bottom
    })
    this.originalLine.addEventListener('pointerleave', () => {
      this.stack.style.removeProperty('transition')
      this.stack.style.removeProperty('bottom')
      this.handlePointerActivity()
    })

    this.ctrlWrap = document.createElement('div')
    this.ctrlWrap.className = 'px-sub-ctrl-wrap'

    this.menu = document.createElement('div')
    this.menu.className = 'px-sub-menu'
    this.menu.hidden = true

    this.ctrlBtn = document.createElement('button')
    this.ctrlBtn.type = 'button'
    this.ctrlBtn.className = 'px-sub-ctrl-btn'
    this.ctrlBtn.innerHTML = `${ICON_SUBTITLE}<span>双语</span>`
    this.ctrlBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.menuOpen = !this.menuOpen
      this.renderMenu()
      if (this.menuOpen && !e.detail) this.menu.querySelector<HTMLButtonElement>('.active')?.focus()
    })
    this.shadow.addEventListener('pointerdown', e => {
      if (e.target instanceof Node && !this.ctrlWrap.contains(e.target)) this.closeMenu()
    })

    this.notice.className = 'px-sub-note'
    this.notice.setAttribute('role', 'status')
    this.notice.hidden = true
    // 失败提示与重试放在视频上沿，不能挡住双语字幕或播放器进度条。
    this.retry.type = 'button'
    this.retry.className = 'px-sub-retry'
    this.retry.addEventListener('click', event => {
      event.stopPropagation()
      if (!event.isTrusted || this.retry.disabled) return
      this.retry.disabled = true
      this.callbacks.onRetryFailed()
    })
    this.notice.append(this.noteText, this.retry)
    this.syncWordTab = installSubtitleKeys(this.container, this.originalLine, this.menu)
    this.ctrlWrap.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && !this.ctrlWrap.contains(event.relatedTarget)) this.closeMenu()
    })
    this.ctrlWrap.append(this.menu, this.ctrlBtn)
    this.container.append(this.badge, this.notice, this.stack, this.ctrlWrap)
    this.shadow.append(style, this.container)

    this.resizeObserver = new ResizeObserver(this.alignVideo)
    this.treeObserver = new MutationObserver(records => {
      // 仅样式改变不需要重绑整条祖先链。
      if (records.some(record => record.type === 'childList')) this.checkMount()
      else this.scheduleAlignment()
    })
    this.mount(this.mountTarget)
    document.addEventListener('fullscreenchange', this.checkMount)
    window.addEventListener('resize', this.scheduleAlignment)
    window.addEventListener('pointerdown', this.outsidePress, true)
    window.addEventListener('keyup', this.handleEscape, true)
    video.addEventListener('pause', this.updateRetry)
    video.addEventListener('playing', this.updateRetry)
    video.addEventListener('seeking', this.updateRetry)
    video.addEventListener('seeked', this.updateRetry)
    this.alignVideo()
    this.renderBadge()
    this.renderMenu()
  }

  /** 文档捕获事件只看得到封闭 Shadow DOM 的宿主。 */
  containsEventTarget(target: EventTarget | null): boolean {
    return target === this.host
  }

  private resolveMountTarget(video: HTMLVideoElement): HTMLElement {
    const fs = document.fullscreenElement
    if (fs instanceof HTMLElement && fs !== video && fs.contains(video)) return fs
    return video.parentElement || document.body
  }

  /** 全屏时监听与浮层跟随播放器移动。 */
  private mount(target: HTMLElement): void {
    this.mountTarget = target
    if (getComputedStyle(target).position === 'static') {
      this.previousPosition = target.style.position
      target.style.position = 'relative'
    }
    target.append(this.host)
    this.resizeObserver.observe(target)
    this.resizeObserver.observe(this.video)
    this.resizeObserver.observe(this.originalLine)
    this.resizeObserver.observe(this.translatedLine)
    this.resizeObserver.observe(this.ctrlBtn)
    this.watchPlayer()
    target.addEventListener('mousemove', this.handlePointerActivity, { passive: true })
  }

  /** 只还原扩展自己改过的样式。 */
  private unmount(): void {
    this.resizeObserver.disconnect()
    this.treeObserver.disconnect()
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
    this.mountTarget.removeEventListener('mousemove', this.handlePointerActivity)
    if (this.previousPosition !== undefined && this.mountTarget.style.position === 'relative') {
      this.mountTarget.style.position = this.previousPosition
    }
    this.previousPosition = undefined
    this.host.remove()
  }

  /** 仅监听播放器祖先的直接子节点，换页移走整段内容时也能及时释放授权。 */
  private watchPlayer(): void {
    this.treeObserver.disconnect()
    for (let el = this.video.parentElement; el; el = el.parentElement) {
      this.treeObserver.observe(el, { childList: true })
    }
    this.treeObserver.observe(this.video, { attributes: true, attributeFilter: ['class', 'style', 'controls'] })
  }

  /** 同一视频在页内换容器时移动浮层；替换视频、移除浮层或进入原生独占全屏则停发。 */
  private readonly checkMount = (): void => {
    if (!this.video.isConnected || this.video.ownerDocument !== document ||
        document.fullscreenElement === this.video) return this.callbacks.onStop()
    const next = this.resolveMountTarget(this.video)
    if (next !== this.mountTarget) {
      this.unmount()
      this.mount(next)
    } else if (this.host.parentElement !== next) {
      return this.callbacks.onStop()
    } else {
      this.watchPlayer()
    }
    this.scheduleAlignment()
  }

  /** 一帧内多次布局变化只测量一次。 */
  private readonly scheduleAlignment = (): void => {
    if (this.frame !== undefined) return
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined
      this.alignVideo()
    })
  }

  private handlePointerActivity = (event?: MouseEvent): void => {
    // 普通文章也可能是父容器，指向视频外的正文时不要推动字幕。
    if (event && event.target !== this.video && event.target !== this.host) {
      const rect = this.container.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) return
    }
    if (this.stack.style.bottom) return
    // 播放器控制条显现时字幕自动上移，不遮挡进度条与按钮
    this.stack.classList.add('controls-up')
    clearTimeout(this.controlsTimer)
    this.controlsTimer = window.setTimeout(() => {
      this.stack.classList.remove('controls-up')
    }, 2600)
  }

  /** 以视频元素而非整篇文章定位；将屏幕坐标换算回父容器的局部坐标，避免二次缩放。 */
  private readonly alignVideo = (): void => {
    if (!this.host.isConnected) return
    const rect = this.video.getBoundingClientRect()
    const host = this.host.getBoundingClientRect()
    const sx = host.width / this.host.offsetWidth || 1
    const sy = host.height / this.host.offsetHeight || 1
    const style = this.container.style
    style.left = (rect.left - host.left) / sx + 'px'
    style.top = (rect.top - host.top) / sy + 'px'
    style.width = rect.width / sx + 'px'
    style.height = rect.height / sy + 'px'
    style.right = style.bottom = 'auto'
    // 使用浏览器原生控制条时始终留出底部操作区，暂停和键盘唤起控件也不会遮住。
    if (this.video.controls && this.stack.style.bottom) {
      this.stack.style.removeProperty('transition')
      this.stack.style.removeProperty('bottom')
    }
    this.container.classList.toggle('native-controls', this.video.controls)
    this.container.classList.toggle('compact', rect.width / sx <= 400 || rect.height / sy < 220)
    const width = Math.max(320, rect.width / sx)
    const ratio = this.video.controls && rect.height / sy < 195 ? 0.6 : Math.min(1.5, Math.max(0.65, width / 864))
    this.translatedLine.style.fontSize = `${Math.round(24 * ratio)}px`
    this.originalLine.style.fontSize = `${Math.round(20 * ratio)}px`
    // 只在末行会与模式按钮重叠时抬高字幕，短句仍贴近视频底边。
    const last = this.originalLine.hidden ? this.translatedLine : this.originalLine
    this.stack.classList.toggle('avoid-button',
      last.offsetWidth + 2 * (this.ctrlBtn.offsetWidth + 18) > this.container.clientWidth)
    // 先测自然分配的空间，再按整行收口，避免字幕边缘只露出半行。短译文仍能点击穿透。
    const lines = [this.originalLine, this.translatedLine]
    for (const line of lines) line.style.removeProperty('max-height')
    const limits = lines.map(line => {
      if (line.hidden || line.scrollHeight <= line.clientHeight) return 0
      const css = getComputedStyle(line)
      const height = parseFloat(css.lineHeight)
      const padding = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom)
      const rows = Math.max(1, Math.floor((line.clientHeight - padding + 0.5) / height))
      return rows * height + padding
    })
    lines.forEach((line, i) => {
      if (limits[i]) line.style.maxHeight = limits[i] + 'px'
      line.classList.toggle('scrollable', limits[i] > 0)
    })
  }

  setMeta(providerLabel: string, mode: SubtitleDisplayMode): void {
    this.providerLabel = providerLabel
    this.displayMode = mode
    this.updateRetry()
    this.renderBadge()
    this.renderMenu()
  }

  /** 暂停和拖动时不允许派发，播放恢复后仍须本人点击。 */
  private updateRetry = (): void => {
    this.notice.hidden = !this.failedCount || this.displayMode === 'original'
    this.badge.hidden = !this.notice.hidden
    this.retry.disabled = this.video.paused || this.video.seeking
  }

  /** 保留原文与手动恢复入口，不自动重复提交。 */
  setFailedCount(count: number, reason = '', needsDownload = false): void {
    this.failedCount = count
    this.noteText.textContent = count ? reason || '本批字幕未完整返回，已保留原字幕。重试前请核对账单。' : ''
    this.retry.textContent = needsDownload ? '准备语言包' : `重试未译字幕 (${count})`
    this.retry.hidden = false
    this.updateRetry()
  }

  /** 语言包准备期间只显示进度，不让用户重复派发当前批次。 */
  setProgress(message: string): void {
    this.noteText.textContent = message
    this.notice.hidden = this.displayMode === 'original'
    this.badge.hidden = !this.notice.hidden
    this.retry.hidden = true
  }

  /** 按下到松开之间只保留最后一次更新。不要替换正在点击的单词，也不暂停视频。 */
  renderCues(lines: CaptionLine[]): void {
    this.pending = lines
    this.afterWordPress(this.applyLatest)
  }

  private readonly applyLatest = (): void => {
    if (!this.pending) return
    const lines = this.pending
    this.pending = undefined
    this.paintCues(lines)
  }

  /** 用户拖动进度条时直接废弃旧按钮和等待显示的句子，不等松手。 */
  clearCues(): void {
    this.afterWordPress.cancel()
    this.pending = undefined
    this.paintCues([])
  }

  /** 只向本机查词调用方返回屏幕上唯一匹配的原句译文，避免跨句或同名对白串用。 */
  captionTranslation(sentence: string): string | undefined {
    const matches = this.displayed.filter(line => line.original === sentence)
    return matches.length === 1 ? matches[0].translated : undefined
  }

  /** 多条字幕同期可见时各占一行。仅译文模式也保留本批尚未译出的原句。 */
  private paintCues(lines: CaptionLine[]): void {
    // 同一批字幕补回译文时保留原文阅读位置；只有换句才从头显示。
    const changed = lines.length !== this.displayed.length ||
      lines.some((line, index) => line.original !== this.displayed[index].original)
    this.displayed = lines
    const translations: string[] = []
    const originals: string[] = []
    for (const { original, translated } of lines) {
      if (translated && this.displayMode !== 'original') translations.push(translated)
      if (!translated || this.displayMode !== 'translated') originals.push(original)
    }
    const text = translations.join('\n')
    if (changed || this.translatedLine.textContent !== text) this.scheduleAlignment()
    if (this.translatedLine.textContent !== text) {
      this.translatedLine.textContent = text
      this.translatedLine.scrollTop = 0
    }
    this.translatedLine.hidden = !translations.length
    this.originalLine.hidden = !originals.length
    // 相邻的一句出现或消失时，保留仍在显示的按钮及键盘焦点，不把两人的对白拼成一条原句。
    const remaining = new Set(originals)
    for (const row of Array.from(this.originalLine.children)) {
      if (!remaining.has(row.textContent ?? '')) row.remove()
    }
    originals.forEach((original, index) => {
      const current = this.originalLine.children.item(index)
      if (current?.textContent === original) return
      const row = document.createElement('div')
      renderSubtitleWords(row, original, this.wordSegmenter, this.sourceLanguage, this.lookupWord)
      this.originalLine.insertBefore(row, current)
    })
    // 两条相同对白可能同时开始、先后结束，按实际条数裁去多余行。
    for (const extra of Array.from(this.originalLine.children).slice(originals.length)) extra.remove()
    this.syncWordTab()
    if (changed) this.originalLine.scrollTop = 0
  }

  /** 对整个双语字幕区避让，而不是只避开当前点到的单行。 */
  private readonly lookupWord = (selection: SubtitleWordSelection): void => {
    const playerBottom = this.container.getBoundingClientRect().bottom
    const stackHeight = this.stack.getBoundingClientRect().height
    this.callbacks.onWord(selection, {
      top: playerBottom - SUBTITLE_BOTTOM_WITH_CONTROLS - stackHeight,
      bottom: playerBottom - SUBTITLE_BOTTOM,
    })
  }

  private renderBadge(): void {
    const modeLabel =
      this.displayMode === 'bilingual'
        ? '双语字幕'
        : this.displayMode === 'translated'
          ? '仅译文'
          : '仅原字幕'
    this.badge.innerHTML = `${ICON_SPARKLE}<span>${modeLabel} · ${this.providerLabel}</span>`
    this.ctrlBtn.innerHTML = `${ICON_SUBTITLE}<span>${this.displayMode === 'bilingual' ? '双语' : this.displayMode === 'translated' ? '译文' : '原字幕'}</span>`
  }

  /** 不重建字幕行，关闭菜单后仍能点词。 */
  private closeMenu(): void {
    if (!this.menuOpen) return
    this.menuOpen = false
    this.renderMenu()
  }

  private readonly outsidePress = (event: PointerEvent): void => {
    if (event.target !== this.host) this.closeMenu()
  }

  private readonly handleEscape = (event: KeyboardEvent): void => {
    if (!this.menuOpen || event.key !== 'Escape' || event.isComposing) return
    this.closeMenu()
    if (event.target !== this.host) return
    event.stopPropagation()
    this.ctrlBtn.focus({ preventScroll: true })
  }

  private renderMenu(): void {
    // 全屏时字幕层和查词卡挂在同一播放器内。菜单临时置于词卡上方，不丢失正在读的释义。
    this.host.style.zIndex = this.menuOpen ? '2147483647' : '2147483640'
    this.container.classList.toggle('choosing', this.menuOpen)
    this.ctrlBtn.setAttribute('aria-expanded', String(this.menuOpen))
    this.menu.hidden = !this.menuOpen
    if (!this.menuOpen) return
    this.menu.replaceChildren()
    const options: Array<{ mode: SubtitleDisplayMode; label: string }> = [
      { mode: 'bilingual', label: '双语字幕' },
      { mode: 'translated', label: '仅译文' },
      { mode: 'original', label: '仅原字幕' },
    ]
    for (const opt of options) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = opt.mode === this.displayMode ? 'active' : ''
      btn.innerHTML = `<span>${opt.label}</span>${opt.mode === this.displayMode ? ICON_CHECK : ''}`
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        this.menuOpen = false
        this.renderMenu()
        this.callbacks.onDisplayModeChange(opt.mode)
        if (!e.detail) this.ctrlBtn.focus({ preventScroll: true })
      })
      this.menu.append(btn)
    }
    const stopBtn = document.createElement('button')
    stopBtn.type = 'button'
    stopBtn.className = 'danger'
    stopBtn.textContent = '停止字幕翻译'
    stopBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.menuOpen = false
      this.callbacks.onStop()
    })
    this.menu.append(stopBtn)
  }

  destroy(): void {
    this.video.removeEventListener('pause', this.updateRetry)
    this.video.removeEventListener('playing', this.updateRetry)
    this.video.removeEventListener('seeking', this.updateRetry)
    this.video.removeEventListener('seeked', this.updateRetry)
    clearTimeout(this.controlsTimer)
    this.clearCues()
    this.unmount()
    document.removeEventListener('fullscreenchange', this.checkMount)
    window.removeEventListener('resize', this.scheduleAlignment)
    window.removeEventListener('pointerdown', this.outsidePress, true)
    window.removeEventListener('keyup', this.handleEscape, true)
  }
}
