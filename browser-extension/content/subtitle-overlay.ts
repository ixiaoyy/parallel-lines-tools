import { ICON_CHECK, ICON_SPARKLE, ICON_SUBTITLE } from '../shared/icons.js'
import type { SubtitleDisplayMode } from '../shared/types.js'
import { vocabularySegmenter } from '../shared/vocab-context.js'
import { OVERLAY_CSS, SUBTITLE_BOTTOM, SUBTITLE_BOTTOM_WITH_CONTROLS } from './overlay-styles.js'
import { renderSubtitleWords, type SubtitleWordArea, type SubtitleWordSelection } from './subtitle-words.js'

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
  private readonly ctrlWrap: HTMLDivElement
  private readonly ctrlBtn: HTMLButtonElement
  private readonly menu: HTMLDivElement
  private readonly video: HTMLVideoElement
  private mountTarget: HTMLElement
  private previousPosition?: string
  private readonly callbacks: OverlayCallbacks
  private readonly resizeObserver: ResizeObserver
  private menuOpen = false
  private controlsTimer: number | undefined
  private displayMode: SubtitleDisplayMode = 'bilingual'
  private providerLabel = '平行线 AI'
  private failedCount = 0
  private displayedOriginal = ''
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
    this.host.style.zIndex = '2147483640'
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

    this.stack.append(this.translatedLine, this.originalLine)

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
    this.ctrlWrap.append(this.menu, this.ctrlBtn)
    this.container.append(this.badge, this.notice, this.stack, this.ctrlWrap)
    this.shadow.append(style, this.container)

    this.resizeObserver = new ResizeObserver(() => this.syncScale())
    this.mount(this.mountTarget)
    document.addEventListener('fullscreenchange', this.handleFullscreenChange)
    video.addEventListener('pause', this.updateRetry)
    video.addEventListener('playing', this.updateRetry)
    video.addEventListener('seeking', this.updateRetry)
    video.addEventListener('seeked', this.updateRetry)
    this.syncScale()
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
    target.addEventListener('mousemove', this.handlePointerActivity, { passive: true })
  }

  /** 只还原扩展自己改过的样式。 */
  private unmount(): void {
    this.resizeObserver.disconnect()
    this.mountTarget.removeEventListener('mousemove', this.handlePointerActivity)
    if (this.previousPosition !== undefined && this.mountTarget.style.position === 'relative') {
      this.mountTarget.style.position = this.previousPosition
    }
    this.previousPosition = undefined
    this.host.remove()
  }

  private handleFullscreenChange = (): void => {
    // 原生 video 全屏不渲染子节点，停止外发并恢复原生字幕。
    if (document.fullscreenElement === this.video) return this.callbacks.onStop()
    const nextTarget = this.resolveMountTarget(this.video)
    if (nextTarget !== this.host.parentElement) {
      this.unmount()
      this.mount(nextTarget)
    }
    this.syncScale()
  }

  private handlePointerActivity = (): void => {
    // 播放器控制条显现时字幕自动上移，不遮挡进度条与按钮
    this.stack.classList.add('controls-up')
    clearTimeout(this.controlsTimer)
    this.controlsTimer = window.setTimeout(() => {
      this.stack.classList.remove('controls-up')
    }, 2600)
  }

  /** 按 864×486 设计基准（译文 24px、原文 20px）随播放器宽度等比缩放。 */
  private syncScale(): void {
    const width = Math.max(320, this.video.getBoundingClientRect().width || 864)
    const ratio = Math.min(1.5, Math.max(0.65, width / 864))
    this.translatedLine.style.fontSize = `${Math.round(24 * ratio)}px`
    this.originalLine.style.fontSize = `${Math.round(20 * ratio)}px`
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
    this.renderMenu()
  }

  /** 语言包准备期间只显示进度，不让用户重复派发当前批次。 */
  setProgress(message: string): void {
    this.noteText.textContent = message
    this.notice.hidden = this.displayMode === 'original'
    this.badge.hidden = !this.notice.hidden
    this.retry.hidden = true
  }

  renderCue(originalText: string | null, translatedText: string | null): void {
    const showTranslation = Boolean(translatedText) && this.displayMode !== 'original'
    // 仅译文模式下，本句还没译完时仍展示原文。
    const sourceText = this.displayMode === 'translated' && showTranslation ? '' : originalText ?? ''
    this.translatedLine.hidden = !showTranslation
    this.translatedLine.textContent = showTranslation ? translatedText : ''
    this.originalLine.hidden = !sourceText
    // 播放器反复触发 timeupdate；同一句不重建按钮，避免点击和键盘焦点丢失。
    if (sourceText !== this.displayedOriginal) {
      this.displayedOriginal = sourceText
      renderSubtitleWords(
        this.originalLine, sourceText, this.wordSegmenter, this.sourceLanguage, (selection) => {
          // 按字幕条会随播放控件出现或隐藏的整个范围留空，不盖住原文或译文。
          const playerBottom = this.container.getBoundingClientRect().bottom
          const stackHeight = this.stack.getBoundingClientRect().height
          this.callbacks.onWord(selection, {
            top: playerBottom - SUBTITLE_BOTTOM_WITH_CONTROLS - stackHeight,
            bottom: playerBottom - SUBTITLE_BOTTOM,
          })
        },
      )
    }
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

  private renderMenu(): void {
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
    this.unmount()
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange)
  }
}
