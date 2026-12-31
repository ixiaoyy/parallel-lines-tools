import { MAX_DOM_SELECTION_BYTES, classifySelection, detectSourceLanguage, utf8ByteLength } from '../shared/languages.js'
import type { LookupKind } from '../shared/types.js'
import { normalizeVocabSentence, vocabularySegmenter } from '../shared/vocab-context.js'

export interface SelectionSnapshot {
  text: string
  kind: LookupKind
  sourceLang: string
  languageHint: string
  sourceSentence?: string
  overflow: boolean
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

const EXCLUDED_SELECTOR =
  'script,style,noscript,svg,iframe,template,form,input,select,textarea,button,option,object,embed,canvas,video,audio,[hidden],[inert],[aria-hidden="true"],[role="textbox"],[role="searchbox"]'

const PARAGRAPH_SELECTOR = 'p,div,li,td,th,blockquote,pre,h1,h2,h3,h4,h5,h6,section,article,figcaption,dt,dd'

function isHiddenElement(el: Element): boolean {
  if (el.matches(EXCLUDED_SELECTOR) || (el as HTMLElement).isContentEditable) return true
  const css = getComputedStyle(el)
  return (
    css.display === 'none' ||
    css.visibility !== 'visible' ||
    css.opacity === '0' ||
    css.contentVisibility === 'hidden' ||
    css.clipPath === 'inset(50%)' ||
    css.clip === 'rect(0px, 0px, 0px, 0px)'
  )
}

function isAllowedElement(el: Element): boolean {
  for (let current: Element | null = el; current; current = current.parentElement) {
    if (isHiddenElement(current)) return false
  }
  return true
}

/** 找到选区真正落在的原句；仅取同一可见段落，不扫整页或猜同词出现的位置。 */
function readSourceSentence(selection: Range, parent: Element, language: string): string | undefined {
  const paragraph = parent.closest(PARAGRAPH_SELECTOR)
  if (!paragraph) return undefined
  const pieces: string[] = []
  let remainingNodes = 512
  let size = 0
  let start = -1
  let end = -1
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (--remainingNodes < 0) return NodeFilter.FILTER_REJECT
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT
      if (isHiddenElement(node)) return NodeFilter.FILTER_REJECT
      if (node.matches(PARAGRAPH_SELECTOR)) {
        pieces.push('\n')
        size++
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })
  const probe = document.createRange()
  for (let node = walker.nextNode(); node && remainingNodes >= 0; node = walker.nextNode()) {
    if (node instanceof HTMLBRElement) {
      pieces.push('\n')
      size++
    } else if (node instanceof Text) {
      probe.selectNodeContents(node)
      if (!probe.getClientRects().length) continue
      if (size + node.length > 8192) return undefined
      if (selection.intersectsNode(node)) {
        const from = selection.startContainer === node ? selection.startOffset : 0
        const to = selection.endContainer === node ? selection.endOffset : node.length
        if (to > from) {
          if (start < 0) start = size + from
          end = size + to
        }
      }
      // 保持偏移不变；真正的视觉换行由 <br> 和段落边界记录。
      pieces.push(node.data.replace(/[\r\n\t]/g, ' '))
      size += node.length
    }
  }
  if (remainingNodes < 0 || start < 0 || end <= start) return undefined
  const text = pieces.join('')
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const nextLine = text.indexOf('\n', start)
  if (nextLine !== -1 && end > nextLine) return undefined
  const line = text.slice(lineStart, nextLine === -1 ? text.length : nextLine)
  for (const { segment, index } of vocabularySegmenter(language, 'sentence').segment(line)) {
    if (lineStart + index <= start && lineStart + index + segment.length >= end) {
      return normalizeVocabSentence(segment)
    }
  }
  return undefined
}

/** 仅提取当前选区内的可见纯文本并保留分段，跳过表单、可编辑区与隐藏节点。 */
export function readCurrentSelection(shadowHost: Element | null): SelectionSnapshot | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null

  const active = document.activeElement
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
  if (shadowHost && (shadowHost.contains(ancestor) || ancestor === shadowHost)) {
    return null
  }

  const parentEl =
    ancestor.nodeType === Node.ELEMENT_NODE ? (ancestor as Element) : ancestor.parentElement
  if (!parentEl || !isAllowedElement(parentEl)) return null

  let budget = 25000
  let totalLen = 0
  let overflow = false
  const parts: string[] = []
  let previousBlock: Element | null = null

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
        if (node instanceof Element && isHiddenElement(node)) return NodeFilter.FILTER_REJECT
        return NodeFilter.FILTER_ACCEPT
      },
    },
  )

  let node: Node | null = ancestor
  while (node && !overflow) {
    if (node instanceof HTMLBRElement) {
      parts.push('\n')
    } else if (node instanceof Text && node.parentElement) {
      const start = range.startContainer === node ? range.startOffset : 0
      const end = range.endContainer === node ? range.endOffset : node.length
      if (end > start) {
        const sub = document.createRange()
        sub.setStart(node, start)
        sub.setEnd(node, end)
        if (!sub.collapsed && sub.getClientRects().length > 0) {
          const line = node.data.slice(start, end).replace(/[ \t\r\n]+/g, ' ')
          const block = node.parentElement.closest(PARAGRAPH_SELECTOR)
          if (block !== previousBlock && parts.length > 0) parts.push('\n')
          previousBlock = block
          parts.push(line)
          totalLen += utf8ByteLength(line)
          if (totalLen > MAX_DOM_SELECTION_BYTES) overflow = true
        }
      }
    }
    node = walker.nextNode()
  }

  const text = parts.join('').replace(/ *\n[ \n]*/g, '\n').trim()
  if (!text) return null

  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 || r.height > 0)
  const targetRect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect()
  const bounds = range.getBoundingClientRect()
  if (!targetRect || (targetRect.width === 0 && targetRect.height === 0)) return null

  const kind = classifySelection(text)
  const languageHint = parentEl.closest('[lang]')?.getAttribute('lang') || ''
  return {
    text,
    kind,
    sourceLang: detectSourceLanguage(text),
    languageHint,
    sourceSentence: kind === 'word' && !overflow ? readSourceSentence(range, parentEl, languageHint) : undefined,
    overflow: overflow || utf8ByteLength(text) > MAX_DOM_SELECTION_BYTES,
    anchorRect: {
      left: targetRect.left,
      right: targetRect.right,
      top: targetRect.top,
      bottom: targetRect.bottom,
    },
    cardRect: {
      left: bounds.left,
      right: bounds.right,
      top: bounds.top,
      bottom: bounds.bottom,
    },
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
