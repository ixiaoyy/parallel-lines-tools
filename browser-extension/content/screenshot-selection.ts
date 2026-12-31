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
    background:rgba(12,23,42,.36); outline:none; overflow:hidden; }
  .stage.drawing { background:transparent; }
  .stage.moving { cursor:move; }
  .box { position:absolute; pointer-events:none; outline:2px solid #409eff;
    box-shadow:0 0 0 100vmax rgba(12,23,42,.36); border-radius:2px; }
  .hint { position:absolute; top:14px; left:50%; transform:translateX(-50%);
    background:#172946; color:white; padding:6px 11px; border-radius:8px;
    font:13px/1.5 system-ui,sans-serif; white-space:nowrap; pointer-events:none; }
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
    hint.textContent = '框选文字 · 按住空格移动'
    stage.append(box, hint)
    shadow.append(style, stage)
    document.documentElement.append(host)
    stage.focus({ preventScroll: true })

    let start: { x: number; y: number; pointer: number; viewport: ScreenshotViewport } | null = null
    let lastX = 0, lastY = 0, endX = 0, endY = 0
    let moving = false

    /** 同时移动两端并限制到视口。保留原拖动方向，松开空格后仍可调节活动端。 */
    function area(event: PointerEvent): ScreenshotRect {
      const anchor = start!
      const x = Math.min(innerWidth, Math.max(0, event.clientX))
      const y = Math.min(innerHeight, Math.max(0, event.clientY))
      if (moving) {
        const dx = Math.max(-Math.min(anchor.x, endX), Math.min(x - lastX, innerWidth - Math.max(anchor.x, endX)))
        const dy = Math.max(-Math.min(anchor.y, endY), Math.min(y - lastY, innerHeight - Math.max(anchor.y, endY)))
        anchor.x += dx
        anchor.y += dy
        endX += dx
        endY += dy
      } else {
        // 平移碰到边界时鼠标可能离开活动端；单纯松手不能令选框跳变。
        if (x !== lastX) endX = x
        if (y !== lastY) endY = y
      }
      lastX = x
      lastY = y
      return {
        left: Math.min(anchor.x, endX), top: Math.min(anchor.y, endY),
        right: Math.max(anchor.x, endX), bottom: Math.max(anchor.y, endY),
      }
    }
    stage.addEventListener('pointerdown', (event) => {
      if (!event.isTrusted || event.button !== 0 || start) return
      event.preventDefault()
      start = { x: event.clientX, y: event.clientY, pointer: event.pointerId, viewport: readScreenshotViewport() }
      lastX = endX = event.clientX
      lastY = endY = event.clientY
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
      stage.classList.toggle('drawing', r.right > r.left && r.bottom > r.top)
      box.hidden = false
    }, { signal })
    stage.addEventListener('pointerup', (event) => {
      if (!event.isTrusted || start?.pointer !== event.pointerId) return
      const r = area(event)
      const viewport = start.viewport
      start = null
      moving = false
      stage.classList.remove('moving', 'drawing')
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
    // 仅框选期间接管空格，避免网页翻页或视频播放令画面偏离已选区域。
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Space' && !event.altKey && !event.metaKey && !event.ctrlKey && !event.isComposing) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (start && !box.hidden && !event.repeat) {
          moving = true
          stage.classList.add('moving')
        }
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        this.cancel()
      }
    }, { capture: true, signal })
    window.addEventListener('keyup', event => {
      if (event.code !== 'Space' || !moving) return
      event.preventDefault()
      event.stopImmediatePropagation()
      moving = false
      stage.classList.remove('moving')
    }, { capture: true, signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel() }, { signal })
  }
}
