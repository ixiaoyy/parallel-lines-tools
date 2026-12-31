import type { SubtitleBatchWorkerResponse, TranslateWorkerResponse } from '../shared/messages.js'
import { LANGUAGE_PAIR_HINT } from '../shared/languages.js'
import { NATIVE_BILLING_LABEL } from '../shared/providers.js'
import type { SubtitleBatchRequest, TranslateErrorPayload, TranslateRequestPayload } from '../shared/types.js'

const NATIVE_UNAVAILABLE = '当前浏览器不支持这组语言，请更换语言或翻译服务。'
const NATIVE_FAILED = '本机翻译未完成，请重试或更换翻译服务。'

type LanguagePair = { sourceLanguage: string; targetLanguage: string }
interface LocalTranslator {
  translate(text: string, options: { signal: AbortSignal }): Promise<string>
  destroy(): void
}
interface BrowserTranslator {
  availability(pair: LanguagePair): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
  create(options: LanguagePair & {
    signal: AbortSignal
    monitor: (target: EventTarget) => void
  }): Promise<LocalTranslator>
}
type NativeProgress = (message: string) => void

class NativeError extends Error {
  constructor(readonly code: TranslateErrorPayload['code'], message: string) { super(message) }
}

function nativeLanguage(code: string): string {
  const parts = code.toLowerCase().split('-')
  if (parts[0] === 'zh') {
    return ['tw', 'hk', 'mo', 'hant'].includes(parts[1]) ? 'zh-Hant' : 'zh'
  }
  return parts[0]
}

/** 模型下载与翻译都由浏览器负责；不将原文、网页地址或密钥发到网络。 */
async function withNativeTranslator<T>(
  source: string,
  target: string,
  sample: string,
  langHint: string,
  caller: AbortSignal,
  progress: NativeProgress,
  use: (translator: LocalTranslator, source: string, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const translatorApi = (globalThis as typeof globalThis & { Translator?: BrowserTranslator }).Translator
  if (!translatorApi) throw new NativeError('language_unavailable', NATIVE_UNAVAILABLE)
  const controller = new AbortController()
  const abort = () => controller.abort()
  caller.addEventListener('abort', abort, { once: true })
  if (caller.aborted) abort()
  // 首次下载可以比普通翻译慢；取消和超时都不能留下在途任务或继续更新界面。
  const timer = window.setTimeout(abort, 180_000)
  const signal = controller.signal
  let translator: LocalTranslator | undefined
  try {
    signal.throwIfAborted()
    let language = source
    if (!language || language === 'auto') {
      const detected = await chrome.i18n.detectLanguage(sample.slice(0, 1024))
      const best = detected.isReliable ? detected.languages[0]?.language : undefined
      language = best && best !== 'und' ? best : langHint
    }
    const pair = { sourceLanguage: nativeLanguage(language), targetLanguage: nativeLanguage(target) }
    if (!pair.sourceLanguage || pair.sourceLanguage === 'auto' || pair.sourceLanguage === pair.targetLanguage) {
      throw new NativeError('language_unavailable', LANGUAGE_PAIR_HINT)
    }
    signal.throwIfAborted()
    const available = await translatorApi.availability(pair)
    signal.throwIfAborted()
    if (available === 'unavailable') throw new NativeError('language_unavailable', NATIVE_UNAVAILABLE)
    if (available === 'downloadable' && !navigator.userActivation?.isActive) {
      throw new NativeError('native_download_needed', '首次使用需下载语言包。')
    }
    if (available !== 'available') progress('正在准备语言包…')
    translator = await translatorApi.create({
      ...pair, signal,
      monitor(target) {
        target.addEventListener('downloadprogress', (event) => {
          if (signal.aborted) return
          const { loaded, total } = event as ProgressEvent
          if (total > 0 && loaded < total) progress(`正在下载语言包 · ${Math.round(loaded / total * 100)}%`)
        })
      },
    })
    signal.throwIfAborted()
    progress('正在翻译…')
    return await use(translator, language, signal)
  } finally {
    clearTimeout(timer)
    caller.removeEventListener('abort', abort)
    translator?.destroy()
  }
}

function nativeFailure(requestId: string, signal: AbortSignal, error: unknown): { ok: false; error: TranslateErrorPayload } {
  if (signal.aborted) return { ok: false, error: { requestId, code: 'aborted', message: '' } }
  if (error instanceof NativeError) return { ok: false, error: { requestId, code: error.code, message: error.message } }
  if (error instanceof DOMException && error.name === 'NotSupportedError') {
    return { ok: false, error: { requestId, code: 'language_unavailable', message: NATIVE_UNAVAILABLE } }
  }
  if (error instanceof DOMException && error.name === 'NotAllowedError' && !navigator.userActivation?.isActive) {
    return { ok: false, error: { requestId, code: 'native_download_needed', message: '首次使用需下载语言包。' } }
  }
  return { ok: false, error: { requestId, code: 'upstream_error', message: NATIVE_FAILED } }
}

/** 短词只返回本机译义，不伪造音标、词性和例句。 */
export async function translateNativeSelection(
  payload: TranslateRequestPayload, langHint: string, signal: AbortSignal, progress: NativeProgress,
): Promise<TranslateWorkerResponse> {
  const { requestId, text, sourceLang, targetLang, kind } = payload
  try {
    return await withNativeTranslator(sourceLang, targetLang, text, langHint, signal, progress, async (translator, source, jobSignal) => {
      const translation = (await translator.translate(text, { signal: jobSignal })).trim()
      if (!translation) throw new NativeError('upstream_error', NATIVE_FAILED)
      return { ok: true, data: {
        requestId, kind, sourceLang: source, targetLang, provider: 'native',
        billingLabel: NATIVE_BILLING_LABEL, translation,
        ...(kind === 'word' ? { dictionary: { word: text, senses: [{ pos: '', meaning: translation }] } } : {}),
      } }
    })
  } catch (error) {
    return nativeFailure(requestId, signal, error)
  }
}

/** 按原编号逐条翻译，批次中断前的结果可保留，绝不将下一句错配给上一句。 */
export async function translateNativeSubtitleBatch(
  payload: SubtitleBatchRequest, signal: AbortSignal, progress: NativeProgress,
): Promise<SubtitleBatchWorkerResponse> {
  const { requestId, sessionId, sourceLang, targetLang, cues } = payload
  try {
    return await withNativeTranslator(
      sourceLang, targetLang, cues.map((cue) => cue.text).join(' '), '', signal, progress,
      async (translator, _source, jobSignal) => {
        const items: Array<{ index: number; translation: string }> = []
        const missingIndices: number[] = []
        for (const [offset, cue] of cues.entries()) {
          let translation = ''
          if (!jobSignal.aborted) {
            try {
              translation = (await translator.translate(cue.text, { signal: jobSignal })).trim()
            } catch {
              // 任一条失败后停发本批剩余条目，避免对不可用的引擎连续提交。
              missingIndices.push(...cues.slice(offset).map(({ index }) => index))
              break
            }
          }
          if (translation) items.push({ index: cue.index, translation })
          else missingIndices.push(cue.index)
        }
        return { ok: true, data: { requestId, sessionId, items, missingIndices } }
      },
    )
  } catch (error) {
    return nativeFailure(requestId, signal, error)
  }
}
