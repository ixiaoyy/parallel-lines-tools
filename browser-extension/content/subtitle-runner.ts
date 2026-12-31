import type {
  ActiveSubtitleSession,
  SubtitleCueInput,
  SubtitleDisplayMode,
  SubtitleSessionConfig,
} from '../shared/types.js'
import type { SubtitleBatchWorkerResponse } from '../shared/messages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import { translateNativeSubtitleBatch } from './native-translator.js'
import { findVideoById, listReadableTracks, readCuesInWindow } from './subtitle-detector.js'
import { VideoSubtitleOverlay } from './subtitle-overlay.js'
import type { SubtitleWordArea, SubtitleWordSelection } from './subtitle-words.js'

const BATCH_SIZE = 8
const LOOKAHEAD_SECONDS = 35

export class SubtitleSessionRunner {
  private video: HTMLVideoElement | null = null
  private track: TextTrack | null = null
  private previousTrackMode: TextTrackMode = 'showing'
  private overlay: VideoSubtitleOverlay | null = null
  private session: ActiveSubtitleSession | null = null
  private cues: SubtitleCueInput[] = []
  private readonly translated = new Map<number, string>()
  private readonly requestedIndices = new Set<number>()
  private readonly failedIndices = new Set<number>()
  private inflightRequestId: string | null = null
  private nativeRequest: AbortController | null = null
  private activeBatch: number[] = []

  constructor(private readonly onWord: (
    selection: SubtitleWordSelection, area: SubtitleWordArea, targetLang: string,
  ) => void) {}

  containsEventTarget(target: EventTarget | null): boolean {
    return this.overlay?.containsEventTarget(target) ?? false
  }

  getActiveSession(): ActiveSubtitleSession | undefined {
    if (!this.session) return undefined
    return { ...this.session, translatedCount: this.translated.size }
  }

  start(config: SubtitleSessionConfig): { ok: boolean; session?: ActiveSubtitleSession; error?: string } {
    this.stop()
    const video = findVideoById(config.videoId)
    if (!video || document.fullscreenElement === video) {
      return { ok: false, error: '当前页面未找到可播放的视频。' }
    }
    const readable = listReadableTracks(video)
    const matched = readable.find((item) => item.info.trackId === config.trackId)
    if (!matched || matched.info.label !== config.trackLabel || matched.info.language !== config.sourceLang) {
      return { ok: false, error: '未检测到可读取的字幕轨。' }
    }

    this.video = video
    this.track = matched.track
    this.previousTrackMode = matched.track.mode
    // 隐藏浏览器原生字幕渲染，避免与双语浮层叠出两层原文
    matched.track.mode = 'hidden'

    const sessionId = crypto.randomUUID()
    this.session = {
      ...config,
      sessionId,
      startedAt: Date.now(),
      translatedCount: 0,
    }
    this.translated.clear()
    this.requestedIndices.clear()
    this.failedIndices.clear()
    this.activeBatch = []
    this.cues = readCuesInWindow(matched.track, config.windowStart, config.windowEnd)

    this.overlay = new VideoSubtitleOverlay(video, config.sourceOverride || config.sourceLang, {
      onDisplayModeChange: (mode) => this.setDisplayMode(mode),
      onRetryFailed: () => this.retryFailed(),
      onStop: () => this.stop(),
      onWord: (selection, area) => this.onWord(selection, area, config.targetLang),
    })
    this.overlay.setMeta(
      PROVIDER_LABELS[config.provider],
      config.displayMode,
    )

    video.addEventListener('timeupdate', this.handleTimeUpdate)
    video.addEventListener('seeking', this.handleSeeking)
    video.addEventListener('emptied', this.handleVideoChanged)
    video.addEventListener('ended', this.handleVideoChanged)
    video.textTracks.addEventListener('change', this.handleTrackChange)
    video.textTracks.addEventListener('removetrack', this.handleTrackChange)

    this.handleTimeUpdate()
    return { ok: true, session: this.getActiveSession() }
  }

  setDisplayMode(mode: SubtitleDisplayMode): void {
    if (!this.session || !this.overlay) return
    this.session.displayMode = mode
    this.overlay.setMeta(
      PROVIDER_LABELS[this.session.provider],
      mode,
    )
    // 切回原字幕立即停止新请求，且不重复扣费
    if (mode === 'original') {
      this.abortInflight()
    }
    this.renderForTime(this.video?.currentTime ?? 0)
  }

  stop(): void {
    this.abortInflight()
    if (this.video) {
      this.video.removeEventListener('timeupdate', this.handleTimeUpdate)
      this.video.removeEventListener('seeking', this.handleSeeking)
      this.video.removeEventListener('emptied', this.handleVideoChanged)
      this.video.removeEventListener('ended', this.handleVideoChanged)
      this.video.textTracks.removeEventListener('change', this.handleTrackChange)
      this.video.textTracks.removeEventListener('removetrack', this.handleTrackChange)
    }
    if (this.track) {
      // 准确恢复原播放器字幕模式，包括原本为 disabled 的情况
      this.track.mode = this.previousTrackMode
    }
    this.overlay?.destroy()
    this.overlay = null
    this.video = null
    this.track = null
    this.session = null
    this.cues = []
    this.translated.clear()
    this.requestedIndices.clear()
    this.failedIndices.clear()
    this.activeBatch = []
  }

  /** 用户手动点击恢复未译字幕：仅重发失败/缺失条目，保留已成功译文不重复扣费。 */
  retryFailed(): void {
    if (!this.session || !this.video || !this.failedIndices.size || this.inflightRequestId ||
        this.session.displayMode === 'original' || this.video.paused || this.video.seeking) return
    // 即使播放位置已越过缺失句，也只补本次显式选中的失败批次。
    void this.dispatchNextBatch(this.video.currentTime, true)
  }

  private abortInflight(): void {
    if (!this.inflightRequestId) return
    const id = this.inflightRequestId
    this.inflightRequestId = null
    for (const index of this.activeBatch) this.failedIndices.add(index)
    this.activeBatch = []
    this.overlay?.setFailedCount(this.failedIndices.size)
    if (this.nativeRequest) {
      this.nativeRequest.abort()
      this.nativeRequest = null
    } else {
      void chrome.runtime.sendMessage({ type: 'px:abort-request', requestId: id }).catch(() => {})
    }
  }

  private handleVideoChanged = (): void => {
    this.stop()
  }

  /** 播放器主动切换字幕轨时不重写用户的新选择。 */
  private handleTrackChange = (): void => {
    if (!this.video || !this.track) return
    const tracks = Array.from(this.video.textTracks)
    if (!tracks.includes(this.track) || this.track.mode !== 'hidden') {
      this.track = null
      this.stop()
    }
  }

  private handleSeeking = (): void => {
    // 快进/拖动立即丢弃旧显示，防止上一句译文贴给下一句
    this.overlay?.renderCue(null, null)
  }

  private handleTimeUpdate = (): void => {
    if (!this.video || !this.session || !this.track) return
    const now = this.video.currentTime

    // 若字幕轨后来才加载出 cues，重新读取授权时段内的字幕
    if (this.cues.length === 0) {
      this.cues = readCuesInWindow(this.track, this.session.windowStart, this.session.windowEnd)
    }

    // 超出确认边界后回到原字幕，绝不自动滚动延长授权窗口
    if (now >= this.session.windowEnd) {
      this.stop()
      return
    }
    if (now < this.session.windowStart) {
      this.overlay?.renderCue(this.readActiveNativeCueText(), null)
      return
    }

    this.renderForTime(now)

    // 暂停、仅原字幕模式或已有在途批次时不派发新请求
    if (this.video.paused || this.video.seeking || this.session.displayMode === 'original' ||
        this.inflightRequestId || this.failedIndices.size) {
      return
    }

    void this.dispatchNextBatch(now)
  }

  private readActiveNativeCueText(): string | null {
    const active = this.track?.activeCues
    if (!active || active.length === 0) return null
    const parts: string[] = []
    for (let i = 0; i < active.length; i++) {
      const cue = active[i] as VTTCue
      if (typeof cue.text === 'string' && cue.text.trim()) {
        parts.push(cue.text.replace(/<[^>]+>/g, '').trim())
      }
    }
    return parts.length > 0 ? parts.join(' ') : null
  }

  private renderForTime(now: number): void {
    if (!this.overlay) return
    const current = this.cues.find((c) => now >= c.start && now < c.end)
    if (!current) {
      this.overlay.renderCue(null, null)
      return
    }
    const trans = this.translated.get(current.index) ?? null
    this.overlay.renderCue(current.text, trans)
  }

  private async dispatchNextBatch(currentTime: number, retry = false): Promise<void> {
    if (!this.session || currentTime < this.session.windowStart || currentTime >= this.session.windowEnd) return
    const horizon = Math.min(this.session.windowEnd, currentTime + LOOKAHEAD_SECONDS)
    const pending = this.cues
      .filter(
        (c) => retry ? this.failedIndices.has(c.index) :
          c.end >= currentTime - 1 &&
          c.start <= horizon &&
          !this.translated.has(c.index) &&
          !this.requestedIndices.has(c.index),
      )
      .slice(0, BATCH_SIZE)

    if (pending.length === 0) return

    const sessionId = this.session.sessionId
    const requestId = crypto.randomUUID()
    this.inflightRequestId = requestId
    this.activeBatch = pending.map(c => c.index)
    for (const c of pending) this.requestedIndices.add(c.index)

    const { provider, sourceLang, sourceOverride, targetLang, billingContext } = this.session
    const payload = {
      requestId, sessionId, sourceLang: sourceOverride || sourceLang, targetLang, provider, billingContext,
      cues: pending.map((c) => ({ index: c.index, text: c.text })),
    }
    const nativeRequest = provider === 'native' ? new AbortController() : null
    this.nativeRequest = nativeRequest
    // 本机只处理已确认范围内的字幕，走与原服务相同的编号、补译和停止逻辑。
    const response = nativeRequest
      ? await translateNativeSubtitleBatch(payload, nativeRequest.signal, (message) => {
        if (this.inflightRequestId === requestId && message !== '正在翻译…') this.overlay?.setProgress(message)
      })
      : (await chrome.runtime.sendMessage({ type: 'px:subtitle-batch', payload })
        .catch(() => null)) as SubtitleBatchWorkerResponse | null

    if (!this.session || this.session.sessionId !== sessionId || this.inflightRequestId !== requestId) return
    this.inflightRequestId = null
    this.nativeRequest = null
    this.activeBatch = []
    if (response?.ok && response.data.requestId === requestId && response.data.sessionId === sessionId) {
      for (const item of response.data.items) {
        this.translated.set(item.index, item.translation)
        this.failedIndices.delete(item.index)
      }
      // 严格核对缺失编号：不把缺失批次当成整批成功，保留已译结果并提供手动重试入口
      for (const missingIdx of response.data.missingIndices ?? []) {
        if (!this.translated.has(missingIdx)) {
          this.failedIndices.add(missingIdx)
        }
      }
      this.overlay?.setFailedCount(this.failedIndices.size, nativeRequest ? '本机翻译未完成，请重试或更换翻译服务。' : '')
      if (this.video && !this.video.seeking && this.video.currentTime >= this.session.windowStart &&
          this.video.currentTime < this.session.windowEnd) {
        this.renderForTime(this.video.currentTime)
      }
    } else if (response && !response.ok && response.error?.code === 'auth_required') {
      this.stop()
    } else {
      for (const c of pending) {
        if (!this.translated.has(c.index)) this.failedIndices.add(c.index)
      }
      this.overlay?.setFailedCount(this.failedIndices.size,
        response && !response.ok && response.error?.code !== 'settlement_unknown' ? response.error?.message : '',
        response?.ok === false && response.error?.code === 'native_download_needed')
    }
  }
}
