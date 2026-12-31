import { LANGUAGE_PAIR_HINT, selectionLanguageHint, TARGET_LANGUAGES, utf8ByteLength } from '../shared/languages.js'
import type { TranslateWorkerResponse } from '../shared/messages.js'
import {
  CLOUD_TRANSLATE_UNAVAILABLE, INDEX_BILLING_LABEL, isCloudEngine, PLATFORM_RELOGIN_LABEL,
  PROVIDER_LABELS, usesProjectTranslationKey,
} from '../shared/providers.js'
import { getPlatformOrigin } from '../shared/storage.js'
import type { CloudEngine, CloudTranslatePayload } from '../shared/types.js'

const PATH = '/api/v1/cloud-translate'
const languages = new Set(TARGET_LANGUAGES.map(({ code }) => code))

/** 仅将可靠或页面已标注的语种映射到本入口支持的枚举，不请求远程检测。 */
function normalizeSource(code: string | undefined): string {
  const [language, region] = (code || '').toLowerCase().split('-')
  if (language === 'zh') return ['tw', 'hk', 'mo', 'hant'].includes(region) ? 'zh-TW' : 'zh-CN'
  return languages.has(language) ? language : ''
}

// 只在后台内存短暂复用同一主站的公开列表；不缓存选区、账号、失败或翻译结果。
let catalog: { origin: string; expires: number; engines: CloudEngine[] } | undefined
const pending = new Map<string, Promise<CloudEngine[] | null>>()

/** 主面板与多张浮窗并发查询时共享同一请求，主站始终负责实际调用权限。 */
export async function listCloudEngines(): Promise<CloudEngine[] | null> {
  const origin = await getPlatformOrigin()
  if (catalog?.origin === origin && catalog.expires > Date.now()) return catalog.engines
  const existing = pending.get(origin)
  if (existing) return existing
  const request = fetchCatalog(origin).finally(() => pending.delete(origin))
  pending.set(origin, request)
  return request
}

async function fetchCatalog(origin: string): Promise<CloudEngine[] | null> {
  const response = await fetch(origin + PATH + '/providers', {
    credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(2500),
  }).catch(() => null)
  if (!response?.ok) return null
  const data: unknown = await response.json().catch(() => null)
  if (!Array.isArray(data)) return null
  const engines = [...new Set(data.filter(isCloudEngine))]
  // 只有服务端明确返回空数组才代表没有启用的引擎。连接失败和异常响应可手动刷新。
  if (data.length && !engines.length) return null
  catalog = { origin, expires: Date.now() + 30_000, engines }
  return engines
}

/** 只发送显式提交的文本和语种，用后台请求连到配有厂商凭据的服务端。 */
export async function runCloudTranslation(
  payload: CloudTranslatePayload, signal: AbortSignal, token?: string,
): Promise<TranslateWorkerResponse> {
  const { requestId, engine, text, sourceLang, targetLang } = payload
  const unavailable = {
    ok: false, error: { requestId, code: 'upstream_error', message: CLOUD_TRANSLATE_UNAVAILABLE },
  } as const
  if (!isCloudEngine(engine) || !text.trim() || !languages.has(targetLang) ||
      (sourceLang !== 'auto' && !languages.has(sourceLang))) return unavailable
  const keyBacked = usesProjectTranslationKey(engine)
  const needsLogin = {
    ok: false, error: { requestId, code: 'auth_required', message: PLATFORM_RELOGIN_LABEL },
  } as const
  if (keyBacked && !token) return needsLogin
  if (utf8ByteLength(text) > 8 * 1024) {
    return { ok: false, error: { requestId, code: 'too_long', message: '请求超过大小上限。' } }
  }
  // 与 AI 登录共用固定主站 HTTPS 来源；本机联调仍只接受现有回环覆盖项。
  const origin = await getPlatformOrigin()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) cancel()
  const timer = setTimeout(cancel, 12_000)
  try {
    let source = sourceLang
    if (engine === 'rapidapi' && source === 'auto') {
      const detected = await chrome.i18n.detectLanguage(text.slice(0, 1024))
      source = normalizeSource(detected.isReliable ? detected.languages[0]?.language : undefined) ||
        normalizeSource(selectionLanguageHint(text, payload.sourceHint))
    }
    if (engine === 'rapidapi' && (!source || source === targetLang)) {
      return { ok: false, error: { requestId, code: 'language_unavailable', message: LANGUAGE_PAIR_HINT } }
    }
    const response = await fetch(origin + PATH, {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
      // 普通免密引擎不附带会话；登录用户的扩展凭据只发给受控主站地址。
      headers: keyBacked && token
        ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
        : { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ engine, text, source_lang: source, target_lang: targetLang }),
    })
    if (keyBacked && (response.status === 401 || response.status === 403)) return needsLogin
    if (response.status === 413) {
      return { ok: false, error: { requestId, code: 'too_long', message: '请求超过大小上限。' } }
    }
    if (!response.ok) return unavailable
    const data = await response.json() as { translation?: unknown; source_lang?: unknown }
    if (typeof data?.translation !== 'string' || !data.translation.trim()) return unavailable
    return { ok: true, data: {
      requestId, provider: engine, kind: 'translate', translation: data.translation,
      sourceLang: typeof data.source_lang === 'string' ? data.source_lang : source,
      targetLang, billingLabel: engine === 'indextranslate' ? INDEX_BILLING_LABEL : PROVIDER_LABELS[engine],
    } }
  } catch {
    return signal.aborted
      ? { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
      : unavailable
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}
