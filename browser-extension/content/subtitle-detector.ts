import { languageLabel } from '../shared/languages.js'
import type {
  ActiveSubtitleSession,
  SubtitleCueInput,
  SubtitleTrackInfo,
  SubtitleVideoSource,
  VideoSubtitleProbe,
} from '../shared/types.js'

const videoIdMap = new WeakMap<HTMLVideoElement, string>()
const trackIds = new WeakMap<TextTrack, string>()

export function getVideoId(video: HTMLVideoElement): string {
  let id = videoIdMap.get(video)
  if (!id) {
    id = crypto.randomUUID()
    videoIdMap.set(video, id)
    // 同一播放器重新加载媒体后，旧面板不能把原先确认的范围套给新视频。
    video.addEventListener('emptied', () => videoIdMap.delete(video), { once: true })
  }
  return id
}

function isAutoTrack(track: TextTrack): boolean {
  const label = (track.label || '').toLowerCase()
  return (
    label.includes('auto') ||
    label.includes('自动') ||
    label.includes('asr') ||
    label.includes('generated')
  )
}

function formatTrackLabel(track: TextTrack, isAuto: boolean): string {
  const lang = track.language ? languageLabel(track.language) : ''
  const base = track.label?.trim() || lang || '默认字幕'
  const suffix = isAuto ? '自动字幕' : '人工字幕'
  if (base.includes('字幕')) return base
  return `${base} · ${suffix}`
}

/** 检测和启动使用相同的可见性判断；剪掉视口与滚动容器外的区域，保留现有最小播放器尺寸。 */
function visibleArea(video: HTMLVideoElement): { area: number; position: string } | null {
  const full = document.fullscreenElement
  if (full && (full === video || !full.contains(video))) return null
  const rect = video.getBoundingClientRect()
  if (rect.width < 160 || rect.height < 90) return null
  let left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right)
  let top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom)
  if (right <= left || bottom <= top) return null
  for (let el: HTMLElement | null = video; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    if (style.visibility !== 'visible' || style.opacity === '0' || style.contentVisibility === 'hidden') return null
    if (el === video || el === document.scrollingElement || style.display === 'contents' ||
        (style.overflowX === 'visible' && style.overflowY === 'visible')) continue
    const bounds = el.getBoundingClientRect()
    if (style.overflowX !== 'visible') {
      left = Math.max(left, bounds.left)
      right = Math.min(right, bounds.right)
    }
    if (style.overflowY !== 'visible') {
      top = Math.max(top, bounds.top)
      bottom = Math.min(bottom, bounds.bottom)
    }
    if (right <= left || bottom <= top) return null
  }
  const x = (left + right) / (2 * innerWidth)
  const y = (top + bottom) / (2 * innerHeight)
  const position = x < 1 / 3 ? '左侧' : x > 2 / 3 ? '右侧' : y < 1 / 3 ? '上方' : y > 2 / 3 ? '下方' : '中间'
  return { area: (right - left) * (bottom - top), position }
}

/** 仅启动原先选中的可见视频，不在失效时回退到页面上的其他视频。 */
export function findVideoById(videoId: string): HTMLVideoElement | null {
  const video = Array.from(document.querySelectorAll('video')).find(v => videoIdMap.get(v) === videoId)
  return video && visibleArea(video) ? video : null
}

export function listReadableTracks(video: HTMLVideoElement): Array<{
  info: SubtitleTrackInfo
  track: TextTrack
}> {
  const results: Array<{ info: SubtitleTrackInfo; track: TextTrack }> = []
  const tracks = Array.from(video.textTracks)
  tracks.forEach(track => {
    if (track.kind !== 'subtitles' && track.kind !== 'captions') return
    const auto = isAutoTrack(track)
    const cueCount = track.cues ? track.cues.length : 0
    // 轨道增删会改变数组下标，选中时绑定对象本身。
    if (!trackIds.has(track)) trackIds.set(track, crypto.randomUUID())
    results.push({
      track,
      info: {
        trackId: trackIds.get(track)!,
        label: formatTrackLabel(track, auto),
        language: track.language || 'auto',
        kind: track.kind,
        isAuto: auto,
        cueCount,
      },
    })
  })
  // 优先人工字幕，再按已有字幕条数排序
  results.sort((a, b) => {
    if (a.info.isAuto !== b.info.isAuto) return a.info.isAuto ? 1 : -1
    return b.info.cueCount - a.info.cueCount
  })
  return results
}

/** 有字幕的可见视频优先，再按是否正在播放和实际可见面积排序。单视频保持原有入口。 */
export function probePageVideo(activeSession?: ActiveSubtitleSession): VideoSubtitleProbe {
  const candidates: Array<{ source: SubtitleVideoSource; area: number }> = []
  for (const video of document.querySelectorAll('video')) {
    const bounds = visibleArea(video)
    if (!bounds) continue
    candidates.push({ area: bounds.area, source: {
      videoId: getVideoId(video), position: bounds.position, playing: !video.paused && !video.ended,
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      tracks: listReadableTracks(video).map(item => item.info),
    } })
  }
  candidates.sort((a, b) => Number(b.source.playing) - Number(a.source.playing) || b.area - a.area)
  const sources = candidates.map(item => item.source).filter(item => item.tracks.length)
  const primary = sources[0] ?? candidates[0]?.source
  return {
    hasVideo: !!primary, videoId: primary?.videoId ?? '',
    currentTime: primary?.currentTime ?? 0, duration: primary?.duration ?? 0,
    tracks: primary?.tracks ?? [], activeSession,
    ...(sources.length > 1 ? { sources } : {}),
  }
}

interface WindowCue extends SubtitleCueInput {
  ref: TextTrackCue
}

/** 轨道插入、删除或修订条目会改变数组下标。仅在本次确认时段内按时间和正文复用编号。 */
export class SubtitleCueWindow {
  private readonly entries = new Map<string, WindowCue>()
  private readonly localEntries = new WeakMap<TextTrackCue, WindowCue>()
  private readonly parsed = new WeakMap<TextTrackCue, { raw: string; text: string }>()
  private nextIndex = 0
  private examinedCount = -1

  constructor(
    private readonly track: TextTrack,
    private readonly start: number,
    private readonly end: number,
    private readonly local: boolean,
  ) {}

  /** 显示、点词和派发使用同一份正文。缓存限本次字幕会话，播放器就地改字时重新解析。 */
  private cueText(ref: TextTrackCue): string {
    const cue = ref as VTTCue
    const raw = cue.text
    if (typeof raw !== 'string') return ''
    const previous = this.parsed.get(ref)
    if (previous?.raw === raw) return previous.text
    let text = raw
    if (/[<&]/.test(raw)) {
      // 只读取浏览器解析后的离线片段，不向页面挂载节点或二次解码。注音不拼进被标注的词。
      if (typeof cue.getCueAsHTML === 'function') {
        const fragment = cue.getCueAsHTML()
        for (const rubyText of fragment.querySelectorAll('rt')) rubyText.remove()
        text = fragment.textContent ?? ''
      } else {
        // 非 WebVTT 轨道仍沿用原先的文本处理。
        text = raw.replace(/<[^>]+>/g, '')
      }
    }
    text = text.replace(/\s+/g, ' ').trim()
    this.parsed.set(ref, { raw, text })
    return text
  }

  /** 首次读到非空字幕后固定远程可发送集合，不因播放中换字追加计费。 */
  loadInitial(): void {
    if (this.entries.size) return
    const cues = this.track.cues
    // 暂无范围内的字幕时，不在每次播放进度事件中重扫未变化的空档。
    if (!cues || (this.examinedCount === cues.length && !this.track.activeCues?.length)) return
    this.examinedCount = cues.length
    this.nextIndex = cues.length
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i]
      if (cue.startTime >= this.end) break
      if (cue.endTime <= this.start) continue
      const text = this.cueText(cue)
      if (text) this.match(cue, text, i)
    }
  }

  /** 原句重载复用旧译文；同一时间改字必须换编号，旧批次即使晚到也不能串句。 */
  private match(ref: TextTrackCue, text: string, initialIndex?: number): WindowCue | undefined {
    const { startTime: start, endTime: end } = ref
    const key = start + ':' + end + ':' + text
    const known = this.entries.get(key)
    if (known) {
      known.ref = ref
      // 播放器撤回改字时可能重新命中早先的正文，后续校时也要跟随恢复后的版本。
      if (this.local && this.localEntries.get(ref) !== known) this.localEntries.set(ref, known)
      return known
    }
    if (initialIndex === undefined && !this.local) return undefined
    // 本机字幕校时时沿用同一对象和正文的编号，连同在途结果一起复用。远程仍严格匹配原时间。
    const prior = this.localEntries.get(ref)
    if (prior?.ref === ref && prior.text === text) {
      this.entries.delete(prior.start + ':' + prior.end + ':' + text)
      prior.start = start
      prior.end = end
      this.entries.set(key, prior)
      return prior
    }
    const entry = { ref, start, end, text, index: initialIndex ?? this.nextIndex++ }
    if (this.local) this.localEntries.set(ref, entry)
    this.entries.set(key, entry)
    return entry
  }

  /** 只看当前播放器正在显示的句子，不反复扫描整个视频。授权时段外不登记、不套用译文。 */
  visible(now: number, translations: ReadonlyMap<number, string>): Array<{ original: string; translated?: string }> {
    const active = this.track.activeCues
    if (!active?.length) return []
    if (!this.entries.size && now >= this.start && now < this.end) this.loadInitial()
    const lines = []
    for (let i = 0; i < active.length; i++) {
      const ref = active[i]
      if (ref.startTime > now || ref.endTime <= now) continue
      const original = this.cueText(ref)
      if (!original) continue
      const entry = now >= this.start && now < this.end ? this.match(ref, original) : undefined
      lines.push({ original, translated: entry && translations.get(entry.index) })
    }
    return lines
  }

  /** 只提交仍属于本轨且未经改写的内容；重试也不发送已删除或替换的句子。 */
  pending(
    now: number, horizon: number, limit: number, requested: ReadonlySet<number>, retry?: ReadonlySet<number>,
  ): SubtitleCueInput[] {
    const batch: SubtitleCueInput[] = []
    for (const { ref, start, end, text, index } of this.entries.values()) {
      if (retry ? !retry.has(index) : requested.has(index) || end < now - 1 || start > horizon) continue
      if (ref.track !== this.track || ref.startTime !== start || ref.endTime !== end || this.cueText(ref) !== text) continue
      batch.push({ index, start, end, text })
      if (batch.length === limit) break
    }
    return batch
  }
}
