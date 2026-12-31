import { MAX_DOM_SELECTION_BYTES, detectSourceLanguage, languageLabel, utf8ByteLength } from '../shared/languages.js'
import { lookupKey, SentenceLookup } from './word-lookup.js'
import { asWord, attachLanguages, status, toolbar, trigger } from './card-view.js'
import { installCardKeys, installMenuDismissal, retainCardFocus } from './card-keyboard.js'
import { protectPress } from '../shared/interaction.js'
import { FloatingPlacement, positionTrigger } from './floating-placement.js'
import { focusOcrEditor, renderOcrEditor, type EditedOcr, type OcrDraft } from './ocr-editor.js'
import type { ScreenshotRect } from '../shared/screenshot.js'
import type {
  ComparisonEngine,
  SiteRuntimeState,
  TranslateSuccessPayload,
  VocabItem,
} from '../shared/types.js'
import type { TranslateWorkerResponse } from '../shared/messages.js'
import {
  cloudAuthScope, CLOUD_TRANSLATE_UNAVAILABLE, isCloudEngine,
  PROVIDER_LABELS, usesProjectTranslationKey, vocabProvider,
} from '../shared/providers.js'
import { EngineCatalog, renderEnginePicker } from './engine-picker.js'
import { LocalWordContext, translateNativeSelection } from './native-translator.js'
import { OVERLAY_CSS } from './overlay-styles.js'
import { isPageDark, markedWordLanguage, matchesSelection, readCurrentSelection, selectionBounds, watchPendingSelection, type SelectionSnapshot } from './selection.js'
import type { SubtitleWordArea, SubtitleWordSelection } from './subtitle-words.js'
import { compareAction, control, dictionary, originalText, pendingWord, redrawCard, textTools, translationPair } from './translation-results.js'

type CardPhase = 'idle' | 'trigger' | 'loading' | 'result' | 'error' | 'ocr-edit'
type BookmarkState = Pick<VocabItem, 'id' | 'sourceSentence'>

export class TranslateOverlayController {
  readonly host: HTMLDivElement
  private readonly shadow: ShadowRoot
  private readonly layer: HTMLDivElement
  private readonly placement = new FloatingPlacement()
  private readonly afterPress: ReturnType<typeof protectPress>
  private state: SiteRuntimeState | null = null
  private unwatchSelection?: () => void
  private snapshot: SelectionSnapshot | null = null
  private phase: CardPhase = 'idle'
  private selectedTargetLang = 'zh-CN'
  private selectedSourceLang = 'auto'
  private translatedSourceChoice = 'auto'
  private lastSuccess: TranslateSuccessPayload | null = null
  private previousEngineResult: TranslateSuccessPayload | null = null
  private pinnedResult: TranslateSuccessPayload | null = null
  private selectedEngine: ComparisonEngine = 'native'
  private readonly catalog = new EngineCatalog(() => {
    if (this.phase !== 'ocr-edit') this.render()
  })
  private engineMenuOpen = false
  private loginPending = false
  private loginMessage = ''
  private readonly comparisonCache = new Map<string, TranslateSuccessPayload>()
  private errorMessage = ''
  private activeRequestId: string | null = null
  private nativeRequest: AbortController | null = null
  private serial = 0
  private langMenuOpen = false
  private showOriginal = false
  private keepOpen = false
  private readonly wordContext = new LocalWordContext()
  private readonly sentenceLookup = new SentenceLookup()
  private bookmarkTurn?: number
  private copyError = false
  private savedVocab: BookmarkState | null = null
  private subtitleArea: SubtitleWordArea | null = null
  private ocr: { id: string; draft: OcrDraft; cancel: () => void } | null = null

  constructor() {
    this.host = document.createElement('div')
    this.host.id = 'px-ai-translate-root'
    this.host.setAttribute('data-px-translate-ui', '1')
    this.shadow = this.host.attachShadow({ mode: 'closed' })

    const style = document.createElement('style')
    style.textContent = OVERLAY_CSS
    this.layer = document.createElement('div')
    this.layer.className = 'px-layer'
    this.afterPress = protectPress(this.layer)
    installCardKeys(this.layer)
    // 窗口缩放只移动现有节点，不重建用户正在编辑的 OCR 文本。
    window.addEventListener('resize', this.reposition)
    installMenuDismissal(this.host, this.layer, () => this.closeMenus())
    this.shadow.append(style, this.layer)
    document.documentElement.append(this.host)
  }

  /** 跟随滚动或换行后的选区，原文离开可见区域时关闭未固定的浮层。 */
  private readonly reposition = (): void => {
    const box = this.layer.firstElementChild
    const snap = this.snapshot
    if (!snap || !(box instanceof HTMLElement)) return
    if (snap.range && this.placement.anchored) {
      const bounds = selectionBounds(snap.range, snap.focusStart)
      if (!bounds) return this.dismiss()
      Object.assign(snap, bounds)
    }
    if (this.phase === 'trigger') positionTrigger(box, snap)
    else this.placement.place(box, snap, this.subtitleArea)
  }

  updateState(next: SiteRuntimeState): void {
    const previous = this.state
    this.state = next
    if (!next.siteEnabled && (!this.ocr || previous?.siteEnabled)) {
      this.dismiss()
      return
    }
    // 所有引擎都可临时切换。身份、API 版本改变时丢弃旧卡和缓存，避免跨账号回显。
    if (previous && (previous.billingContext !== next.billingContext ||
        previous.contexts.byok !== next.contexts.byok ||
        (previous.account && cloudAuthScope(previous.account) !== cloudAuthScope(next.account)))) {
      this.dismiss()
    } else if (previous && this.phase === 'trigger' && this.snapshot) {
      this.showTrigger(this.snapshot)
    } else if (previous && !previous.account && next.account && this.phase !== 'ocr-edit') {
      this.render()
    }
    if (this.phase === 'idle') {
      this.selectedTargetLang = next.targetLang
    }
  }

  showTrigger(snap: SelectionSnapshot): void {
    if (!this.state?.siteEnabled) return
    this.beginSelection(snap)
  }

  /** 独立截图和站点划词共用选区状态，入口各自检查权限。 */
  private beginSelection(snap: SelectionSnapshot): void {
    if (!this.state) return
    this.cancelOcr()
    this.restorePageMount()
    this.abortInflight()
    this.serial++
    this.keepOpen = false
    this.placement.reset()
    this.unwatchSelection?.()
    this.unwatchSelection = snap.range ? watchPendingSelection(snap.range, () => this.dismiss()) : undefined
    this.snapshot = snap
    if (snap.range) {
      this.placement.mountForSelection(this.host, snap.range, () => this.dismiss())
      this.placement.track(snap.range, this.reposition)
    }
    this.lastSuccess = null
    this.resetComparison()
    this.errorMessage = ''
    this.langMenuOpen = false
    this.copyError = false
    this.savedVocab = null
    this.selectedTargetLang = this.state.targetLang
    this.selectedSourceLang = this.state.sourceLang
    this.phase = 'trigger'
    this.render()
  }

  dismiss(): void {
    this.cancelOcr()
    this.abortInflight()
    this.serial++
    this.phase = 'idle'
    this.keepOpen = false
    this.placement.reset()
    this.unwatchSelection?.()
    this.unwatchSelection = undefined
    this.snapshot = null
    this.lastSuccess = null
    this.resetComparison()
    this.errorMessage = ''
    this.langMenuOpen = false
    this.copyError = false
    this.savedVocab = null
    this.layer.replaceChildren()
    this.restorePageMount()
  }

  /** 截图留在识别进程，页面浮窗只持有选框的位置和识别出的纯文本。 */
  showOcr(id: string, rect: ScreenshotRect, draft: OcrDraft, cancel: () => void): void {
    if (!this.state) return
    if (this.ocr?.id !== id) {
      this.beginSelection({
        text: '', kind: 'translate', sourceLang: 'auto', languageHint: '',
        overflow: false, anchorRect: rect, cardRect: rect,
      })
    }
    this.ocr = { id, draft, cancel }
    this.phase = 'ocr-edit'
    this.render()
  }

  private cancelOcr(): void {
    this.ocr?.cancel()
    this.ocr = null
  }

  private submitOcr(draft: EditedOcr, sourceLanguage: string, targetLanguage: string): void {
    if (!this.snapshot || !this.ocr) return
    const edited = draft.text.trim()
    if (edited !== this.snapshot.text) {
      const engine = this.selectedEngine
      this.resetComparison()
      this.selectedEngine = engine
      this.lastSuccess = null
      this.savedVocab = null
    }
    if (sourceLanguage !== this.selectedSourceLang || targetLanguage !== this.selectedTargetLang) {
      this.pinnedResult = this.previousEngineResult = null
    }
    this.selectedSourceLang = sourceLanguage
    this.selectedTargetLang = targetLanguage
    this.snapshot.text = edited
    this.snapshot.overflow = edited.length > MAX_DOM_SELECTION_BYTES || utf8ByteLength(edited) > MAX_DOM_SELECTION_BYTES
    this.snapshot.sourceLang = detectSourceLanguage(edited)
    this.snapshot.languageHint = this.snapshot.sourceLang === 'auto' ? '' : this.snapshot.sourceLang
    this.ocr.draft = draft
    void this.submitTranslation()
  }

  /** 字幕可信点击直接打开同一词卡；全屏时进同一个全屏容器才可见。 */
  openSubtitleLookup(selection: SubtitleWordSelection, area: SubtitleWordArea, targetLang: string): void {
    if (!this.state?.siteEnabled) return
    const givenLanguage = selection.language === 'auto' ? '' : selection.language
    this.showTrigger({
      text: selection.word, kind: 'word', overflow: false,
      sourceLang: detectSourceLanguage(selection.word, givenLanguage),
      languageHint: givenLanguage,
      sourceSentence: selection.sentence, wordOffset: selection.wordOffset,
      anchorRect: selection.rect, cardRect: selection.rect,
    })
    this.subtitleArea = area
    this.selectedTargetLang = targetLang
    this.selectedSourceLang = selection.sourceOverride || 'auto'
    this.wordContext.seed(selection.localTranslation, givenLanguage, targetLang)
    // 字幕点词沿用本次字幕所选服务，不使用另设的云端划词偏好。
    this.selectedEngine = this.state.provider
    const fullscreen = document.fullscreenElement
    if (fullscreen instanceof HTMLElement && !(fullscreen instanceof HTMLVideoElement)) {
      fullscreen.append(this.host)
    }
    void this.submitTranslation()
  }

  /** 全屏边界变化使旧词位置失效；重新点词，不把卡片留在已退出的容器。 */
  closeSubtitleLookup(): void {
    if (this.subtitleArea) this.dismiss()
  }

  private restorePageMount(): void {
    this.subtitleArea = null
    if (this.host.parentElement !== document.documentElement) document.documentElement.append(this.host)
  }

  isPinned(): boolean {
    return this.keepOpen && this.phase !== 'idle'
  }

  isOpen(): boolean {
    return this.phase !== 'idle'
  }

  closeMenus(): void {
    if (!this.engineMenuOpen && !this.langMenuOpen) return
    this.langMenuOpen = this.engineMenuOpen = false
    this.layer.querySelectorAll('.px-lang-menu,.px-engine-options').forEach(menu => menu.remove())
    this.layer.querySelectorAll('[aria-expanded="true"]').forEach(el => el.setAttribute('aria-expanded', 'false'))
  }

  handleEscape(): boolean {
    if (this.phase === 'idle') return false
    if (this.langMenuOpen || this.engineMenuOpen) {
      const owner = this.layer.querySelector<HTMLElement>('[aria-expanded="true"]')
      const inside = this.shadow.activeElement?.closest('.px-engine-options,.px-lang-menu')
      this.closeMenus()
      if (inside) owner?.focus({ preventScroll: true })
      return true
    }
    this.dismiss()
    return true
  }

  containsEventTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof Node)) return false
    return target === this.host || this.host.contains(target) || this.shadow.contains(target)
  }

  /** 只中断当前词或选区的提交，同一句内换词、对比引擎时不重启本机原句任务。 */
  private abortInflight(): void {
    if (!this.activeRequestId) return
    const id = this.activeRequestId
    this.activeRequestId = null
    if (this.nativeRequest) {
      this.nativeRequest.abort()
      this.nativeRequest = null
      return
    }
    void chrome.runtime.sendMessage({ type: 'px:abort-request', requestId: id }).catch(() => {})
  }

  private useDarkTheme(): boolean {
    if (this.state?.theme === 'dark') return true
    if (this.state?.theme === 'light') return false
    return isPageDark()
  }

  private resetComparison(): void {
    this.showOriginal = false
    this.sentenceLookup.clear()
    this.wordContext.clear()
    this.loginMessage = ''
    this.selectedEngine = this.state?.selectionEngine ?? 'native'
    this.engineMenuOpen = false
    this.catalog.reset()
    this.comparisonCache.clear()
    this.previousEngineResult = null
    this.pinnedResult = null
  }

  /** 锁定项只唤起授权，不把选区随登录发送，也不在授权回跳后自动扣费。 */
  private async login(): Promise<void> {
    if (this.loginPending) return
    const snapshot = this.snapshot
    this.loginPending = true
    this.loginMessage = ''
    this.render()
    try {
      const result = await chrome.runtime.sendMessage({ type: 'px:platform-login', ocrId: this.ocr?.id })
      if (snapshot !== this.snapshot) return
      if (result?.ok) {
        // 仅持 activeTab 的截图页也要更新登录状态，不能只等全站广播。
        const res = await chrome.runtime.sendMessage({
          type: 'px:get-site-state', origin: location.origin, host: location.host,
        })
        if (snapshot === this.snapshot && res?.state) this.updateState(res.state)
      } else if (!result?.cancelled) {
        this.loginMessage = result?.message || '登录已失效，请重新登录。'
      }
    } catch {
      if (snapshot === this.snapshot) this.loginMessage = '连接平行线登录服务失败，请稍后重试。'
    } finally {
      this.loginPending = false
      if (snapshot === this.snapshot && this.phase !== 'ocr-edit') this.render()
    }
  }

  /** 单击就是本次提交。作废旧请求后切换；重复点当前项不重新计费。 */
  private chooseEngine(engine: ComparisonEngine, locked = false): void {
    if (!this.state || !this.snapshot) return
    this.engineMenuOpen = this.langMenuOpen = false
    this.loginMessage = ''
    if (locked || (vocabProvider(engine) === 'platform' && !this.state.account)) {
      void this.login()
      return
    }
    if (this.selectedEngine === engine) {
      this.render()
      return
    }
    this.serial++
    this.abortInflight()
    this.selectedEngine = engine
    void this.submitTranslation()
  }

  /** 同一句内切词沿用位置和所选引擎，关闭或换账号后不再保留结果。 */
  private lookupWord(next: SelectionSnapshot | undefined, cached?: TranslateSuccessPayload): void {
    const snapshot = this.snapshot
    if (!snapshot || !next || !this.state || next.sourceSentence !== snapshot.sourceSentence) return
    this.closeMenus()
    const key = (item: SelectionSnapshot) => lookupKey(item, this.selectedEngine, this.selectedSourceLang, this.selectedTargetLang)
    if (cached && this.comparisonCache.get(key(next)) !== cached) return
    if (key(next) === key(snapshot)) {
      this.snapshot = next
      this.render()
      return
    }
    this.serial++
    this.abortInflight()
    this.snapshot = next
    this.lastSuccess = this.previousEngineResult = this.pinnedResult = null
    this.savedVocab = null
    this.copyError = false
    if (cached) void this.acceptResult(cached, this.serial, this.selectedSourceLang)
    else void this.submitTranslation()
  }

  private picker(compact: boolean): HTMLElement {
    return renderEnginePicker({
      state: this.state!, selected: this.selectedEngine, catalog: this.catalog, ocrId: this.ocr?.id,
      open: this.engineMenuOpen, compact,
      onToggle: () => { this.engineMenuOpen = !this.engineMenuOpen; this.langMenuOpen = false; this.render() },
      onSelect: (engine, locked) => this.chooseEngine(engine, locked),
    })
  }

  private async acceptResult(
    result: TranslateSuccessPayload, turn: number, sourceChoice: string,
  ): Promise<void> {
    if (!this.state) return
    const prior = this.lastSuccess
    if (prior && prior.provider !== result.provider) {
      this.previousEngineResult = prior.targetLang === result.targetLang &&
        this.translatedSourceChoice === sourceChoice ? prior : null
    } else if (prior && (prior.targetLang !== result.targetLang || this.translatedSourceChoice !== sourceChoice)) {
      this.previousEngineResult = null
    }
    const sentence = this.snapshot?.sourceSentence
    const sentenceLang = sentence && sourceChoice === 'auto'
      ? detectSourceLanguage(sentence, this.snapshot?.sentenceHint ?? this.snapshot?.languageHint ?? this.resultSource(result))
      : this.resultSource(result)
    if (sentence && result.dictionary && sentence !== this.snapshot?.text) {
      this.wordContext.show(sentence, sentenceLang, result.targetLang, () => this.render())
    }
    this.lastSuccess = result
    this.errorMessage = ''
    this.translatedSourceChoice = sourceChoice
    this.phase = 'result'
    this.savedVocab = null
    this.copyError = false
    this.render()
    await this.refreshBookmark(result, turn)
  }

  private resultSource(result: TranslateSuccessPayload): string {
    return result.sourceLang === 'auto' ? this.snapshot?.sourceLang ?? 'auto' : result.sourceLang
  }

  private bookContext(result: TranslateSuccessPayload) {
    const provider = vocabProvider(result.provider)
    return { provider, billingContext: this.state!.contexts[provider], ocrId: this.ocr?.id }
  }

  /** 仅刷新当前已出结果的词卡或译文卡，截图编辑和在途翻译不重绘。 */
  recheckBookmark(): void {
    if (this.phase === 'result' && this.lastSuccess) void this.refreshBookmark(this.lastSuccess, this.serial)
  }

  private async refreshBookmark(result: TranslateSuccessPayload, turn: number): Promise<void> {
    if (!this.state || !this.snapshot) return
    const check = (await chrome.runtime.sendMessage({
      type: 'px:vocab-check', ...this.bookContext(result),
      word: this.snapshot.text, sourceLang: this.resultSource(result), targetLang: result.targetLang,
    }).catch(() => null)) as { ok?: boolean; item?: BookmarkState | null } | null
    if (turn !== this.serial || result !== this.lastSuccess || this.phase !== 'result' ||
        !check?.ok || check.item === undefined) return
    // 返回 null 表示已取消；失败不清掉星标。结果未变时不打断阅读或复制反馈。
    if (check.item?.id === this.savedVocab?.id && check.item?.sourceSentence === this.savedVocab?.sourceSentence) return
    this.savedVocab = check.item
    this.render()
  }

  private async submitTranslation(): Promise<void> {
    if (!this.state || !this.snapshot) return
    if (this.snapshot.overflow) {
      this.phase = 'error'
      this.errorMessage = '请求超过大小上限。'
      this.render()
      return
    }
    if (this.activeRequestId) return
    const authScope = cloudAuthScope(this.state.account)
    if (vocabProvider(this.selectedEngine) === 'platform' && !authScope) return
    const chosen = this.selectedEngine
    const cloudEngine = isCloudEngine(chosen) ? chosen : undefined
    const catalog = this.catalog.load(this.ocr?.id, cloudEngine)
    const comparisonKey = lookupKey(this.snapshot, chosen, this.selectedSourceLang, this.selectedTargetLang)
    const cached = this.comparisonCache.get(comparisonKey)
    if (cached) {
      await this.acceptResult(cached, ++this.serial, this.selectedSourceLang)
      return
    }

    const turn = ++this.serial
    const requestId = crypto.randomUUID()
    this.activeRequestId = requestId
    this.phase = 'loading'
    this.errorMessage = ''
    this.langMenuOpen = false
    this.engineMenuOpen = false
    this.copyError = false
    this.render()

    const { billingContext } = this.state
    const provider = isCloudEngine(chosen) ? 'native' : chosen
    // 主站返回可用项后才能发送选区；期间点停止、换选区或切引擎都会作废本次请求。
    if (cloudEngine) {
      const engines = await catalog
      if (turn !== this.serial) return
      if (!engines?.includes(cloudEngine)) {
        this.activeRequestId = null
        this.phase = 'error'
        this.errorMessage = CLOUD_TRANSLATE_UNAVAILABLE
        this.render()
        return
      }
    }
    const sourceChoice = this.selectedSourceLang
    const source = sourceChoice === 'auto' ? markedWordLanguage(this.snapshot) : sourceChoice
    const payload = {
      requestId, text: this.snapshot.text, kind: this.snapshot.kind,
      sourceLang: provider === 'native' || source !== 'auto' ? source : this.snapshot.sourceLang,
      targetLang: this.selectedTargetLang, provider, billingContext: this.state.contexts[provider],
      ...(provider === 'byok' && source !== 'auto' ? { explicitSource: true } : {}),
      ...(provider === 'platform' && authScope ? { authScope } : {}),
    }
    // 浏览器模型初装需要主动点击；从浮层直接启动，不绕经后台或外部接口。
    const nativeRequest = provider === 'native' && !cloudEngine ? new AbortController() : null
    this.nativeRequest = nativeRequest
    const response = nativeRequest
      ? await translateNativeSelection(payload, this.snapshot.languageHint, nativeRequest.signal, (message) => {
        if (turn !== this.serial) return
        const status = this.layer.querySelector('.px-loading span')
        if (status) status.textContent = message
      }, this.wordContext.slot)
      : (await chrome.runtime.sendMessage(cloudEngine ? {
        type: 'px:cloud-translate', ocrId: this.ocr?.id,
        payload: {
          engine: cloudEngine, requestId, billingContext, text: payload.text,
          sourceLang: payload.sourceLang, targetLang: payload.targetLang,
          ...(usesProjectTranslationKey(cloudEngine) && authScope ? { cloudAuthScope: authScope } : {}),
          ...(cloudEngine === 'rapidapi' ? {
            sourceHint: this.translatedSourceChoice === 'auto' && this.lastSuccess?.sourceLang && this.lastSuccess.sourceLang !== 'auto'
              ? this.lastSuccess.sourceLang : this.snapshot.languageHint,
          } : {}),
        },
      } : { type: 'px:translate', ocrId: this.ocr?.id, payload })
      .catch(() => ({
        ok: false,
        error: {
          requestId,
          code: 'network_error',
          message: cloudEngine ? CLOUD_TRANSLATE_UNAVAILABLE : '扩展服务暂未响应，请稍后重试。',
        },
      }))) as TranslateWorkerResponse

    if (turn !== this.serial) return
    this.activeRequestId = null
    this.nativeRequest = null

    if (response?.ok && response.data.requestId === requestId && response.data.provider === (cloudEngine ?? provider)) {
      const result = this.snapshot.kind === 'word' ? asWord(response.data, this.snapshot.text) : response.data
      this.comparisonCache.set(comparisonKey, result)
      await this.acceptResult(result, turn, sourceChoice)
      return
    }

    const error = response?.ok === false ? response.error : null
    if (error?.code === 'aborted') {
      this.phase = this.lastSuccess ? 'result' : 'error'
      this.errorMessage = this.lastSuccess ? '' : '已停止等待。'
      this.render()
      return
    }

    this.phase = 'error'
    this.errorMessage = error?.message || (cloudEngine ? CLOUD_TRANSLATE_UNAVAILABLE : '翻译失败，请核对配置后重试。')
    this.render()
  }

  private async toggleBookmark(): Promise<void> {
    // 只防止同一结果重复点击；连续查词时，前一笔仍在写入不能吞掉新词的收藏。
    const turn = this.serial
    if (!this.lastSuccess || !this.snapshot || !this.state || this.bookmarkTurn === turn) return
    this.bookmarkTurn = turn
    try {
      await this.saveBookmark(this.lastSuccess, this.snapshot)
    } finally {
      if (this.bookmarkTurn === turn) this.bookmarkTurn = undefined
    }
  }

  private async saveBookmark(result: TranslateSuccessPayload, selection: SelectionSnapshot): Promise<void> {
    const dict = result.dictionary
    const turn = this.serial
    if (this.savedVocab && !this.canAddSourceSentence()) {
      const id = this.savedVocab.id
      const res = (await chrome.runtime
        .sendMessage({ type: 'px:vocab-remove', id, ...this.bookContext(result) })
        .catch(() => null)) as { ok?: boolean } | null
      if (turn === this.serial && res?.ok) {
        this.savedVocab = null
        this.render()
      }
      return
    }
    const res = (await chrome.runtime
      .sendMessage({
        type: 'px:vocab-save',
        ...this.bookContext(result),
        item: {
          word: selection.text,
          phonetic: dict?.phonetic,
          senses: dict?.senses ?? [{ pos: '', meaning: result.translation }],
          example: dict?.example,
          sourceSentence: selection.sourceSentence, wordOffset: selection.wordOffset,
          sourceLang: this.resultSource(result),
          targetLang: result.targetLang,
        },
      })
      .catch(() => null)) as { ok?: boolean; item?: BookmarkState } | null
    if (turn === this.serial && res?.ok && res.item) {
      this.savedVocab = res.item
      this.render()
    }
  }

  private canAddSourceSentence(): boolean {
    return Boolean(this.savedVocab && !this.savedVocab.sourceSentence && this.snapshot?.sourceSentence)
  }

  /** 词卡和译文卡共用；按住停止期间请求可能已完成，不能覆盖回包或取消下一次请求。 */
  private requestControl(): HTMLButtonElement {
    const id = this.activeRequestId
    if (!id) return control('重新翻译', '', () => void this.submitTranslation(), '重新翻译', 'px-action-link')
    return control('停止', '', () => {
      if (id !== this.activeRequestId) return
      this.serial++
      this.wordContext.abort()
      this.abortInflight()
      this.phase = 'error'
      this.errorMessage = '已停止等待。'
      this.render()
    }, '停止', 'px-action-link')
  }

  private render(): void {
    this.afterPress(this.draw)
  }

  private readonly draw = (): void => {
    const restore = retainCardFocus(this.shadow)
    redrawCard(this.layer, () => this.paint())
    if (this.phase === 'ocr-edit' && this.ocr) focusOcrEditor(this.layer, this.ocr.draft)
    else restore()
  }

  private paint(): void {
    this.layer.replaceChildren()
    const { state, snapshot, lastSuccess: latest } = this
    if (!state || !snapshot || this.phase === 'idle') return
    if (this.phase === 'ocr-edit' && this.ocr) {
      const panel = renderOcrEditor({
        draft: this.ocr.draft, dark: this.useDarkTheme(),
        serviceName: PROVIDER_LABELS[this.selectedEngine], external: this.selectedEngine !== 'native',
        sourceLanguage: this.selectedSourceLang, targetLanguage: this.selectedTargetLang,
        onClose: () => this.dismiss(), onTranslate: (draft, source, target) => this.submitOcr(draft, source, target),
      })
      this.layer.append(panel)
      this.placement.enableDrag(panel, () => this.closeMenus())
      this.placement.place(panel, snapshot, null)
      return
    }
    if (this.phase === 'trigger') {
      const wrap = trigger(state, this.selectedEngine, snapshot.kind === 'word', () => {
        if (this.phase !== 'trigger' || this.snapshot !== snapshot) return
        // 网页可能在按下和点击间就地改字或隐藏文字，光比对 Range 无法察觉。
        if (!snapshot.range || !matchesSelection(snapshot.range)) return this.dismiss()
        const current = readCurrentSelection(this.host, snapshot.range.commonAncestorContainer.getRootNode())
        if (!current || current.text !== snapshot.text || current.overflow !== snapshot.overflow) return this.dismiss()
        this.unwatchSelection?.()
        this.unwatchSelection = undefined
        this.snapshot = current
        void this.submitTranslation()
      })
      this.layer.append(wrap)
      positionTrigger(wrap, snapshot)
      return
    }

    const card = document.createElement('section')
    card.className = 'px-card' + (this.useDarkTheme() ? ' dark' : '')
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-label', '平行线翻译')
    const relang = latest && (latest.targetLang !== this.selectedTargetLang ||
      this.translatedSourceChoice !== this.selectedSourceLang)
    const saved = this.savedVocab
    const origin = this.sentenceLookup.original(snapshot, this.comparisonCache, this.selectedEngine,
      this.selectedSourceLang, this.selectedTargetLang)
    const current = this.phase === 'result' && latest?.provider === this.selectedEngine && !relang
    const actions = {
      otherIsCurrent: current && latest !== this.pinnedResult,
      // 语种菜单描述下一次请求，所保留的旧译文和释义仍按上一次的语言方向标注。
      previousLabel: relang ? '上一版 · ' + languageLabel(this.resultSource(latest)) + ' → ' + languageLabel(latest.targetLang) : '上一条',
      sourceOwner: this.ocr?.draft ?? snapshot, table: snapshot.table, formatting: snapshot.formatting,
      wordOffset: snapshot.wordOffset, fixed: this.pinnedResult,
      // 点回固定引擎时保留刚才的另一份结果；收藏和朗读仍只针对当前选择。
      other: this.pinnedResult && latest === this.pinnedResult ? this.previousEngineResult : latest,
      onCompare: () => {
        this.pinnedResult = this.pinnedResult ? null : this.previousEngineResult ?? latest
        this.render()
      },
      onLookup: (text: string, offset: number) => this.lookupWord(this.sentenceLookup.select(snapshot, text, offset)),
      returnWord: origin && { text: origin.selection.text, run: () => this.lookupWord(origin.selection, origin.result) },
      source: snapshot.text, sentence: snapshot.sourceSentence, sentenceTranslation: this.wordContext.translation,
      sourceLang: latest ? this.resultSource(latest) : snapshot.sourceLang,
      onCopyState: (failed: boolean) => {
        if (this.copyError === failed) return
        this.copyError = failed
        this.render()
      },
      saved: !!saved, canAdd: this.canAddSourceSentence(),
      onBookmark: () => {
        // 按住星标时其他页面可能已更新词条；旧按钮不能对新状态执行相反操作。
        if (saved === this.savedVocab && latest === this.lastSuccess) void this.toggleBookmark()
      },
    }
    const loading = this.phase === 'loading'
    const languages = {
      source: this.selectedSourceLang, target: this.selectedTargetLang, busy: loading, open: this.langMenuOpen,
      detected: relang ? undefined : latest?.sourceLang,
      onToggle: () => { this.engineMenuOpen = false; this.langMenuOpen = !this.langMenuOpen; this.render() },
      onLanguage: (from: string, to: string) => {
        if (from !== this.selectedSourceLang || to !== this.selectedTargetLang) {
          this.wordContext.abort()
          this.pinnedResult = this.previousEngineResult = null
          this.selectedSourceLang = from
          this.selectedTargetLang = to
        }
        this.langMenuOpen = false
        this.render()
      },
    }
    if (current && latest?.dictionary) {
      const { head, body, foot } = dictionary(latest, actions, this.picker(true), () => this.dismiss(),
        () => this.chooseEngine('platform', !state.account), Boolean(state.account))
      attachLanguages(head, languages)
      status(body, false, '', this.copyError)
      card.append(head, body, foot)
    } else if (latest?.dictionary || (this.sentenceLookup.active && snapshot.sourceSentence && !latest)) {
      const { head, body, foot, feedback } = pendingWord(
        actions, this.selectedEngine, this.picker(true), () => this.dismiss(), this.requestControl(),
      )
      attachLanguages(head, languages)
      status(feedback, loading, this.errorMessage, this.copyError)
      card.append(head, body, foot)
    } else {
      const head = toolbar({
        languages, pinned: this.keepOpen, showOriginal: this.showOriginal,
        onOriginal: () => { this.showOriginal = !this.showOriginal; this.copyError = false; this.render() },
        onPin: () => {
          this.keepOpen = !this.keepOpen
          if (this.keepOpen) this.placement.pin(card)
          else {
            this.placement.unpin()
            this.reposition()
          }
          this.render()
        },
        onClose: () => this.dismiss(),
      })
      const body = document.createElement('div')
      body.className = 'px-card-body px-reading'
      const foot = document.createElement('div')
      foot.className = 'px-card-foot'
      const fixed = this.pinnedResult
      if (this.showOriginal) originalText(body, actions, current && latest && !fixed ? latest : undefined)
      // 切换时保留正文原位；失败提示位于两条对照结果之前，不拆开结果组。
      const switching = loading && !!latest
      status(switching ? foot : body, loading, this.errorMessage, this.copyError)
      if (switching && !fixed) body.classList.add('px-waiting')
      translationPair(body, foot, actions, switching && !relang)
      if (!current) {
        foot.append(this.requestControl())
        if (fixed) foot.append(compareAction(actions))
      } else if (latest) {
        textTools(foot, latest, actions)
      }
      if (this.ocr && 'position' in this.ocr.draft && !loading) {
        foot.prepend(control('修改原文', '', () => {
          this.phase = 'ocr-edit'
          this.copyError = false
          this.render()
        }, '修改原文', 'px-action-link'))
      }
      card.append(head, this.picker(false), body, foot)
    }

    if (this.loginMessage || (this.loginPending && !state.account)) {
      const feedback = document.createElement('div')
      feedback.className = 'px-loading'
      feedback.setAttribute('role', 'status')
      feedback.textContent = this.loginMessage || '正在登录…'
      card.append(feedback)
    }
    this.layer.append(card)
    this.placement.enableDrag(card, () => this.closeMenus())
    this.placement.place(card, snapshot, this.subtitleArea)
  }
}
