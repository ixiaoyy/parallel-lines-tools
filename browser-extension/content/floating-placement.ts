import type { SelectionSnapshot } from './selection.js'
import type { SubtitleWordArea } from './subtitle-words.js'

const gap = 10
const margin = 12
interface Position { x: number; y: number }

function clamp(value: number, max: number): number {
  return Math.max(margin, Math.min(value, max - margin))
}

/** 选区内复用浮层坐标，换选区即丢弃；不在页面之间记录阅读位置。 */
export class FloatingPlacement {
  private manual?: Position
  private dragged = false
  private side?: 'above' | 'below'
  private drag?: AbortController
  private follow?: AbortController
  private readingLayer?: AbortController
  private viewportWidth = 0
  private viewportHeight = 0

  reset(): void {
    this.readingLayer?.abort()
    this.readingLayer = undefined
    this.follow?.abort()
    this.follow = undefined
    this.drag?.abort()
    this.drag = undefined
    this.manual = undefined
    this.dragged = false
    this.side = undefined
  }

  /** 网页原生模态框和全屏阅读区在普通图层之上。只把扩展自己的宿主放入选区所属容器。 */
  mountForSelection(host: HTMLElement, range: Range, dismiss: () => void): void {
    let node = range.commonAncestorContainer
    // 顶层弹窗或全屏容器包含的是组件宿主，不是组件内部的文字节点。
    let root = node.getRootNode()
    while (root instanceof ShadowRoot) {
      node = root.host
      root = node.getRootNode()
    }
    const source = node instanceof Element ? node : node.parentElement
    const dialog = source?.closest('dialog:modal')
    const parent = dialog ?? document.fullscreenElement
    if (!(parent instanceof HTMLElement) || parent === document.documentElement || !parent.contains(node)) return
    if (host.parentElement !== parent) parent.append(host)
    const control = this.readingLayer = new AbortController()
    const { signal } = control
    document.addEventListener('fullscreenchange', dismiss, { signal })
    if (!(dialog instanceof HTMLDialogElement)) return

    // 保留浏览器输入控件自己的按键；其他情况由现有 keyup 按菜单、翻译卡、原弹窗逐层退出。
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
          event.target.closest('input,textarea,select,[role="textbox"],[role="searchbox"]'))) return
      event.preventDefault()
    }, { capture: true, signal })

    // 有的站点直接移除弹窗而不触发 close，置顶和拖动过的卡片也必须同步清理。
    const observer = new MutationObserver(() => {
      if (!dialog.isConnected || !dialog.open || host.parentElement !== dialog) dismiss()
    })
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'], childList: true })
    for (let el = dialog.parentElement; el; el = el.parentElement) {
      observer.observe(el, { childList: true })
    }
    signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  }

  /** 仅网页选区监听滚动。合并同一帧的移动，关闭或拖动时释放监听，置顶时暂停。 */
  track(range: Range, reposition: () => void): void {
    const control = new AbortController()
    this.follow = control
    const { signal } = control
    let frame: number | undefined
    const listen = (target: Window | ShadowRoot, anchor: Node) => target.addEventListener('scroll', event => {
      if (this.manual || frame !== undefined) return
      if (event.target instanceof Element && !event.target.contains(anchor)) return
      frame = requestAnimationFrame(() => {
        frame = undefined
        if (!this.manual) reposition()
      })
    }, { capture: true, passive: true, signal })
    // 组件内部滚动不跨越组件边界；沿当前选区逐层监听，关闭时一起释放。
    let anchor = range.commonAncestorContainer
    let root = anchor.getRootNode()
    while (root instanceof ShadowRoot) {
      listen(root, anchor)
      anchor = root.host
      root = anchor.getRootNode()
    }
    listen(window, anchor)
    signal.addEventListener('abort', () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
    }, { once: true })
  }

  /** 手动定位的卡片只在窗口缩放时收回边界，不再随选区移动。 */
  get anchored(): boolean {
    return !this.manual
  }

  /** 置顶时锁住当前可见位置，避免换引擎或切换对照时回到选区。 */
  pin(box: HTMLElement): void {
    const { left, top } = box.getBoundingClientRect()
    this.manual = { x: left, y: top }
  }

  /** 取消置顶时恢复跟随；手动拖动过的卡片保留用户选择的位置。 */
  unpin(): void {
    if (!this.dragged) this.manual = undefined
  }

  /** 仅允许拖动空白标题栏，不截获语言选择、收藏、复制和正文选字。 */
  enableDrag(box: HTMLElement, closeMenus: () => void): void {
    const head = box.querySelector<HTMLElement>('.px-card-head, .px-word-head')
    head?.addEventListener('pointerdown', event => {
      if (!event.isTrusted || event.button !== 0 || !event.isPrimary ||
          !(event.target instanceof Element) || event.target.closest('button,select,.px-lang-menu')) return
      event.preventDefault()
      closeMenus()
      this.drag?.abort()
      const control = new AbortController()
      this.drag = control
      const { signal } = control
      const rect = box.getBoundingClientRect()
      const finish = () => {
        control.abort()
        head.classList.remove('dragging')
      }
      head.setPointerCapture(event.pointerId)
      head.addEventListener('lostpointercapture', finish, { signal })
      window.addEventListener('blur', finish, { signal })
      // 快速拖出标题栏时某些浏览器只派发最后一次抬起坐标。
      const moveToPointer = (move: PointerEvent) => {
        if (move.pointerId !== event.pointerId) return
        const dx = move.clientX - event.clientX
        const dy = move.clientY - event.clientY
        if (!head.classList.contains('dragging') && Math.hypot(dx, dy) < 3) return
        head.classList.add('dragging')
        const x = clamp(rect.left + dx, innerWidth - rect.width)
        const y = clamp(rect.top + dy, innerHeight - rect.height)
        this.follow?.abort()
        this.follow = undefined
        this.dragged = true
        this.manual = { x, y }
        moveTo(box, x, y)
      }
      const options = { signal, capture: true }
      window.addEventListener('pointermove', moveToPointer, options)
      window.addEventListener('pointerup', end => {
        if (end.pointerId !== event.pointerId) return
        moveToPointer(end)
        finish()
      }, options)
      window.addEventListener('pointercancel', end => {
        if (end.pointerId === event.pointerId) finish()
      }, options)
    })
  }

  /** 给原文和字幕留间距；卡片长于可见空间时优先滚动内容，不让工具栏跑出屏幕。 */
  place(box: HTMLElement, snapshot: SelectionSnapshot, area: SubtitleWordArea | null): void {
    const rect = snapshot.cardRect
    box.style.maxHeight = ''
    const sentence = box.querySelector<HTMLElement>('.px-sentence')
    // 临时解除高度限制会让浏览器把滚动位置夹回顶部，先记录正在读的区段。
    const previousTop = sentence?.scrollTop ?? 0
    const previousHeight = sentence?.clientHeight ?? 0
    if (sentence) sentence.style.maxHeight = ''
    const { width, height } = box.getBoundingClientRect()
    const bottom = innerHeight - margin
    const above = (area?.top ?? rect.top) - gap - margin
    const below = bottom - (area?.bottom ?? rect.bottom) - gap
    // 截图编辑包含语种栏和多行输入；空间不足时允许覆盖部分选框，保留可操作的编辑区。
    const panes = box.querySelectorAll('.px-reading > .px-result,.px-reading > .px-original').length
    // 对照或展开原文时，为各区保留标题和可独立阅读的正文。
    let preferred = box.classList.contains('px-ocr-card') ? 300 : panes > 1 ? 150 + panes * 96 : 168
    // 给词头、释义和至少两行原句留空间；很长的词典释义仍由外层滚动阅读。
    const body = sentence?.closest<HTMLElement>('.px-definition')
    const row = sentence ? parseFloat(getComputedStyle(sentence).lineHeight) : 0
    const before = body && sentence ? sentence.offsetTop - body.offsetTop : 0
    if (body && sentence) {
      const needed = before + Math.min(row * 2, sentence.clientHeight) + 3
      preferred = Math.max(preferred, Math.min(310, box.offsetHeight - body.offsetHeight + needed))
    }
    const minRoom = Math.min(height, preferred)
    const resized = innerWidth !== this.viewportWidth || innerHeight !== this.viewportHeight
    this.viewportWidth = innerWidth
    this.viewportHeight = innerHeight
    const idealLeft = rect.left + Math.max(0, (rect.right - rect.left - width) / 2)
    let x = clamp(idealLeft, innerWidth - width)
    let y: number

    if (this.manual) {
      x = clamp(this.manual.x, innerWidth - width)
      // 用户缩小窗口时先让原有内容完整可见；正常回包只扩展可用高度，不推走拖动点。
      y = clamp(this.manual.y, innerHeight - (resized ? height : minRoom))
      if (resized) this.manual = { x, y }
      box.style.maxHeight = Math.max(0, bottom - y) + 'px'
    } else if (!area && Math.max(above, below) < Math.min(height, 240) &&
               Math.max(rect.left, innerWidth - rect.right) >= width + gap + margin) {
      // 跨行选区或横向窄列优先利用侧边留白。
      x = rect.left >= width + gap + margin ? rect.left - gap - width : rect.right + gap
      y = clamp(rect.top, innerHeight - height)
    } else {
      const available = this.side === 'above' ? above : below
      if (!this.side || available < minRoom) {
        const needed = Math.max(height, 216)
        this.side = area ? above >= needed || above >= below ? 'above' : 'below'
          : below >= needed || below >= above ? 'below' : 'above'
      }
      const room = this.side === 'above' ? above : below
      if (room >= minRoom) box.style.maxHeight = Math.floor(room) + 'px'
      const actual = box.getBoundingClientRect().height
      const top = this.side === 'above'
        ? (area?.top ?? rect.top) - gap - actual
        : (area?.bottom ?? rect.bottom) + gap
      y = clamp(top, innerHeight - actual)
    }
    if (body && sentence) {
      // 有原句译文时尽量为它留一整行，不让工具栏把第一行切成两半。
      const translation = sentence.nextElementSibling
      const reserve = translation ? parseFloat(getComputedStyle(translation).lineHeight) + 2 : 0
      const available = body.clientHeight - before - 2
      const rows = Math.floor((available - (available >= row * 2 + reserve ? reserve : 0)) / row)
      if (rows >= 2 && rows * row < sentence.clientHeight - 1) sentence.style.maxHeight = rows * row + 'px'
      sentence.scrollTop = previousTop
      if (resized || sentence.clientHeight < previousHeight) revealSentenceWord(sentence)
    }
    moveTo(box, x, y)
    fitMenu(box)
  }
}

/** 只滚动词卡中的原句，窗口变窄时优先照顾键盘正在浏览的词，不滚动网页。 */
export function revealSentenceWord(line: HTMLElement): void {
  if (line.scrollHeight <= line.clientHeight) return
  const mark = line.querySelector<HTMLElement>('[data-offset]:focus-visible') ?? line.querySelector<HTMLElement>('[aria-current]')
  if (!mark) return
  const bounds = line.getBoundingClientRect()
  const word = mark.getBoundingClientRect()
  if (!bounds.height || (word.top >= bounds.top && word.bottom <= bounds.bottom)) return
  const row = parseFloat(getComputedStyle(line).lineHeight)
  const y = line.scrollTop + (word.top - bounds.top) * line.offsetHeight / bounds.height
  line.scrollTop = Math.max(0, Math.floor(y / row) - 1) * row
}

/** 具有 transform 的原生弹窗会改变固定定位的基准，按实际浮层原点和缩放换算回局部坐标。 */
function moveTo(box: HTMLElement, x: number, y: number): void {
  const root = box.getRootNode()
  const layer = box.parentElement
  if (layer && root instanceof ShadowRoot && root.host.parentElement !== document.documentElement) {
    const rect = layer.getBoundingClientRect()
    if (rect.width && rect.height) {
      x = (x - rect.left) * layer.offsetWidth / rect.width
      y = (y - rect.top) * layer.offsetHeight / rect.height
    }
  }
  box.style.left = Math.round(x) + 'px'
  box.style.top = Math.round(y) + 'px'
}

/** 紧邻划选结束的一侧；边缘空间不足时，向选区外侧避让。 */
export function positionTrigger(box: HTMLElement, snapshot: SelectionSnapshot): void {
  const rect = snapshot.anchorRect
  const { width, height } = box.getBoundingClientRect()
  const left = snapshot.anchorLeft
  const side = left ? rect.left - gap - width : rect.right + gap
  if (side >= margin && side + width <= innerWidth - margin) {
    moveTo(box, side, clamp(rect.top - 4, innerHeight - height))
    return
  }
  const above = rect.top - gap - height
  const below = rect.bottom + gap
  const preferAbove = snapshot.focusStart ? above >= margin : below + height > innerHeight - margin
  const x = clamp(left ? rect.left : rect.right - width, innerWidth - width)
  moveTo(box, x, clamp(preferAbove ? above : below, innerHeight - height))
}

/** 菜单优先沿用原来的展开方向，空间不足就换侧或内部滚动，不覆盖开关本身。 */
function fitMenu(box: HTMLElement): void {
  const menu = box.querySelector<HTMLElement>('.px-engine-options, .px-lang-menu')
  const owner = box.querySelector<HTMLElement>('[aria-expanded="true"]')
  if (!menu || !owner) return
  const scroll = menu.scrollTop
  menu.style.maxHeight = menu.style.transform = ''
  const initial = menu.getBoundingClientRect()
  const button = owner.getBoundingClientRect()
  const inset = 8, gap = 4
  const above = button.top - inset - gap
  const below = innerHeight - inset - gap - button.bottom
  const prefersAbove = initial.bottom <= button.top
  const up = prefersAbove ? above >= initial.height || above > below
    : below < initial.height && above > below
  const room = up ? above : below
  // 宿主弹窗可能有缩放。视口中测出的距离须换算成菜单自己的 CSS 坐标。
  const sx = initial.width / menu.offsetWidth || 1
  const sy = initial.height / menu.offsetHeight || 1
  if (initial.height > room) menu.style.maxHeight = Math.max(0, Math.floor(room / sy)) + 'px'
  const bounds = menu.getBoundingClientRect()
  const dx = Math.max(0, inset - bounds.left) + Math.min(0, innerWidth - inset - bounds.right)
  const dy = up ? button.top - gap - bounds.bottom : button.bottom + gap - bounds.top
  menu.style.transform = 'translate(' + dx / sx + 'px,' + dy / sy + 'px)'
  if (scroll) menu.scrollTop = scroll
}
