import { languageLabel } from '../shared/languages.js'
import type {
  ActiveSubtitleSession,
  SubtitleCueInput,
  SubtitleTrackInfo,
  VideoSubtitleProbe,
} from '../shared/types.js'

const videoIdMap = new WeakMap<HTMLVideoElement, string>()
const trackIds = new WeakMap<TextTrack, string>()

export function getVideoId(video: HTMLVideoElement): string {
  let id = videoIdMap.get(video)
  if (!id) {
    id = crypto.randomUUID()
    videoIdMap.set(video, id)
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

/** 查找当前页面最主要的可播放视频元素（优先正在播放或可视面积最大的视频）。 */
export function findPrimaryVideo(): HTMLVideoElement | null {
  const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
    const rect = v.getBoundingClientRect()
    return rect.width >= 160 && rect.height >= 90
  })
  if (videos.length === 0) return null
  videos.sort((a, b) => {
    const aPlaying = !a.paused && !a.ended ? 1 : 0
    const bPlaying = !b.paused && !b.ended ? 1 : 0
    if (aPlaying !== bPlaying) return bPlaying - aPlaying
    const aArea = a.getBoundingClientRect().width * a.getBoundingClientRect().height
    const bArea = b.getBoundingClientRect().width * b.getBoundingClientRect().height
    return bArea - aArea
  })
  return videos[0]
}

export function findVideoById(videoId: string): HTMLVideoElement | null {
  const videos = Array.from(document.querySelectorAll('video'))
  return videos.find((v) => getVideoId(v) === videoId) ?? null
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

export function probePageVideo(activeSession?: ActiveSubtitleSession): VideoSubtitleProbe {
  const video = findPrimaryVideo()
  if (!video || document.fullscreenElement === video) {
    return {
      hasVideo: false,
      videoId: '',
      currentTime: 0,
      duration: 0,
      tracks: [],
      activeSession,
    }
  }
  const readable = listReadableTracks(video)
  return {
    hasVideo: true,
    videoId: getVideoId(video),
    currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    tracks: readable.map((item) => item.info),
    activeSession,
  }
}

/** 仅读取获准时间段 [windowStart, windowEnd] 内的字幕文字与相对顺序。 */
export function readCuesInWindow(
  track: TextTrack,
  windowStart: number,
  windowEnd: number,
): SubtitleCueInput[] {
  const cues = track.cues
  if (!cues) return []
  const list: SubtitleCueInput[] = []
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i] as VTTCue
    if (typeof cue.startTime !== 'number' || typeof cue.endTime !== 'number') continue
    if (cue.endTime <= windowStart || cue.startTime >= windowEnd) continue
    const rawText = typeof cue.text === 'string' ? cue.text : ''
    const clean = rawText
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!clean) continue
    list.push({
      index: i,
      start: cue.startTime,
      end: cue.endTime,
      text: clean,
    })
  }
  return list
}
