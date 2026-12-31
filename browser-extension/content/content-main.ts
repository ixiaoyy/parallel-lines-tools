import type { ContentMessage } from '../shared/messages.js'
import type { SiteRuntimeState } from '../shared/types.js'
import { readCurrentSelection } from './selection.js'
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
  })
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
          if (pendingShot?.id !== id || !siteEnabled) return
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
    runtimeState = state
    siteEnabled = state.siteEnabled
    if (!siteEnabled) {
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
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'px:get-site-state',
        origin: location.origin,
        host: location.host,
      })) as { ok?: boolean; state?: SiteRuntimeState } | undefined
      if (res?.ok && res.state) applyState(res.state)
    } catch {
      // 扩展重载后静默退出
    }
  }

  function scheduleSelectionCheck() {
    clearTimeout(selectionTimer)
    selectionTimer = window.setTimeout(() => {
      if (!siteEnabled || pointerDown || pendingShot) return
      const snap = readCurrentSelection(overlay.host)
      if (!snap) {
        // 清空选区时收起触发按钮（若正在查看译文卡片则按点击外部逻辑处理）
        if (overlay.isOpen()) overlay.dismiss()
        return
      }
      overlay.showTrigger(snap)
    }, 30)
  }

  document.addEventListener(
    'mousedown',
    (e) => {
      if (overlay.containsEventTarget(e.target) || subtitles.containsEventTarget(e.target) ||
          screenshot.containsEventTarget(e.target)) return
      if (pendingShot) stopShot(pendingShot.id)
      pointerDown = true
      if (overlay.isOpen()) overlay.dismiss()
    },
    true,
  )

  document.addEventListener(
    'mouseup',
    (e) => {
      pointerDown = false
      if (overlay.containsEventTarget(e.target) || subtitles.containsEventTarget(e.target) ||
          screenshot.containsEventTarget(e.target) || pendingShot) return
      scheduleSelectionCheck()
    },
    true,
  )

  document.addEventListener(
    'keyup',
    (e) => {
      if (overlay.containsEventTarget(e.target) || screenshot.containsEventTarget(e.target)) return
      if (e.key === 'Escape') {
        if (pendingShot) stopShot(pendingShot.id)
        if (overlay.handleEscape()) {
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      if (subtitles.containsEventTarget(e.target)) return
      // 方向键 + Shift 等键盘选字支持
      if (e.shiftKey || e.key.startsWith('Arrow')) {
        scheduleSelectionCheck()
      }
    },
    true,
  )

  window.addEventListener('pagehide', () => {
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
      case 'px:state-updated':
        applyState(msg.state)
        reply({ ok: true })
        return
      case 'px:screenshot-select':
        if (!siteEnabled || document.hidden || document.fullscreenElement) {
          reply({ ok: false })
          return
        }
        if (pendingShot) stopShot(pendingShot.id)
        clearTimeout(selectionTimer)
        overlay.dismiss()
        window.getSelection()?.removeAllRanges()
        screenshot.start(msg.id)
        reply({ ok: true })
        return
      case 'px:screenshot-viewport':
        reply(pendingShot?.id === msg.id && !document.hidden ? { viewport: readScreenshotViewport() } : {})
        return
      case 'px:screenshot-reading':
        if (pendingShot?.id === msg.id && siteEnabled) {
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
