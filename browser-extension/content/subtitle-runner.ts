import type {
  ActiveSubtitleSession,
  SubtitleDisplayMode,
  SubtitleSessionConfig,
} from '../shared/types.js'
import type { SubtitleBatchWorkerResponse } from '../shared/messages.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import { NativeTranslatorSlot, translateNativeSubtitleBatch } from './native-translator.js'
import { findVideoById, listReadableTracks, SubtitleCueWindow } from './subtitle-detector.js'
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
  private cues?: SubtitleCueWindow
  private readonly translated = new Map<number, string>()
  private readonly requestedIndices = new Set<number>()
  private readonly failedIndices = new Set<number>()
  private inflightRequestId: string | null = null
  private nativeRequest: AbortController | null = null
  private readonly nativeSlot = new NativeTranslatorSlot()
  private activeBatch: number[] = []

  constructor(private readonly onWord: (
    selection: SubtitleWordSelection, area: SubtitleWordArea, targetLang: string,
  ) => void, private readonly onSessionEnd: () => void) {}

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
    this.cues = new SubtitleCueWindow(matched.track, config.windowStart, config.windowEnd, config.provider === 'native')

    this.overlay = new VideoSubtitleOverlay(video, config.sourceOverride || config.sourceLang, {
      onDisplayModeChange: (mode) => this.setDisplayMode(mode),
      onRetryFailed: () => this.retryFailed(),
      onStop: () => this.stop(),
      // 区分用户手动纠正的语种和轨道自带的提示；混排点词只对后者做自动识别。
      onWord: (selection, area) => {
        // 松开时播放器可能已跳到下一句，以真正被点击的字幕为准，云端结果不进本机原句缓存。
        if (video.seeking) return
        const localTranslation = config.provider === 'native' && selection.sentence && selection.word !== selection.sentence
          ? this.overlay?.captionTranslation(selection.sentence) : undefined
        this.onWord({ ...selection, sourceOverride: config.sourceOverride, localTranslation }, area, config.targetLang)
      },
    })
    this.overlay.setMeta(
      PROVIDER_LABELS[config.provider],
      config.displayMode,
    )

    video.addEventListener('timeupdate', this.handleTimeUpdate)
    video.addEventListener('seeking', this.handleSeeking)
    video.addEventListener('seeked', this.refreshDisplay)
    matched.track.addEventListener('cuechange', this.refreshDisplay)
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
    this.refreshDisplay()
  }

  stop(): void {
    this.abortInflight()
    if (this.video) {
      this.video.removeEventListener('timeupdate', this.handleTimeUpdate)
      this.video.removeEventListener('seeking', this.handleSeeking)
      this.video.removeEventListener('seeked', this.refreshDisplay)
      this.video.removeEventListener('emptied', this.handleVideoChanged)
      this.video.removeEventListener('ended', this.handleVideoChanged)
      this.video.textTracks.removeEventListener('change', this.handleTrackChange)
      this.video.textTracks.removeEventListener('removetrack', this.handleTrackChange)
    }
    if (this.track) {
      this.track.removeEventListener('cuechange', this.refreshDisplay)
      // 准确恢复原播放器字幕模式，包括原本为 disabled 的情况
      this.track.mode = this.previousTrackMode
    }
    if (this.overlay) {
      this.overlay.destroy()
      this.overlay = null
      // 不把旧视频的查词卡和在途查词留给下一个播放器。
      this.onSessionEnd()
    }
    this.video = null
    this.track = null
    this.session = null
    this.cues = undefined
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
    // 切回原字幕或结束会话时，即使没有在途批次也要释放空闲实例。
    this.nativeSlot.clear()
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
      this.track.removeEventListener('cuechange', this.refreshDisplay)
      this.track = null
      this.stop()
    }
  }

  private handleSeeking = (): void => {
    // 快进/拖动立即丢弃旧显示，防止上一句译文贴给下一句
    this.overlay?.clearCues()
  }

  /** 按字幕边界和拖动落点更新显示，包括暂停下的跳转；不在这些事件中请求翻译。 */
  private refreshDisplay = (): void => {
    if (!this.video || this.video.seeking || !this.session) return
    const now = this.video.currentTime
    if (now >= this.session.windowEnd) return this.stop()
    if (this.cues) this.overlay?.renderCues(this.cues.visible(now, this.translated))
  }

  private handleTimeUpdate = (): void => {
    if (!this.video || !this.session || !this.track) return
    const now = this.video.currentTime

    // 轨道可能在开启后才加载；首批就绪后不再重复扫描。
    this.cues?.loadInitial()

    // 授权时段外只显示原字幕，结束时由 refreshDisplay 恢复播放器原轨。
    this.refreshDisplay()
    if (!this.session || now < this.session.windowStart) return

    // 暂停、仅原字幕模式或已有在途批次时不派发新请求
    if (this.video.paused || this.video.seeking || this.session.displayMode === 'original' ||
        this.inflightRequestId || this.failedIndices.size) {
      return
    }

    void this.dispatchNextBatch(now)
  }

  private async dispatchNextBatch(currentTime: number, retry = false): Promise<void> {
    if (!this.session || currentTime < this.session.windowStart || currentTime >= this.session.windowEnd) return
    const horizon = Math.min(this.session.windowEnd, currentTime + LOOKAHEAD_SECONDS)
    if (!this.cues) return
    if (!this.video?.isConnected || this.video.ownerDocument !== document) return this.stop()
    const pending = this.cues.pending(currentTime, horizon, BATCH_SIZE, this.requestedIndices,
      retry ? this.failedIndices : undefined)
    if (retry) {
      // 一次只会有一批失败。用户手动重试时移除已经被播放器撤回的条目，不发旧原文。
      const present = new Set(pending.map(cue => cue.index))
      for (const index of this.failedIndices) {
        if (!present.has(index)) this.failedIndices.delete(index)
      }
      if (!pending.length) this.overlay?.setFailedCount(0)
    }
    if (!pending.length) return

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
      }, this.nativeSlot)
      : (await chrome.runtime.sendMessage({ type: 'px:subtitle-batch', payload })
        .catch(() => null)) as SubtitleBatchWorkerResponse | null

    if (!this.session || this.session.sessionId !== sessionId || this.inflightRequestId !== requestId) return
    this.inflightRequestId = null
    this.nativeRequest = null
    this.activeBatch = []
    // 批内异常会携带部分成功结果返回。保留这些译文，但补译时重新创建翻译器。
    if (nativeRequest && (!response?.ok || response.data.missingIndices.length)) this.nativeSlot.clear()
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
      this.refreshDisplay()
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
