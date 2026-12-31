import { MAX_DOM_SELECTION_BYTES, classifySelection, detectSourceLanguage, utf8ByteLength, vocabularySegmenter } from '../shared/languages.js'
import type { LookupKind } from '../shared/types.js'
import { normalizeVocabSentence, sentenceOffset } from '../shared/vocab-context.js'

export interface SelectionSnapshot {
  text: string
  kind: LookupKind
  sourceLang: string
  languageHint: string
  sentenceHint?: string
  /** 仅本次词卡内定位行内语言，不随收藏或翻译请求发送。 */
  inlineLanguages?: Array<{ start: number; end: number; hint: string }>
  sourceSentence?: string
  wordOffset?: number
  table?: { rows: number; columns: number; heading: boolean }
  formatting?: { tabSize: string; wrap: boolean }
  overflow: boolean
  /** 只在内容脚本内跟随选区，不进入翻译或收藏请求。 */
  range?: Range
  focusStart?: boolean
  anchorLeft?: boolean
  anchorRect: {
    left: number
    right: number
    top: number
    bottom: number
  }
  cardRect: {
    left: number
    right: number
    top: number
    bottom: number
  }
}

/** 混合语种词卡只采用与文字相符的已支持语言代码。无明确标记或语种冲突时保留引擎自动检测。 */
export function markedWordLanguage(snapshot: SelectionSnapshot): string {
  if (!snapshot.inlineLanguages?.length || snapshot.sourceLang === 'auto') return 'auto'
  const base = snapshot.languageHint.trim().toLowerCase().split(/[-_]/)[0]
  return base === snapshot.sourceLang.split('-')[0] ? snapshot.sourceLang : 'auto'
}

const EXCLUDED_SELECTOR =
  'script,style,noscript,svg,iframe,template,form,input,select,textarea,button,option,object,embed,canvas,video,audio,[hidden],[inert],[aria-hidden="true"],[role="textbox"],[role="searchbox"]'

const RUBY_ANNOTATION = 'ruby rt,ruby rp'
const PARAGRAPH_SELECTOR = 'p,div,li,td,th,blockquote,pre,h1,h2,h3,h4,h5,h6,section,article,figcaption,dt,dd'

function isHiddenElement(el: Element): boolean {
  if (el.matches(EXCLUDED_SELECTOR) || (el as HTMLElement).isContentEditable) return true
  const css = getComputedStyle(el)
  if (css.display === 'none' || css.visibility !== 'visible' || css.opacity === '0' ||
      css.contentVisibility === 'hidden') return true
  // 辅助阅读文本常被裁成空矩形或放在文档起点以外；不能只根据 Range 有布局矩形就取出正文。
  if (css.clipPath === 'inset(50%)' || css.clipPath === 'inset(100%)') return true
  if (css.position === 'absolute' || css.position === 'fixed') {
    if (css.clip.startsWith('rect(')) {
      const [top, right, bottom, left] = css.clip.slice(5, -1).split(',').map(Number.parseFloat)
      if (right <= left || bottom <= top) return true
    }
    const rect = el.getBoundingClientRect()
    const fixed = css.position === 'fixed'
    // 零尺寸定位层仍可能承载可见的子元素，只有非空盒子落在文档外才能按位置排除。
    if ((rect.width > 0 && rect.right + (fixed ? 0 : scrollX) <= 0) ||
        (rect.height > 0 && rect.bottom + (fixed ? 0 : scrollY) <= 0)) return true
  }
  // 行内和 contents 元素本身没有可用的盒尺寸。只排除限制溢出、内容区为零或仅剩 1px 的盒子。
  if (css.display === 'inline' || css.display === 'contents') return false
  return ((css.overflowX === 'hidden' || css.overflowX === 'clip') && (css.width === '0px' || el.clientWidth <= 1)) ||
    ((css.overflowY === 'hidden' || css.overflowY === 'clip') && (css.height === '0px' || el.clientHeight <= 1))
}

/** 只沿选区已有祖先向外核对宿主的可见性和语言，不枚举页面中的其他组件。 */
function enclosingElement(el: Element): Element | null {
  if (el.parentElement) return el.parentElement
  const root = el.getRootNode()
  return root instanceof ShadowRoot && root.mode === 'open' ? root.host : null
}

function selectionLanguage(el: Element): string | undefined {
  let hint: string | null = null
  for (let current: Element | null = el; current; current = enclosingElement(current)) {
    if (isHiddenElement(current)) return
    hint ??= current.getAttribute('lang')
  }
  return hint ?? ''
}

/** 以用户事件的实际起点确定选区归属。组件不开放选区接口时不回退到其他页面文字。 */
export function selectionScope(event: Event): Node {
  const origin = event.composedPath()[0]
  return origin instanceof Node ? origin.getRootNode() : document
}

export function scopedSelection(scope: Node): Selection | null {
  if (scope === document) return window.getSelection()
  if (!(scope instanceof ShadowRoot) || scope.mode !== 'open' || !scope.host.isConnected) return null
  const root = scope as ShadowRoot & { getSelection?: () => Selection | null }
  return root.getSelection?.() ?? null
}

interface TextEdge { node: Text; offset: number }

/** 按页面实际空白规则取当前文字片段。高亮代码之间的纯换行只有行高、没有宽度。 */
function visibleFragment(node: Text, range: Range) {
  if (range.collapsed || !node.parentElement) return
  const style = getComputedStyle(node.parentElement)
  if (style.userSelect === 'none' || style.fontSize === '0px') return
  const spaces = /^(pre|pre-wrap|break-spaces)$/.test(style.whiteSpace)
  const breaks = spaces || style.whiteSpace === 'pre-line'
  let text = node.substringData(range.startOffset, range.endOffset - range.startOffset)
  // 软连字符只是浏览器的可选断行点，不能进入查词或原句偏移；源码和预格式内容保留字面值。
  if (!spaces && text.includes('\u00ad') && !node.parentElement.closest('pre,code,kbd,samp')) {
    text = text.replaceAll('\u00ad', '')
    if (!text) return
  }
  const lineOnly = breaks && /[\n\r]/.test(text) && !text.trim()
  for (const rect of range.getClientRects()) {
    if (rect.height > 0 && (rect.width > 0 || lineOnly)) {
      return {
        value: breaks ? text.replace(/\r\n?/g, '\n') : text.replace(/[\r\n]/g, ' '),
        breaks, formatting: spaces ? { tabSize: style.tabSize, wrap: style.whiteSpace !== 'pre' } : undefined,
      }
    }
  }
}

/** 从实际选词两端向外取可见上下文，不因长段落前部耗尽预算而丢弃后面的短句。 */
function readSourceSentence(
  first: TextEdge, last: TextEdge, selection: string, language: string,
): Pick<SelectionSnapshot, 'sourceSentence' | 'wordOffset' | 'sentenceHint' | 'inlineLanguages'> | undefined {
  // 单独选中注音时只查所选读音，不把它和下方的正文拼成虚假的原句。
  if (first.node.parentElement?.closest(RUBY_ANNOTATION)) return
  const paragraph = first.node.parentElement?.closest(PARAGRAPH_SELECTOR)
  if (!paragraph || paragraph !== last.node.parentElement?.closest(PARAGRAPH_SELECTOR)) return
  const selected = selection.trim()
  const radius = Math.floor((8192 - selection.length) / 2)
  if (!selected || radius < 1) return
  const probe = document.createRange()
  let remaining = 512
  const sentenceHint = selectionLanguage(paragraph) ?? ''
  type Fragment = { length: number; hint: string }
  const leftParts: Fragment[] = [], rightParts: Fragment[] = []

  // 只沿段落中的相邻节点前进，跳过隐藏子树。段落边界或可见换行才算完整边界。
  function side(edge: TextEdge, before: boolean, parts: Fragment[]) {
    let node: Node | null = edge.node
    let text = ''
    while (node && node !== paragraph) {
      if (--remaining < 0) return { text, clipped: true }
      if (node instanceof Text && node.parentElement) {
        const from = node === edge.node && !before ? edge.offset : 0
        const to = node === edge.node && before ? edge.offset : node.length
        const room = radius - text.length
        const start = before ? Math.max(from, to - room) : from
        const end = before ? to : Math.min(to, from + room)
        if (end > start) {
          probe.setStart(node, start)
          probe.setEnd(node, end)
          const chunk = visibleFragment(node, probe)?.value
          if (chunk) {
            const line = before ? chunk.lastIndexOf('\n') : chunk.indexOf('\n')
            const value = line < 0 ? chunk : before ? chunk.slice(line + 1) : chunk.slice(0, line)
            // 复用已检查可见性的片段，仅读取最近的语言标记，不再遍历页面或保存 DOM 节点。
            const hint = node.parentElement.closest('[lang]')?.getAttribute('lang') ?? sentenceHint
            parts.push({ length: value.length, hint })
            text = before ? value + text : text + value
            if (line >= 0) break
            if (start !== from || end !== to || text.length >= radius) return { text, clipped: true }
          }
        }
      } else if (node instanceof Element && !node.matches(RUBY_ANNOTATION) && !isHiddenElement(node)) {
        if (node instanceof HTMLBRElement || node.matches(PARAGRAPH_SELECTOR)) break
        const child: ChildNode | null = before ? node.lastChild : node.firstChild
        if (child) { node = child; continue }
      }
      // 内联元素边缘继续找相邻文字，但不能越过当前段落。
      while (node && node !== paragraph) {
        const sibling: ChildNode | null = before ? node.previousSibling : node.nextSibling
        if (sibling) { node = sibling; break }
        node = node.parentNode
      }
    }
    return { text, clipped: false }
  }

  const left = side(first, true, leftParts)
  const right = side(last, false, rightParts)
  const text = left.text + selection + right.text
  const start = left.text.length + selection.length - selection.trimStart().length
  // 整句按段落标记断句，不让局部外语词改变所在句的语种。
  const part = vocabularySegmenter(sentenceHint, 'sentence').segment(text).containing(start)
  if (!part || start + selected.length > part.index + part.segment.length) return
  // 扫描窗口截在句中时，分词器也会把窗口边缘视为句界，不能把残句当原句。
  if ((left.clipped && part.index === 0) || (right.clipped && part.index + part.segment.length === text.length)) return
  const sourceSentence = normalizeVocabSentence(part.segment)
  if (!sourceSentence) return
  // 将行内标记映射到折叠空白后的原句坐标，同一外语词可能被多个样式节点拆开。
  const inlineLanguages: NonNullable<SelectionSnapshot['inlineLanguages']> = []
  let cursor = -part.index
  for (const piece of [...leftParts.reverse(), { length: selection.length, hint: language }, ...rightParts]) {
    const from = Math.max(0, cursor)
    cursor += piece.length
    const to = Math.min(part.segment.length, cursor)
    if (piece.hint === sentenceHint || from >= to) continue
    const begin = sentenceOffset(part.segment, from)
    const end = sentenceOffset(part.segment, to)
    if (end <= begin) continue
    const prev = inlineLanguages.at(-1)
    if (prev?.end === begin && prev.hint === piece.hint) prev.end = end
    else inlineLanguages.push({ start: begin, end, hint: piece.hint })
  }
  return { sourceSentence, sentenceHint, inlineLanguages, wordOffset: sentenceOffset(part.segment, start - part.index) }
}

/** 只测量可见行，不重新读取原文。内嵌阅读区裁掉的行不能再用来定位。 */
export function selectionBounds(range: Range, focusStart = false): Pick<SelectionSnapshot, 'anchorRect' | 'cardRect'> | null {
  if (range.collapsed || !range.commonAncestorContainer.isConnected) return null
  let left = 0, top = 0, right = innerWidth, bottom = innerHeight
  const root = range.commonAncestorContainer
  for (let el = root instanceof Element ? root : root.parentElement;
       el && el !== document.documentElement; el = enclosingElement(el)) {
    const css = getComputedStyle(el)
    if (css.overflowX === 'visible' && css.overflowY === 'visible') continue
    if (el === document.scrollingElement || css.display === 'inline') continue
    const rect = el.getBoundingClientRect()
    if (css.overflowX !== 'visible') {
      left = Math.max(left, rect.left + el.clientLeft)
      right = Math.min(right, rect.left + el.clientLeft + el.clientWidth)
    }
    if (css.overflowY !== 'visible') {
      top = Math.max(top, rect.top + el.clientTop)
      bottom = Math.min(bottom, rect.top + el.clientTop + el.clientHeight)
    }
  }
  let anchorRect
  const cardRect = { left: right, right: left, top: bottom, bottom: top }
  for (const rect of range.getClientRects()) {
    if (!rect.width || !rect.height || rect.right <= left || rect.left >= right ||
        rect.bottom <= top || rect.top >= bottom) continue
    const visible = {
      left: Math.max(left, rect.left), right: Math.min(right, rect.right),
      top: Math.max(top, rect.top), bottom: Math.min(bottom, rect.bottom),
    }
    // 反向划选的活动端在首行，而非 DOM 顺序的最后一行。
    if (!focusStart || !anchorRect) anchorRect = visible
    cardRect.left = Math.min(cardRect.left, visible.left)
    cardRect.right = Math.max(cardRect.right, visible.right)
    cardRect.top = Math.min(cardRect.top, visible.top)
    cardRect.bottom = Math.max(cardRect.bottom, visible.bottom)
  }
  return anchorRect ? { anchorRect, cardRect } : null
}

/** 只比对网页选区的端点；选区被脚本取消、替换或折叠后旧按钮即失效。 */
export function matchesSelection(range: Range): boolean {
  const selection = scopedSelection(range.commonAncestorContainer.getRootNode())
  if (!selection?.rangeCount || selection.isCollapsed || range.collapsed) return false
  const current = selection.getRangeAt(0)
  return current.startContainer === range.startContainer && current.startOffset === range.startOffset &&
    current.endContainer === range.endContainer && current.endOffset === range.endOffset
}

/** 页面整段替换可能不派发 selectionchange。仅在按钮等待点击时观察端点和祖先的直接变化。 */
export function watchPendingSelection(range: Range, dismiss: () => void): () => void {
  const check = () => {
    if (!matchesSelection(range)) dismiss()
  }
  document.addEventListener('selectionchange', check)
  const observer = new MutationObserver(check)
  const ancestors = new Set<Node>()
  for (const endpoint of [range.startContainer, range.endContainer]) {
    for (let node: Node | null = endpoint; node && !ancestors.has(node);
         node = node instanceof ShadowRoot ? node.host : node.parentNode) {
      ancestors.add(node)
      observer.observe(node, node instanceof Text ? { characterData: true } : { childList: true })
    }
  }
  return () => {
    observer.disconnect()
    document.removeEventListener('selectionchange', check)
  }
}

/** 仅确认选中的格子本身构成同一张表的规则矩形；不读取周围内容或推断合并单元格。 */
function selectedTable(cells: HTMLTableCellElement[], text: string): SelectionSnapshot['table'] {
  if (!cells.length || !text.includes('\t')) return
  const rows = text.split('\n')
  const columns = rows[0].split('\t').length
  if (columns < 2 || rows.length * columns !== cells.length ||
      rows.some(row => row.split('\t').length !== columns)) return
  const owner = cells[0].closest('table')
  const firstColumn = cells[0].cellIndex
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    const column = i % columns
    if (cell.colSpan !== 1 || cell.rowSpan !== 1 || cell.cellIndex !== firstColumn + column ||
        cell.parentElement !== cells[i - column].parentElement || (!column && cell.closest('table') !== owner)) return
  }
  return { rows: rows.length, columns, heading: cells.slice(0, columns).every(cell => cell.tagName === 'TH') }
}

/** 仅提取当前选区内的可见纯文本并保留分段，跳过表单、可编辑区与隐藏节点。 */
export function readCurrentSelection(shadowHost: Element | null, scope: Node): SelectionSnapshot | null {
  const sel = scopedSelection(scope)
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null

  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      (active as HTMLElement).isContentEditable)
  ) {
    return null
  }

  const range = sel.getRangeAt(0)
  const ancestor = range.commonAncestorContainer
  if (!ancestor.isConnected || ancestor.getRootNode() !== scope) return null
  if (shadowHost && (shadowHost.contains(ancestor) || ancestor === shadowHost)) {
    return null
  }

  const parentEl =
    ancestor.nodeType === Node.ELEMENT_NODE ? (ancestor as Element) : ancestor.parentElement
  const languageHint = parentEl && selectionLanguage(parentEl)
  if (!parentEl || languageHint == null) return null

  let budget = 25000
  let totalLen = 0
  let overflow = false
  const parts: string[] = []
  let previousBlock: Element | null = null
  let formatting: SelectionSnapshot['formatting']
  let preserveBreaks = false
  const cells: HTMLTableCellElement[] = []
  let cell: HTMLTableCellElement | null = null
  let first: TextEdge | undefined, last: TextEdge | undefined

  const walker = document.createTreeWalker(
    ancestor,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (--budget < 0) {
          // 遍历未完成时禁止将前半段当作完整选区提交。
          overflow = true
          return NodeFilter.FILTER_REJECT
        }
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT
        // 跨过 ruby 时取正文。选区完全在读音内时，树根已经是注音或其后代，不过滤根本身。
        if (node instanceof Element && (node.matches(RUBY_ANNOTATION) || isHiddenElement(node))) {
          return NodeFilter.FILTER_REJECT
        }
        return NodeFilter.FILTER_ACCEPT
      },
    },
  )

  let node: Node | null = ancestor
  while (node && !overflow) {
    if (node instanceof HTMLTableCellElement && node !== ancestor) {
      // 只依据遍历到的选中单元格分列，包括空格位；不读取整表或补齐未选中的列。
      if (cell || parts.length) parts.push(cell?.parentElement === node.parentElement ? '\t' : '\n')
      cell = node
      cells.push(node)
      previousBlock = null
    } else if (node instanceof HTMLBRElement) {
      parts.push(cell?.contains(node) ? ' ' : '\n')
    } else if (node instanceof Text && node.parentElement) {
      const start = range.startContainer === node ? range.startOffset : 0
      const end = range.endContainer === node ? range.endOffset : node.length
      if (end > start) {
        const sub = document.createRange()
        sub.setStart(node, start)
        sub.setEnd(node, end)
        const part = visibleFragment(node, sub)
        if (part) {
          first ??= { node, offset: start }
          last = { node, offset: end }
          if (cell && !cell.contains(node)) cell = null
          // 跨单元格选区内的视觉换行留在当前列；单独选中格内文字仍按普通段落处理。
          let line = part.value
          if (cell) line = line.replace(/[ \t\n]+/g, ' ')
          else {
            preserveBreaks ||= part.breaks
            if (part.formatting) formatting ??= part.formatting
            else line = line.replace(/[ \t]+/g, ' ')
          }
          const block = node.parentElement.closest(PARAGRAPH_SELECTOR)
          if (block !== previousBlock && parts.length > 0 && (!cell || previousBlock)) parts.push(cell ? ' ' : '\n')
          previousBlock = block
          parts.push(line)
          totalLen += utf8ByteLength(line)
          if (totalLen > MAX_DOM_SELECTION_BYTES) overflow = true
        }
      }
    }
    node = walker.nextNode()
  }

  const raw = parts.join('')
  if (!raw.trim()) return null
  let text = raw
  let table: SelectionSnapshot['table']
  if (cells.length) {
    // 先核对矩形再决定是否去掉边界空白。首尾的 Tab 可能是确实选中的空单元格。
    text = raw.split('\n').map(row => row.split('\t').map(value => value.trim()).join('\t')).join('\n')
    table = selectedTable(cells, text)
    if (!table) text = text.trim()
  } else if (!formatting) text = raw.replace(preserveBreaks ? / *\n */g : / *\n[ \n]*/g, '\n').trim()
  if (cells.length || !/[\t\n]| {2}/.test(text)) formatting = undefined

  const focusStart = sel.focusNode === range.startContainer && sel.focusOffset === range.startOffset
  const bounds = selectionBounds(range, focusStart)
  if (!bounds) return null

  // 双向文字以活动端实际的插入位置为准。元素边界没有光标矩形时再用书写方向。
  const caret = range.cloneRange()
  caret.collapse(focusStart)
  const point = caret.getBoundingClientRect()
  const edge = bounds.anchorRect
  const anchorLeft = point.height && point.top < edge.bottom && point.bottom > edge.top
    ? Math.abs(point.left - edge.left) < Math.abs(point.left - edge.right)
    : focusStart !== (getComputedStyle(parentEl).direction === 'rtl')

  const sourceLang = detectSourceLanguage(text, languageHint)
  const kind = table ? 'translate' : classifySelection(text, sourceLang)
  if (kind === 'word') text = text.trim()
  return {
    text,
    kind,
    sourceLang,
    languageHint,
    table, formatting,
    ...(kind === 'word' && !overflow && first && last ? readSourceSentence(first, last, raw, languageHint) : undefined),
    overflow: overflow || utf8ByteLength(text) > MAX_DOM_SELECTION_BYTES,
    range: range.cloneRange(), focusStart, anchorLeft,
    ...bounds,
  }
}

/** 根据页面背景色与系统偏好自动判断是否采用深色浮层。 */
export function isPageDark(): boolean {
  const candidates = [document.body, document.documentElement]
  for (const el of candidates) {
    if (!el) continue
    const bg = getComputedStyle(el).backgroundColor
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
    if (!match) continue
    const alpha = match[4] !== undefined ? Number(match[4]) : 1
    if (alpha < 0.2) continue
    const r = Number(match[1])
    const g = Number(match[2])
    const b = Number(match[3])
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return luminance < 0.45
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}
