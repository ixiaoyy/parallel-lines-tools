export type ProviderMode = 'native' | 'platform' | 'byok'
export const CLOUD_ENGINES = [
  'indextranslate', 'libretranslate', 'google', 'microsoft', 'rapidapi', 'baidu', 'aliyun', 'youdao',
] as const
export type CloudEngine = typeof CLOUD_ENGINES[number]
export type ComparisonEngine = ProviderMode | CloudEngine
export type ThemePreference = 'auto' | 'light' | 'dark'
export type LookupKind = 'translate' | 'word'
export type SubtitleDisplayMode = 'bilingual' | 'translated' | 'original'

export interface LanguageOption {
  code: string
  label: string
  shortLabel: string
}

export interface ByokSettings {
  baseUrl: string
  model: string
}

export interface ByokRuntimeConfig extends ByokSettings {
  hasKey: boolean
  host: string
  boundOrigin: string
}

export interface PlatformAccount {
  sub: string
  authScope?: string
  displayName: string
  defaultModel: string
  expiresAt: number
}

export interface TranslateSettings {
  /** 常规云引擎只作为单次文本的默认值，不改变字幕批处理协议。 */
  cloudEngine?: CloudEngine
  sourceLang: string
  byokRevision?: string
  provider: ProviderMode
  targetLang: string
  theme: ThemePreference
  byok: ByokSettings
}

export interface EnabledSitesMap {
  [origin: string]: {
    enabled: boolean
    host: string
    updatedAt: number
  }
}

export interface TranslateRequestPayload {
  requestId: string
  text: string
  kind: LookupKind
  sourceLang: string
  targetLang: string
  provider: ProviderMode
  /** 自有 API 仅在手动指定或混合语种词卡有明确标记时使用来源语种，不把短词猜测加进指令。 */
  explicitSource?: boolean
  authScope?: string
  billingContext: string
}

export interface DictionarySense {
  pos: string
  meaning: string
}

export interface DictionaryExample {
  phrase: string
  translation: string
}

export interface DictionaryResult {
  word: string
  phonetic?: string
  senses: DictionarySense[]
  example?: DictionaryExample
}

export interface TranslateSuccessPayload {
  requestId: string
  kind: LookupKind
  sourceLang: string
  targetLang: string
  provider: ProviderMode | CloudEngine
  billingLabel: string
  translation: string
  dictionary?: DictionaryResult
}

/** 浮窗切换仅影响当前选区，不改变默认服务和字幕设置。 */
export type CloudTranslatePayload =
  Pick<TranslateRequestPayload, 'requestId' | 'text' | 'sourceLang' | 'targetLang' | 'billingContext'> & {
    engine: CloudEngine
    sourceHint?: string
    cloudAuthScope?: string
  }

export interface TranslateErrorPayload {
  requestId: string
  code:
    | 'aborted'
    | 'auth_required'
    | 'byok_incomplete'
    | 'byok_permission_missing'
    | 'quota_insufficient'
    | 'rate_limited'
    | 'too_long'
    | 'network_error'
    | 'upstream_error'
    | 'language_unavailable'
    | 'native_download_needed'
    | 'settlement_unknown'
  message: string
}

export interface VocabItem {
  id: string
  identityScope: string
  word: string
  normalizedWord: string
  phonetic?: string
  senses: DictionarySense[]
  example?: DictionaryExample
  sourceSentence?: string
  /** 本机原句中所选词的 UTF-16 位置；旧词条可缺失，0 表示句首。 */
  wordOffset?: number
  sourceLang: string
  targetLang: string
  savedAt: number
}

export interface SubtitleTrackInfo {
  trackId: string
  label: string
  language: string
  kind: 'subtitles' | 'captions'
  isAuto: boolean
  cueCount: number
}

/** 只传播放位置和可用轨道等选源信息，不采集视频地址、标题或字幕正文。 */
export interface SubtitleVideoSource {
  videoId: string
  currentTime: number
  duration: number
  tracks: SubtitleTrackInfo[]
  position: string
  playing: boolean
}

export interface VideoSubtitleProbe extends Omit<SubtitleVideoSource, 'position' | 'playing'> {
  hasVideo: boolean
  sources?: SubtitleVideoSource[]
  activeSession?: ActiveSubtitleSession
}

export interface SubtitleSessionConfig {
  billingContext: string
  videoId: string
  trackId: string
  trackLabel: string
  sourceLang: string
  sourceOverride?: string
  targetLang: string
  displayMode: SubtitleDisplayMode
  windowStart: number
  windowEnd: number
  provider: ProviderMode
  billingLabel: string
}

export interface ActiveSubtitleSession extends SubtitleSessionConfig {
  sessionId: string
  startedAt: number
  translatedCount: number
}

export interface SubtitleCueInput {
  index: number
  start: number
  end: number
  text: string
}

export interface SubtitleBatchRequest {
  billingContext: string
  requestId: string
  sessionId: string
  sourceLang: string
  targetLang: string
  provider: ProviderMode
  cues: Array<{ index: number; text: string }>
}

export interface SubtitleBatchResult {
  requestId: string
  sessionId: string
  items: Array<{ index: number; translation: string }>
  missingIndices: number[]
}

export interface SiteRuntimeState {
  selectionEngine: ComparisonEngine
  sourceLang: string
  contexts: Record<ProviderMode, string>
  billingContext: string
  origin: string
  host: string
  siteEnabled: boolean
  hasPermission: boolean
  provider: ProviderMode
  targetLang: string
  theme: ThemePreference
  billingLabel: string
  providerReady: boolean
  account: PlatformAccount | null
  byok: ByokRuntimeConfig
  identityScope: string | null
}
