import type {
  ActiveSubtitleSession,
  ProviderMode,
  CloudTranslatePayload,
  SiteRuntimeState,
  SubtitleBatchRequest,
  SubtitleBatchResult,
  SubtitleDisplayMode,
  SubtitleSessionConfig,
  TranslateErrorPayload,
  TranslateRequestPayload,
  TranslateSettings,
  TranslateSuccessPayload,
  VideoSubtitleProbe,
  VocabItem,
} from './types.js'
import type { ScreenshotRect, ScreenshotViewport } from './screenshot.js'

export type WorkerMessage =
  | { type: 'px:get-site-state'; origin: string; host: string }
  | { type: 'px:toggle-site'; origin: string; host: string; enabled: boolean; tabId?: number }
  | { type: 'px:save-settings'; settings: Partial<TranslateSettings>; apiKey?: string; clearApiKey?: boolean }
  | { type: 'px:platform-login'; ocrId?: string }
  | { type: 'px:platform-logout' }
  | { type: 'px:translate'; ocrId?: string; payload: TranslateRequestPayload }
  | { type: 'px:cloud-engines'; ocrId?: string }
  | { type: 'px:cloud-translate'; ocrId?: string; payload: CloudTranslatePayload }
  | { type: 'px:abort-request'; requestId: string }
  | { type: 'px:screenshot-start'; tabId: number; origin: string; preferChinese?: boolean }
  | { type: 'px:screenshot-capture'; id: string; rect: ScreenshotRect; viewport: ScreenshotViewport }
  | { type: 'px:screenshot-cancel'; id: string }
  | { type: 'px:subtitle-batch'; payload: SubtitleBatchRequest }
  | { type: 'px:vocab-list'; provider: ProviderMode }
  | { type: 'px:vocab-check'; ocrId?: string; provider: ProviderMode; billingContext: string; word: string; sourceLang: string; targetLang: string }
  | { type: 'px:vocab-save'; ocrId?: string; provider: ProviderMode; billingContext: string; item: Omit<VocabItem, 'id' | 'normalizedWord' | 'savedAt' | 'identityScope'> }
  | { type: 'px:vocab-remove'; ocrId?: string; provider: ProviderMode; billingContext: string; id: string }
  | { type: 'px:vocab-restore'; provider: ProviderMode; item: VocabItem }

export type ContentMessage =
  | { type: 'px:state-updated'; state: SiteRuntimeState }
  | { type: 'px:vocab-changed' }
  | { type: 'px:probe-video' }
  | { type: 'px:start-subtitle'; config: SubtitleSessionConfig }
  | { type: 'px:set-subtitle-display'; mode: SubtitleDisplayMode }
  | { type: 'px:stop-subtitle' }
  | { type: 'px:screenshot-select'; id: string }
  | { type: 'px:screenshot-viewport'; id: string }
  | { type: 'px:screenshot-reading'; id: string }

export type TranslateWorkerResponse =
  | { ok: true; data: TranslateSuccessPayload }
  | { ok: false; error: TranslateErrorPayload }

export type SubtitleBatchWorkerResponse =
  | { ok: true; data: SubtitleBatchResult }
  | { ok: false; error: TranslateErrorPayload }

export type ContentProbeResponse = {
  ok: true
  probe: VideoSubtitleProbe
}

export type ContentSessionResponse = {
  ok: boolean
  session?: ActiveSubtitleSession
  error?: string
}

export function extractByokHost(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl.trim())
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback(parsed.hostname))) return ''
    return parsed.host
  } catch {
    return ''
  }
}

export function normalizeByokOriginPattern(baseUrl: string): string | null {
  try {
    const parsed = new URL(baseUrl.trim())
    if (!extractByokHost(baseUrl) || parsed.username || parsed.password || parsed.search || parsed.hash) return null
    return `${parsed.origin}/*`
  } catch {
    return null
  }
}

function isLoopback(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]'
}
