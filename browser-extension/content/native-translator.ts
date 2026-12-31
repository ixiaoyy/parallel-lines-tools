import type { SubtitleBatchWorkerResponse, TranslateWorkerResponse } from '../shared/messages.js'
import { LANGUAGE_PAIR_HINT, selectionLanguageHint, selectionTranslation } from '../shared/languages.js'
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

/** 每个词卡或字幕会话独立保留一个空闲本机实例，使用时移出，避免并发调用或串语种。 */
export class NativeTranslatorSlot {
  private slot?: { pair: LanguagePair; translator: LocalTranslator }
  private timer?: number

  /** 暂借同语种的空闲实例；换语种时先释放旧实例。 */
  take(pair: LanguagePair): LocalTranslator | undefined {
    const slot = this.slot
    if (!slot) return
    if (slot.pair.sourceLanguage !== pair.sourceLanguage || slot.pair.targetLanguage !== pair.targetLanguage) {
      this.clear()
      return
    }
    clearTimeout(this.timer)
    this.slot = undefined
    return slot.translator
  }

  /** 仅成功且未取消的翻译归还实例，30 秒无后续翻译就释放资源。 */
  release(pair: LanguagePair, translator: LocalTranslator): void {
    this.clear()
    this.slot = { pair, translator }
    this.timer = window.setTimeout(() => this.clear(), 30_000)
  }

  /** 撤销当前会话的空闲复用；在途请求由调用方的信号中止。 */
  clear(): void {
    clearTimeout(this.timer)
    this.slot?.translator.destroy()
    this.slot = undefined
  }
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
  reuse?: NativeTranslatorSlot,
  installedOnly = false,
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
      language = best && best !== 'und' ? best : selectionLanguageHint(sample, langHint)
    }
    const pair = { sourceLanguage: nativeLanguage(language), targetLanguage: nativeLanguage(target) }
    if (!pair.sourceLanguage || pair.sourceLanguage === 'auto' || pair.sourceLanguage === pair.targetLanguage) {
      throw new NativeError('language_unavailable', LANGUAGE_PAIR_HINT)
    }
    signal.throwIfAborted()
    translator = reuse?.take(pair)
    if (!translator) {
      const available = await translatorApi.availability(pair)
      signal.throwIfAborted()
      if (available === 'unavailable' || (installedOnly && available !== 'available')) throw new NativeError('language_unavailable', NATIVE_UNAVAILABLE)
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
    }
    signal.throwIfAborted()
    progress('正在翻译…')
    const value = await use(translator, language, signal)
    signal.throwIfAborted()
    if (reuse) {
      reuse.release(pair, translator)
      translator = undefined
    }
    return value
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
  reuse?: NativeTranslatorSlot,
): Promise<TranslateWorkerResponse> {
  const { requestId, text, sourceLang, targetLang, kind } = payload
  try {
    return await withNativeTranslator(sourceLang, targetLang, text, langHint, signal, progress, async (translator, source, jobSignal) => {
      const translation = selectionTranslation(text, await translator.translate(text, { signal: jobSignal }))
      if (!translation.trim()) throw new NativeError('upstream_error', NATIVE_FAILED)
      return { ok: true, data: {
        requestId, kind, sourceLang: source, targetLang, provider: 'native',
        billingLabel: NATIVE_BILLING_LABEL, translation,
        ...(kind === 'word' ? { dictionary: { word: text, senses: [{ pos: '', meaning: translation }] } } : {}),
      } }
    }, kind === 'word' ? reuse : undefined)
  } catch (error) {
    return nativeFailure(requestId, signal, error)
  }
}

/** 按原编号逐条翻译，批次中断前的结果可保留，绝不将下一句错配给上一句。 */
export async function translateNativeSubtitleBatch(
  payload: SubtitleBatchRequest, signal: AbortSignal, progress: NativeProgress, reuse: NativeTranslatorSlot,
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
      }, reuse,
    )
  } catch (error) {
    return nativeFailure(requestId, signal, error)
  }
}

/** 词卡原句仅使用已有的本机模型；不下载语言包，不走所选云引擎。 */
async function translateContext(
  text: string, source: string, target: string, signal: AbortSignal, reuse: NativeTranslatorSlot,
): Promise<string | undefined> {
  if (source === 'auto' || source === target) return
  try {
    return await withNativeTranslator(source, target, text, '', signal, () => {}, async (translator, _, job) =>
      (await translator.translate(text, { signal: job })).trim(), reuse, true)
  } catch {
    // 本机模型中断、被移除或拒绝当前语言时，仍保留原句和已经取得的释义。
    return undefined
  }
}

/** 单次选区的原句翻译，词和句分别识别语种。新词可以复用同一句，关闭或换账号即清除。 */
export class LocalWordContext {
  readonly slot = new NativeTranslatorSlot()
  private active?: AbortController
  private pair?: string
  translation?: string

  /** 只接收本机字幕的已知语言对，自动来源不明时不假设和词卡相同。 */
  seed(text: string | undefined, source: string, target: string): void {
    if (!text || !source || source === 'auto') return
    this.pair = nativeLanguage(source) + ':' + nativeLanguage(target)
    this.translation = text
  }

  /** 对新语言对只使用已就绪的本机模型；迟到的上一次回包不更新当前词卡。 */
  show(sentence: string, source: string, target: string, redraw: () => void): void {
    const pair = nativeLanguage(source) + ':' + nativeLanguage(target)
    // 当前选区只对应一条原句，换选区时由 clear 清理；已开始的同语种任务也可直接复用。
    if (this.pair === pair && (this.active || this.translation)) return
    this.abort()
    this.pair = pair
    this.translation = undefined
    const request = this.active = new AbortController()
    void translateContext(sentence, source, target, request.signal, this.slot).then(value => {
      if (request !== this.active) return
      this.active = undefined
      if (value) {
        this.translation = value
        redraw()
      }
    })
  }

  /** 手动停止或更改语言时中断未完成的原句任务，不清掉已有结果。 */
  abort(): void {
    this.active?.abort()
    this.active = undefined
  }

  /** 新选区不能沿用上一次的原句或空闲翻译器。 */
  clear(): void {
    this.abort()
    this.slot.clear()
    this.translation = this.pair = undefined
  }
}
