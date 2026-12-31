import {
  ICON_CHEVRON_DOWN,
  ICON_CLOCK,
  ICON_CLOSE,
  ICON_SPARKLE,
} from '../shared/icons.js'
import { MAX_DOM_SELECTION_BYTES, detectSourceLanguage, languageLabel, utf8ByteLength } from '../shared/languages.js'
import { renderLanguageMenu } from './language-menu.js'
import { positionFloatingBox } from './floating-placement.js'
import { renderOcrEditor, type OcrDraft } from './ocr-editor.js'
import type { ScreenshotRect } from '../shared/screenshot.js'
import type {
  CloudEngine,
  ComparisonEngine,
  SiteRuntimeState,
  TranslateSuccessPayload,
  VocabItem,
} from '../shared/types.js'
import type { TranslateWorkerResponse } from '../shared/messages.js'
import {
  cloudAuthScope, CLOUD_TRANSLATE_UNAVAILABLE, isCloudEngine,
  PROVIDER_LABELS, usesProjectTranslationKey,
} from '../shared/providers.js'
import { renderEnginePicker } from './engine-picker.js'
import { translateNativeSelection } from './native-translator.js'
import { OVERLAY_CSS } from './overlay-styles.js'
import { isPageDark, type SelectionSnapshot } from './selection.js'
import type { SubtitleWordArea, SubtitleWordSelection } from './subtitle-words.js'
import { renderCopyAction, renderDictionaryBody, renderTranslationPanel } from './translation-results.js'

type CardPhase = 'idle' | 'trigger' | 'loading' | 'result' | 'error' | 'ocr-edit'
type BookmarkState = Pick<VocabItem, 'id' | 'sourceSentence'>

export class TranslateOverlayController {
  readonly host: HTMLDivElement
  private readonly shadow: ShadowRoot
  private readonly layer: HTMLDivElement
  private state: SiteRuntimeState | null = null
  private snapshot: SelectionSnapshot | null = null
  private phase: CardPhase = 'idle'
  private selectedTargetLang = 'zh-CN'
  private selectedSourceLang = 'auto'
  private translatedSourceChoice = 'auto'
  private lastSuccess: TranslateSuccessPayload | null = null
  private previousEngineResult: TranslateSuccessPayload | null = null
  private pinnedResult: TranslateSuccessPayload | null = null
  private selectedEngine: ComparisonEngine = 'native'
  private engines: CloudEngine[] | null = null
  private engineMenuOpen = false
  private readonly comparisonCache = new Map<string, TranslateSuccessPayload>()
  private errorMessage = ''
  private activeRequestId: string | null = null
  private nativeRequest: AbortController | null = null
  private serial = 0
  private langMenuOpen = false
  private copiedTimer: number | undefined
  private copiedResult: TranslateSuccessPayload | null = null
  private copyError = false
  private savedVocab: BookmarkState | null = null
  private subtitleArea: SubtitleWordArea | null = null
  private ocr: { id: string; draft: OcrDraft; cancel: () => void; edited: boolean } | null = null

  constructor() {
    this.host = document.createElement('div')
    this.host.id = 'px-ai-translate-root'
    this.host.setAttribute('data-px-translate-ui', '1')
    this.shadow = this.host.attachShadow({ mode: 'closed' })

    const style = document.createElement('style')
    style.textContent = OVERLAY_CSS
    this.layer = document.createElement('div')
    this.layer.className = 'px-layer'
    this.shadow.append(style, this.layer)
    document.documentElement.append(this.host)
  }

  updateState(next: SiteRuntimeState): void {
    const previous = this.state
    this.state = next
    if (!next.siteEnabled) {
      this.dismiss()
      return
    }
    if (previous && previous.billingContext !== next.billingContext) {
      this.abortInflight()
      this.lastSuccess = null
      this.savedVocab = null
      if (this.phase !== 'idle') this.dismiss()
    } else if (previous && next.provider === 'native' &&
               cloudAuthScope(previous.account) !== cloudAuthScope(next.account)) {
      if (previous.account) this.discardAccountResults()
      this.render()
    }
    if (this.phase === 'idle') {
      this.selectedTargetLang = next.targetLang
    }
  }

  showTrigger(snap: SelectionSnapshot): void {
    if (!this.state?.siteEnabled) return
    this.cancelOcr()
    this.restorePageMount()
    this.abortInflight()
    this.serial++
    this.snapshot = snap
    this.lastSuccess = null
    this.resetComparison()
    this.errorMessage = ''
    this.langMenuOpen = false
    this.clearCopy()
    this.savedVocab = null
    this.selectedTargetLang = this.state.targetLang
    this.selectedSourceLang = 'auto'
    this.phase = 'trigger'
    this.render()
  }

  dismiss(): void {
    this.cancelOcr()
    this.abortInflight()
    this.serial++
    this.phase = 'idle'
    this.snapshot = null
    this.lastSuccess = null
    this.resetComparison()
    this.errorMessage = ''
    this.langMenuOpen = false
    this.clearCopy()
    this.savedVocab = null
    this.layer.replaceChildren()
    this.restorePageMount()
  }

  /** 截图留在识别进程，页面浮窗只持有选框的位置和识别出的纯文本。 */
  showOcr(id: string, rect: ScreenshotRect, draft: OcrDraft, cancel: () => void): void {
    if (!this.state?.siteEnabled) return
    if (this.ocr?.id !== id) {
      this.showTrigger({
        text: '', kind: 'translate', sourceLang: 'auto', languageHint: '',
        overflow: false, anchorRect: rect, cardRect: rect,
      })
    }
    this.ocr = { id, draft, cancel, edited: false }
    this.phase = 'ocr-edit'
    this.render()
  }

  private cancelOcr(): void {
    this.ocr?.cancel()
    this.ocr = null
  }

  private submitOcr(text: string, targetLanguage: string): void {
    if (!this.snapshot || !this.ocr || !text.trim()) return
    const edited = text.trim()
    if (edited !== this.snapshot.text) {
      const engine = this.selectedEngine
      this.resetComparison()
      this.selectedEngine = engine
      this.lastSuccess = null
      this.savedVocab = null
    }
    if (targetLanguage !== this.selectedTargetLang) this.pinnedResult = null
    this.selectedSourceLang = 'auto'
    this.selectedTargetLang = targetLanguage
    this.snapshot.text = edited
    this.snapshot.overflow = edited.length > MAX_DOM_SELECTION_BYTES || utf8ByteLength(edited) > MAX_DOM_SELECTION_BYTES
    this.snapshot.sourceLang = detectSourceLanguage(edited)
    this.snapshot.languageHint = this.snapshot.sourceLang === 'auto' ? '' : this.snapshot.sourceLang
    this.ocr.draft = { kind: 'text', text: edited }
    this.ocr.edited = true
    void this.submitTranslation()
  }

  /** 字幕可信点击直接打开同一词卡；全屏时进同一个全屏容器才可见。 */
  openSubtitleLookup(selection: SubtitleWordSelection, area: SubtitleWordArea, targetLang: string): void {
    if (!this.state?.siteEnabled) return
    const givenLanguage = selection.language === 'auto' ? '' : selection.language
    this.showTrigger({
      text: selection.word, kind: 'word', overflow: false,
      sourceLang: givenLanguage || detectSourceLanguage(selection.word),
      languageHint: givenLanguage,
      sourceSentence: selection.sentence,
      anchorRect: selection.rect, cardRect: selection.rect,
    })
    this.subtitleArea = area
    this.selectedTargetLang = targetLang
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

  isOpen(): boolean {
    return this.phase !== 'idle'
  }

  handleEscape(): boolean {
    if (this.phase === 'idle') return false
    if (this.langMenuOpen || this.engineMenuOpen) {
      this.langMenuOpen = false
      this.engineMenuOpen = false
      this.render()
      return true
    }
    this.dismiss()
    return true
  }

  containsEventTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof Node)) return false
    return target === this.host || this.host.contains(target) || this.shadow.contains(target)
  }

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
    this.selectedEngine = 'native'
    this.engineMenuOpen = false
    this.engines = null
    this.comparisonCache.clear()
    this.previousEngineResult = null
    this.pinnedResult = null
  }

  private async toggleEngineMenu(): Promise<void> {
    this.engineMenuOpen = !this.engineMenuOpen
    this.langMenuOpen = false
    this.render()
    if (!this.engineMenuOpen) return
    // 展开时刷新可用项，但不发送任何选中文字。
    const turn = this.serial
    const reply = (await chrome.runtime.sendMessage({ type: 'px:cloud-engines' })
      .catch(() => null)) as { engines?: unknown[] } | null
    if (turn !== this.serial) return
    this.engines = Array.isArray(reply?.engines) ? reply.engines.filter(isCloudEngine) : []
    if (this.engineMenuOpen) this.render()
  }

  private comparisonKey(): string {
    return [this.selectedEngine, this.selectedSourceLang, this.selectedTargetLang].join(':')
  }

  /** 登出或换号时仅清除使用项目 Key 的比较项；不会为补齐结果自动发送文本。 */
  private discardAccountResults(): void {
    const locked = usesProjectTranslationKey(this.selectedEngine)
    if (locked) {
      this.abortInflight()
      this.serial++
      this.selectedEngine = 'native'
      this.errorMessage = ''
      this.phase = this.lastSuccess ? 'result' : 'trigger'
    }
    for (const [key, item] of this.comparisonCache) {
      if (usesProjectTranslationKey(item.provider)) this.comparisonCache.delete(key)
    }
    if (usesProjectTranslationKey(this.pinnedResult?.provider)) this.pinnedResult = null
    if (usesProjectTranslationKey(this.previousEngineResult?.provider)) this.previousEngineResult = null
    if (usesProjectTranslationKey(this.copiedResult?.provider)) this.clearCopy()
    if (usesProjectTranslationKey(this.lastSuccess?.provider)) {
      this.lastSuccess = this.comparisonCache.get(this.comparisonKey()) ?? null
      this.savedVocab = null
      this.translatedSourceChoice = this.selectedSourceLang
      if (!this.lastSuccess && this.phase !== 'loading') this.phase = 'trigger'
      if (this.lastSuccess) void this.refreshBookmark(this.lastSuccess, this.serial)
    }
  }

  private chooseEngine(engine: ComparisonEngine): void {
    if (usesProjectTranslationKey(engine) && !cloudAuthScope(this.state?.account ?? null)) return
    this.engineMenuOpen = false
    this.selectedEngine = engine
    // 返回已译引擎只读卡片内缓存；新引擎必须由用户再次点击确认。
    const cached = this.comparisonCache.get(this.comparisonKey())
    if (cached && cached !== this.lastSuccess) void this.acceptResult(cached, this.serial, this.selectedSourceLang)
    else {
      if (this.lastSuccess) this.phase = 'result'
      this.render()
    }
  }

  private async acceptResult(
    result: TranslateSuccessPayload, turn: number, sourceChoice: string,
  ): Promise<void> {
    if (!this.state) return
    const prior = this.lastSuccess
    if (this.state.provider === 'native' && prior && prior.provider !== result.provider) {
      this.previousEngineResult = prior.targetLang === result.targetLang &&
        this.translatedSourceChoice === sourceChoice ? prior : null
    } else if (prior && (prior.targetLang !== result.targetLang || this.translatedSourceChoice !== sourceChoice)) {
      this.previousEngineResult = null
    }
    this.lastSuccess = result
    this.translatedSourceChoice = sourceChoice
    this.phase = 'result'
    this.savedVocab = null
    this.clearCopy()
    this.render()
    await this.refreshBookmark(result, turn)
  }

  private async refreshBookmark(result: TranslateSuccessPayload, turn: number): Promise<void> {
    if (!this.state || !result.dictionary) return
    const check = (await chrome.runtime.sendMessage({
      type: 'px:vocab-check', billingContext: this.state.billingContext,
      word: result.dictionary.word, sourceLang: result.sourceLang, targetLang: result.targetLang,
    }).catch(() => null)) as { ok?: boolean; item?: BookmarkState | null } | null
    if (turn === this.serial && result === this.lastSuccess && check?.ok && check.item) {
      this.savedVocab = check.item
      this.render()
    }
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
    if (this.state.provider === 'native' && usesProjectTranslationKey(this.selectedEngine) && !authScope) return
    const comparisonKey = this.comparisonKey()
    const comparison = this.state.provider === 'native'
    const cached = comparison ? this.comparisonCache.get(comparisonKey) : undefined
    if (cached) {
      await this.acceptResult(cached, this.serial, this.selectedSourceLang)
      return
    }

    const turn = ++this.serial
    const requestId = crypto.randomUUID()
    this.activeRequestId = requestId
    this.phase = 'loading'
    this.errorMessage = ''
    this.langMenuOpen = false
    this.engineMenuOpen = false
    this.clearCopy()
    this.render()

    const { provider, billingContext } = this.state
    const cloudEngine = comparison && this.selectedEngine !== 'native' ? this.selectedEngine : null
    const sourceChoice = this.selectedSourceLang
    const payload = {
      requestId, text: this.snapshot.text, kind: this.snapshot.kind,
      sourceLang: provider === 'native' ? sourceChoice : this.snapshot.sourceLang,
      targetLang: this.selectedTargetLang, provider, billingContext,
    }
    // 浏览器模型初装需要主动点击；从浮层直接启动，不绕经后台或外部接口。
    const nativeRequest = provider === 'native' && !cloudEngine ? new AbortController() : null
    this.nativeRequest = nativeRequest
    const response = nativeRequest
      ? await translateNativeSelection(payload, this.snapshot.languageHint, nativeRequest.signal, (message) => {
        if (turn !== this.serial) return
        const status = this.layer.querySelector('.px-loading span')
        if (status) status.textContent = message
      })
      : (await chrome.runtime.sendMessage(cloudEngine ? {
        type: 'px:cloud-translate',
        payload: {
          engine: cloudEngine, requestId, billingContext, text: payload.text,
          sourceLang: payload.sourceLang, targetLang: payload.targetLang,
          ...(usesProjectTranslationKey(cloudEngine) && authScope ? { cloudAuthScope: authScope } : {}),
          ...(cloudEngine === 'rapidapi' ? {
            sourceHint: this.lastSuccess?.sourceLang && this.lastSuccess.sourceLang !== 'auto'
              ? this.lastSuccess.sourceLang : this.snapshot.languageHint,
          } : {}),
        },
      } : { type: 'px:translate', payload })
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
      if (comparison) this.comparisonCache.set(comparisonKey, response.data)
      await this.acceptResult(response.data, turn, sourceChoice)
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
    const dict = this.lastSuccess?.dictionary
    if (!dict || !this.lastSuccess || !this.state) return
    const turn = this.serial
    if (this.savedVocab && !this.canAddSourceSentence()) {
      const id = this.savedVocab.id
      const res = (await chrome.runtime
        .sendMessage({ type: 'px:vocab-remove', id, billingContext: this.state.billingContext })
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
        billingContext: this.state.billingContext,
        item: {
          word: dict.word,
          phonetic: dict.phonetic,
          senses: dict.senses,
          example: dict.example,
          sourceSentence: this.snapshot?.sourceSentence,
          sourceLang: this.lastSuccess.sourceLang,
          targetLang: this.lastSuccess.targetLang,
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

  private clearCopy(): void {
    clearTimeout(this.copiedTimer)
    this.copiedResult = null
    this.copyError = false
  }

  private async copyTranslation(result: TranslateSuccessPayload): Promise<void> {
    const turn = this.serial
    const scope = cloudAuthScope(this.state?.account ?? null)
    const isCurrent = () => turn === this.serial &&
      (!usesProjectTranslationKey(result.provider) || scope === cloudAuthScope(this.state?.account ?? null))
    try {
      await navigator.clipboard.writeText(result.translation)
      if (!isCurrent()) return
      this.clearCopy()
      this.copiedResult = result
      this.copiedTimer = window.setTimeout(() => {
        this.copiedResult = null
        this.render()
      }, 1800)
      this.render()
    } catch {
      if (!isCurrent()) return
      this.clearCopy()
      this.copyError = true
      this.render()
    }
  }

  private render(): void {
    this.layer.replaceChildren()
    if (this.phase === 'idle' || !this.snapshot || !this.state) return
    if (this.phase === 'ocr-edit' && this.ocr) {
      const engine = this.state.provider === 'native' ? this.selectedEngine : this.state.provider
      const panel = renderOcrEditor({
        draft: this.ocr.draft, dark: this.useDarkTheme(),
        serviceName: PROVIDER_LABELS[engine], external: engine !== 'native',
        targetLanguage: this.selectedTargetLang,
        onClose: () => this.dismiss(), onTranslate: (text, target) => this.submitOcr(text, target),
      })
      this.layer.append(panel)
      positionFloatingBox(panel, this.snapshot, false)
      return
    }

    if (this.phase === 'trigger') {
      const wrap = document.createElement('div')
      wrap.className = 'px-trigger-wrap'

      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'px-trigger-btn'
      const actionText = this.state.provider === 'native'
        ? this.snapshot.kind === 'word' ? '查词' : '翻译'
        : this.snapshot.kind === 'word' ? 'AI 查词' : 'AI 翻译'
      btn.innerHTML = `${ICON_SPARKLE}<span>${actionText}</span>`
      btn.addEventListener('click', (e) => {
        if (!e.isTrusted) return
        e.preventDefault()
        e.stopPropagation()
        void this.submitTranslation()
      })

      wrap.append(btn)
      if (this.state.provider !== 'native') {
        const hint = document.createElement('div')
        hint.className = 'px-trigger-hint'
        const feeText = this.state.provider === 'byok'
          ? `${this.state.byok.host || '自有 API'} · 服务商计费`
          : this.state.account?.displayName
            ? `扣除 ${this.state.account.displayName} 的本人额度`
            : '使用平行线额度'
        hint.textContent = `仅发送选中文字 · ${feeText}`
        wrap.append(hint)
      }
      this.layer.append(wrap)
      positionFloatingBox(wrap, this.snapshot, true)
      return
    }

    const card = document.createElement('section')
    card.className = `px-card${this.useDarkTheme() ? ' dark' : ''}`
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-label', '平行线翻译')

    // 顶部栏
    const head = document.createElement('div')
    head.className = 'px-card-head'
    const native = this.state.provider === 'native'
    const sourceBadge = document.createElement('div')
    sourceBadge.className = 'px-source'
    const sourceName = PROVIDER_LABELS[this.state.provider]
    sourceBadge.innerHTML = `${ICON_SPARKLE}<span>${sourceName}</span>`

    const headRight = document.createElement('div')
    headRight.className = 'px-head-right'

    const srcLabel = languageLabel(native
      ? this.selectedSourceLang === 'auto' ? this.lastSuccess?.sourceLang || 'auto' : this.selectedSourceLang
      : this.snapshot.sourceLang)
    const tgtLabel = languageLabel(this.selectedTargetLang)
    const langBtn = document.createElement('button')
    langBtn.type = 'button'
    langBtn.className = 'px-lang-btn'
    langBtn.setAttribute('aria-expanded', String(this.langMenuOpen))
    langBtn.disabled = this.phase === 'loading'
    langBtn.innerHTML = `<span></span>${ICON_CHEVRON_DOWN}`
    langBtn.firstElementChild!.textContent = `${srcLabel} → ${tgtLabel}`
    langBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.engineMenuOpen = false
      this.langMenuOpen = !this.langMenuOpen
      this.render()
    })

    const sep = document.createElement('span')
    sep.className = 'px-head-sep'

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'px-icon-btn'
    closeBtn.setAttribute('aria-label', '关闭翻译浮层')
    closeBtn.innerHTML = ICON_CLOSE
    closeBtn.addEventListener('click', () => this.dismiss())

    headRight.append(langBtn, sep, closeBtn)

    if (this.langMenuOpen) {
      headRight.append(renderLanguageMenu({
        allowSource: native, source: this.selectedSourceLang, target: this.selectedTargetLang,
        onSource: (code) => {
          if (code !== this.selectedSourceLang) this.pinnedResult = null
          this.selectedSourceLang = code
          this.langMenuOpen = false
          this.render()
        },
        onTarget: (code) => {
          // 切换语种只改变选择，旧译文保留，确认后才再发。
          if (code !== this.selectedTargetLang) this.pinnedResult = null
          this.selectedTargetLang = code
          this.langMenuOpen = false
          this.render()
        },
      }))
    }

    head.append(native ? renderEnginePicker({
      selected: this.selectedEngine, enabled: this.engines, open: this.engineMenuOpen,
      busy: this.phase === 'loading', signedIn: Boolean(cloudAuthScope(this.state.account)),
      onToggle: () => void this.toggleEngineMenu(), onSelect: (engine) => this.chooseEngine(engine),
    }) : sourceBadge, headRight)

    // 主体区
    const body = document.createElement('div')
    body.className = 'px-card-body'
    const pendingRelang =
      this.lastSuccess !== null && (this.lastSuccess.targetLang !== this.selectedTargetLang ||
        (native && this.selectedSourceLang !== this.translatedSourceChoice))
    const pendingEngine = native && (this.lastSuccess?.provider ?? 'native') !== this.selectedEngine
    const cloudChoice = native && this.selectedEngine !== 'native' ? this.selectedEngine : null
    const pending = pendingEngine || pendingRelang

    if (this.phase === 'loading') {
      const loading = document.createElement('div')
      loading.className = 'px-loading'
      loading.innerHTML = `${ICON_CLOCK}<span>正在翻译...</span>`
      body.append(loading)
    } else if (this.phase === 'error') {
      const err = document.createElement('div')
      err.className = 'px-error'
      err.textContent = this.errorMessage
      body.append(err)
    } else if (pending && cloudChoice) {
      // 先说明实际接收原文的服务，确认按钮是本轮唯一发送入口。
      const notice = document.createElement('p')
      notice.className = 'px-engine-notice'
      notice.textContent = `确认后，仅将选中文字发送给 ${PROVIDER_LABELS[cloudChoice]}。`
      body.append(notice)
    }
    if (this.copyError) {
      const notice = document.createElement('div')
      notice.className = 'px-error'
      notice.setAttribute('role', 'status')
      notice.textContent = '复制失败，请手动选中译文复制。'
      body.append(notice)
    }
    const plainResult = this.renderResults(body, pending, pendingRelang)

    // 底部栏
    const foot = document.createElement('div')
    foot.className = 'px-card-foot'

    if (this.phase === 'loading') {
      const stopBtn = document.createElement('button')
      stopBtn.type = 'button'
      stopBtn.className = 'px-action-link'
      stopBtn.textContent = '停止'
      stopBtn.addEventListener('click', () => {
        this.serial++
        this.abortInflight()
        this.phase = this.lastSuccess ? 'result' : 'error'
        this.errorMessage = this.lastSuccess ? '' : '已停止等待。'
        this.render()
      })
      foot.append(stopBtn)
    } else if (pending) {
      const reBtn = document.createElement('button')
      reBtn.type = 'button'
      reBtn.className = 'px-primary-btn'
      const label = cloudChoice ? '确认翻译'
        : native ? '重新翻译' : '译成' + languageLabel(this.selectedTargetLang)
      reBtn.innerHTML = `${ICON_SPARKLE}<span>${label}</span>`
      reBtn.addEventListener('click', event => { if (event.isTrusted) void this.submitTranslation() })
      foot.append(reBtn)
    } else if (this.phase === 'error') {
      const retryBtn = document.createElement('button')
      retryBtn.type = 'button'
      retryBtn.className = 'px-action-link'
      retryBtn.textContent = '重新翻译'
      retryBtn.addEventListener('click', event => { if (event.isTrusted) void this.submitTranslation() })
      foot.append(retryBtn)
    } else if (this.lastSuccess && native && !this.pinnedResult) {
      const pinBtn = document.createElement('button')
      pinBtn.type = 'button'
      pinBtn.className = 'px-action-link px-pin-translation'
      pinBtn.textContent = '固定对照'
      pinBtn.addEventListener('click', (event) => {
        if (!event.isTrusted || !this.lastSuccess) return
        this.pinnedResult = this.lastSuccess
        this.render()
      })
      foot.append(pinBtn)
    }
    if (plainResult && this.lastSuccess) {
      foot.append(renderCopyAction(
        this.lastSuccess, this.copiedResult === this.lastSuccess, result => void this.copyTranslation(result),
      ))
    }
    if (this.ocr?.edited && this.phase !== 'loading') {
      const edit = document.createElement('button')
      edit.type = 'button'
      edit.className = 'px-action-link px-ocr-edit'
      edit.textContent = '修改原文'
      edit.addEventListener('click', (event) => {
        if (!event.isTrusted) return
        this.phase = 'ocr-edit'
        this.render()
      })
      foot.prepend(edit)
    }

    card.append(head, body)
    if (foot.childElementCount) card.append(foot)
    this.layer.append(card)
    positionFloatingBox(card, this.snapshot, false, this.subtitleArea)
  }

  /** 保持固定译文在上，不把失败、换语种或旧回包当成新的对照结果。 */
  private renderResults(body: HTMLElement, pending: boolean, relang: boolean): boolean {
    const latest = this.lastSuccess
    if (!latest) return false
    const outdated = pending || this.phase !== 'result'
    const fixed = this.pinnedResult
    const reference = !outdated ? this.previousEngineResult : null
    const content = document.createElement('div')
    if (latest.dictionary && !outdated) {
      renderDictionaryBody(content, latest.dictionary, {
        isSaved: Boolean(this.savedVocab),
        canAddSentence: this.canAddSourceSentence(),
        sourceSentence: this.snapshot?.sourceSentence,
        onToggleBookmark: () => void this.toggleBookmark(),
      })
    } else {
      content.className = 'px-translation'
      content.textContent = latest.translation
    }
    if (!fixed && !reference && !outdated) {
      body.append(content)
      return true
    }
    const label = (result: TranslateSuccessPayload) => PROVIDER_LABELS[result.provider]
    const copy = (result: TranslateSuccessPayload) => void this.copyTranslation(result)
    if (fixed) {
      body.append(renderTranslationPanel(fixed, {
        role: 'fixed', label: `固定 · ${label(fixed)}`, copied: this.copiedResult === fixed,
        content: fixed === latest ? content : undefined, onCopy: copy,
        onUnpin: () => { this.pinnedResult = null; this.render() },
      }))
    }
    if (latest !== fixed) {
      const name = relang ? `上一版 · ${languageLabel(latest.targetLang)} · ${label(latest)}`
        : `${outdated ? '上一条' : '当前'} · ${label(latest)}`
      body.append(renderTranslationPanel(latest, {
        role: outdated ? 'previous' : 'current', label: name,
        content, copied: this.copiedResult === latest, onCopy: copy,
      }))
    }
    if (!fixed && reference && reference !== latest) {
      body.append(renderTranslationPanel(reference, {
        role: 'previous', label: `上一条 · ${label(reference)}`,
        copied: this.copiedResult === reference, onCopy: copy,
      }))
    }
    return false
  }
}
