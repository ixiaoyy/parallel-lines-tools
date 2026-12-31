import type { ContentMessage } from '../shared/messages.js'
import type { SiteRuntimeState } from '../shared/types.js'
import { matchesSelection, readCurrentSelection, scopedSelection, selectionScope } from './selection.js'
import { probePageVideo } from './subtitle-detector.js'
import { SubtitleSessionRunner } from './subtitle-runner.js'
import { TranslateOverlayController } from './translate-card.js'
import { readScreenshotViewport, ScreenshotSelection } from './screenshot-selection.js'
import type { OcrResult, ScreenshotRect } from '../shared/screenshot.js'

declare global {
  interface Window {
    __pxAiTranslateLoaded?: boolean
  }
}

if (window === window.top && !window.__pxAiTranslateLoaded) {
  window.__pxAiTranslateLoaded = true

  const overlay = new TranslateOverlayController()
  const subtitles = new SubtitleSessionRunner((selection, area, targetLang) => {
    if (!siteEnabled) return
    clearTimeout(selectionTimer)
    pointerDown = false
    overlay.openSubtitleLookup(selection, area, targetLang)
  }, () => overlay.closeSubtitleLookup())
  let siteEnabled = false
  let runtimeState: SiteRuntimeState | null = null
  let pointerDown = false
  let selectionTimer: number | undefined
  let pendingShot: { id: string; rect: ScreenshotRect } | null = null
  const screenshot = new ScreenshotSelection((id, rect, viewport) => {
    pendingShot = { id, rect }
    clearTimeout(selectionTimer)
    pointerDown = false
    // 先让两次绘制机会移除框选蒙层，再截取浏览器视口。
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (pendingShot?.id !== id) return
      void chrome.runtime.sendMessage({ type: 'px:screenshot-capture', id, rect, viewport })
        .then((result: OcrResult | undefined) => {
          if (pendingShot?.id !== id) return
          pendingShot = null
          overlay.showOcr(id, rect, result ?? { kind: 'capture-failed' }, () => stopShot(id))
        })
        .catch(() => {
          if (pendingShot?.id !== id) return
          pendingShot = null
          overlay.showOcr(id, rect, { kind: 'capture-failed' }, () => stopShot(id))
        })
    }))
  }, stopShot)

  function stopShot(id: string): void {
    if (pendingShot?.id === id) pendingShot = null
    void chrome.runtime.sendMessage({ type: 'px:screenshot-cancel', id }).catch(() => {})
  }

  function applyState(state: SiteRuntimeState) {
    // 标签导航与后台异步更新可能交错，其他来源的开关不能作用于当前网页。
    if (state.origin !== location.origin) return
    const activeBefore = siteEnabled
    runtimeState = state
    siteEnabled = state.siteEnabled
    if (!siteEnabled && activeBefore) {
      screenshot.cancel()
      if (pendingShot) stopShot(pendingShot.id)
    }
    overlay.updateState(state)
    const session = subtitles.getActiveSession()
    if (!siteEnabled || (session && session.billingContext !== state.billingContext)) {
      subtitles.stop()
    }
  }

  async function refreshState() {
    const before = runtimeState
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'px:get-site-state',
        origin: location.origin,
        host: location.host,
      })) as { ok?: boolean; state?: SiteRuntimeState } | undefined
      if (res?.ok && res.state && before === runtimeState) applyState(res.state)
    } catch {
      // 扩展重载后静默退出
    }
  }

  function scheduleSelectionCheck(scope: Node, previous?: Range) {
    clearTimeout(selectionTimer)
    selectionTimer = window.setTimeout(() => {
      if (!siteEnabled || pointerDown || pendingShot) return
      // 有些站点会阻止空白处的默认动作，让旧选区依然存在。不要为同一个范围重新弹出按钮。
      if (previous && matchesSelection(previous)) return
      const snap = readCurrentSelection(overlay.host, scope)
      if (!snap) {
        // 清空选区时收起触发按钮（若正在查看译文卡片则按点击外部逻辑处理）
        if (overlay.isOpen() && !overlay.isPinned()) overlay.dismiss()
        return
      }
      overlay.showTrigger(snap)
    }, 30)
  }

  let outsideSelection: { scope: Node; before?: Range } | undefined
  let keyboardSelection: { key: string; scope: Node; before?: Range } | undefined

  /** 不接管网页编辑区、扩展自身或播放器字幕上的选字操作。 */
  function isEditing(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.isContentEditable ||
      !!target.closest('input,textarea,select,[role="textbox"],[role="searchbox"]'))
  }

  // 先记录选字组合键按下前的端点；长按重复时仍与第一次按下前的选区比较。
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || !siteEnabled || !event.shiftKey || event.isComposing || pointerDown || pendingShot ||
        !(event.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(event.key))) return
    if (isEditing(event.composedPath()[0]) || overlay.containsEventTarget(event.target) ||
        subtitles.containsEventTarget(event.target) || screenshot.containsEventTarget(event.target)) return
    if (event.repeat && keyboardSelection?.key === event.key) return
    const scope = selectionScope(event)
    const selection = scopedSelection(scope)
    const before = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined
    keyboardSelection = { key: event.key, scope, before }
  }, true)
  window.addEventListener('blur', () => { keyboardSelection = undefined })

  // 在页面脚本阻止鼠标事件之前处理外部点击；置顶只保留卡片，不保留展开菜单。
  window.addEventListener(
    'pointerdown',
    (e) => {
      keyboardSelection = undefined
      if (overlay.containsEventTarget(e.target) || subtitles.containsEventTarget(e.target) ||
          screenshot.containsEventTarget(e.target)) return
      clearTimeout(selectionTimer)
      if (pendingShot) stopShot(pendingShot.id)
      pointerDown = true
      const scope = selectionScope(e)
      const selection = scopedSelection(scope)
      const before = overlay.isOpen() && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined
      outsideSelection = { scope, before }
      if (overlay.isPinned()) overlay.closeMenus()
      else if (overlay.isOpen()) overlay.dismiss()
    },
    true,
  )

  window.addEventListener('pointercancel', () => { pointerDown = false; outsideSelection = undefined }, true)
  window.addEventListener(
    'pointerup',
    (e) => {
      if (!pointerDown) return
      pointerDown = false
      const previous = outsideSelection
      outsideSelection = undefined
      if (overlay.containsEventTarget(e.target) || subtitles.containsEventTarget(e.target) ||
          screenshot.containsEventTarget(e.target) || pendingShot) return
      // 不拼接来自不同组件的拖选端点。
      if (previous && previous.scope === selectionScope(e)) scheduleSelectionCheck(previous.scope, previous.before)
    },
    true,
  )

  document.addEventListener(
    'keyup',
    (e) => {
      const intent = keyboardSelection?.key === e.key ? keyboardSelection : undefined
      if (intent || e.key === 'Escape') keyboardSelection = undefined
      if (screenshot.containsEventTarget(e.target) || e.isComposing || isEditing(e.composedPath()[0])) return
      if (e.key === 'Escape') {
        // 松手后选区检查有短暂延迟，立即取消不能让这次按钮随后重新出现。
        clearTimeout(selectionTimer)
        pointerDown = false
        outsideSelection = undefined
        if (pendingShot) stopShot(pendingShot.id)
        if (overlay.handleEscape()) {
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      if (overlay.containsEventTarget(e.target) || subtitles.containsEventTarget(e.target)) return
      // 方向键翻页、普通 Shift 快捷键或没有移动端点的按键不应重开旧选区。
      if (intent && scopedSelection(intent.scope)?.isCollapsed === false) scheduleSelectionCheck(intent.scope, intent.before)
    },
    true,
  )

  // 通过前进/后退恢复缓存页面时，重新读取离开期间可能改变的开关。
  window.addEventListener('pageshow', e => { if (e.persisted) void refreshState() })

  // 切回原标签页时校正其他页面改过的收藏；同一帧的可见性和焦点事件只查一次。
  let bookmarkFrame: number | undefined
  function scheduleBookmarkCheck() {
    if (document.hidden || !overlay.isOpen() || bookmarkFrame !== undefined) return
    bookmarkFrame = requestAnimationFrame(() => {
      bookmarkFrame = undefined
      overlay.recheckBookmark()
    })
  }
  window.addEventListener('focus', scheduleBookmarkCheck)
  document.addEventListener('visibilitychange', scheduleBookmarkCheck)

  window.addEventListener('pagehide', () => {
    clearTimeout(selectionTimer)
    keyboardSelection = outsideSelection = undefined
    pointerDown = false
    if (bookmarkFrame !== undefined) cancelAnimationFrame(bookmarkFrame)
    bookmarkFrame = undefined
    screenshot.cancel()
    if (pendingShot) stopShot(pendingShot.id)
    overlay.dismiss()
    subtitles.stop()
  })

  document.addEventListener('fullscreenchange', () => overlay.closeSubtitleLookup())

  chrome.runtime.onMessage.addListener((raw, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !raw || typeof raw !== 'object') return
    const msg = raw as ContentMessage
    switch (msg.type) {
      case 'px:vocab-changed':
        scheduleBookmarkCheck()
        reply({ ok: overlay.isOpen() })
        return
      case 'px:state-updated':
        applyState(msg.state)
        reply({ ok: true })
        return
      case 'px:screenshot-select':
        if (document.hidden || document.fullscreenElement) {
          reply({ ok: false })
          return
        }
        if (pendingShot) stopShot(pendingShot.id)
        clearTimeout(selectionTimer)
        overlay.dismiss()
        window.getSelection()?.removeAllRanges()
        // 临时注入可能还没完成首次状态读取，拿到偏好后才能打开编辑卡。
        void refreshState().then(() => {
          if (!runtimeState || document.hidden || document.fullscreenElement) return reply({ ok: false })
          screenshot.start(msg.id)
          reply({ ok: true })
        })
        return true
      case 'px:screenshot-viewport':
        reply(pendingShot?.id === msg.id && !document.hidden ? { viewport: readScreenshotViewport() } : {})
        return
      case 'px:screenshot-reading':
        if (pendingShot?.id === msg.id) {
          overlay.showOcr(msg.id, pendingShot.rect, { kind: 'reading' }, () => stopShot(msg.id))
        }
        reply({ ok: true })
        return
      case 'px:probe-video':
        reply({ ok: true, probe: probePageVideo(subtitles.getActiveSession()) })
        return
      case 'px:start-subtitle':
        if (!siteEnabled) {
          reply({ ok: false, error: '当前网站未启用字幕翻译。' })
          return
        }
        if (runtimeState?.provider !== msg.config.provider ||
            runtimeState.billingContext !== msg.config.billingContext) {
          reply({ ok: false, error: '翻译服务已切换，请重新确认后再翻译。' })
          return
        }
        reply(subtitles.start(msg.config))
        return
      case 'px:set-subtitle-display':
        subtitles.setDisplayMode(msg.mode)
        reply({ ok: true, session: subtitles.getActiveSession() })
        return
      case 'px:stop-subtitle':
        subtitles.stop()
        reply({ ok: true })
        return
    }
  })

  void refreshState()
}
