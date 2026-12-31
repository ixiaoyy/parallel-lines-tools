import type { ScreenshotRect, ScreenshotViewport } from '../shared/screenshot.js'

export function readScreenshotViewport(): ScreenshotViewport {
  const visual = window.visualViewport
  return {
    width: innerWidth, height: innerHeight, x: scrollX, y: scrollY, dpr: devicePixelRatio,
    scale: visual?.scale ?? 1, offsetX: visual?.offsetLeft ?? 0, offsetY: visual?.offsetTop ?? 0,
  }
}

const FRAME_STYLE = `
  :host { all:initial; position:fixed; inset:0; display:block; z-index:2147483647 }
  .stage { position:absolute; inset:0; cursor:crosshair; touch-action:none; user-select:none;
    background:rgba(12,23,42,.32); outline:none; }
  .box { position:absolute; pointer-events:none; border:2px solid #5b9aff;
    border-radius:4px; background:rgba(91,154,255,.10); box-sizing:border-box; }
  .hint { position:absolute; top:14px; left:50%; transform:translateX(-50%);
    background:#172946; color:white; padding:6px 11px; border-radius:8px;
    font:13px/1.5 system-ui,sans-serif; pointer-events:none; }
  [hidden] { display:none; }
`

/** 一次主动框选。只返回坐标，不读取图片、像素或页面上的文字。 */
export class ScreenshotSelection {
  private host: HTMLDivElement | null = null
  private abort: AbortController | null = null
  private activeId: string | null = null

  constructor(
    private readonly onSelection: (id: string, rect: ScreenshotRect, viewport: ScreenshotViewport) => void,
    private readonly onCancel: (id: string) => void,
  ) {}

  containsEventTarget(target: EventTarget | null): boolean {
    return this.host !== null && target === this.host
  }

  cancel(): void {
    const id = this.activeId
    this.remove()
    if (id) this.onCancel(id)
  }

  private remove(): void {
    this.abort?.abort()
    this.abort = null
    this.activeId = null
    this.host?.remove()
    this.host = null
  }

  start(id: string): void {
    this.cancel()
    this.activeId = id
    const controller = new AbortController()
    this.abort = controller
    const signal = controller.signal
    const host = document.createElement('div')
    this.host = host
    host.id = 'px-screenshot-selection'
    const shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = FRAME_STYLE
    const stage = document.createElement('div')
    stage.className = 'stage'
    stage.tabIndex = -1
    const box = document.createElement('div')
    box.className = 'box'
    box.hidden = true
    const hint = document.createElement('span')
    hint.className = 'hint'
    hint.textContent = '框选文字'
    stage.append(box, hint)
    shadow.append(style, stage)
    document.documentElement.append(host)
    stage.focus({ preventScroll: true })

    let start: { x: number; y: number; pointer: number; viewport: ScreenshotViewport } | null = null
    function area(event: PointerEvent): ScreenshotRect {
      const x = Math.min(innerWidth, Math.max(0, event.clientX))
      const y = Math.min(innerHeight, Math.max(0, event.clientY))
      return {
        left: Math.min(start!.x, x), top: Math.min(start!.y, y),
        right: Math.max(start!.x, x), bottom: Math.max(start!.y, y),
      }
    }
    stage.addEventListener('pointerdown', (event) => {
      if (!event.isTrusted || event.button !== 0 || start) return
      event.preventDefault()
      start = { x: event.clientX, y: event.clientY, pointer: event.pointerId, viewport: readScreenshotViewport() }
      stage.setPointerCapture(event.pointerId)
      hint.hidden = true
    }, { signal })
    stage.addEventListener('pointermove', (event) => {
      if (!event.isTrusted || start?.pointer !== event.pointerId) return
      const r = area(event)
      Object.assign(box.style, {
        left: `${r.left}px`, top: `${r.top}px`,
        width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px`,
      })
      box.hidden = false
    }, { signal })
    stage.addEventListener('pointerup', (event) => {
      if (!event.isTrusted || start?.pointer !== event.pointerId) return
      const r = area(event)
      const viewport = start.viewport
      start = null
      if (r.right - r.left < 8 || r.bottom - r.top < 8) {
        box.hidden = true
        hint.hidden = false
        return
      }
      this.remove()
      this.onSelection(id, r, viewport)
    }, { signal })
    stage.addEventListener('pointercancel', () => this.cancel(), { signal })
    stage.addEventListener('wheel', event => event.preventDefault(), { passive: false, signal })
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        this.cancel()
      }
    }, { capture: true, signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel() }, { signal })
  }
}
