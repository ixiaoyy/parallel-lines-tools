import {
  ICON_BACK,
  ICON_BOOKMARK_FILLED,
  ICON_CHEVRON_RIGHT,
  ICON_CLOSE,
  ICON_SEARCH,
} from '../shared/icons.js'
import { formatDateGroup } from '../shared/languages.js'
import type { VocabItem } from '../shared/types.js'

export interface VocabViewProps {
  items: VocabItem[]
  identityScope: string | null
  onBack: () => void
  onClose: () => void
  onRemove: (id: string) => Promise<VocabItem | null>
  onRestore: (item: VocabItem) => Promise<boolean>
}

/** 02B 扩展弹窗 · 回看生词 */
export function renderVocabView(root: HTMLElement, props: VocabViewProps): void {
  let items = [...props.items]
  let query = ''
  let expandedId: string | null = items[0]?.id ?? null
  let lastRemoved: VocabItem | null = null

  function filteredItems(): VocabItem[] {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => {
      if (item.word.toLowerCase().includes(q)) return true
      if (item.senses.some((s) => s.meaning.toLowerCase().includes(q))) return true
      if (item.sourceSentence?.toLowerCase().includes(q)) return true
      if (item.example?.phrase.toLowerCase().includes(q)) return true
      if (item.example?.translation.toLowerCase().includes(q)) return true
      return false
    })
  }

  function draw(): void {
    root.replaceChildren()

    const head = document.createElement('header')
    head.className = 'px-head'
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'px-head-back'
    backBtn.setAttribute('aria-label', '返回')
    backBtn.innerHTML = ICON_BACK
    backBtn.addEventListener('click', props.onBack)

    const title = document.createElement('h1')
    title.className = 'px-head-title'
    title.textContent = '生词本'

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'px-head-close'
    closeBtn.setAttribute('aria-label', '关闭弹窗')
    closeBtn.innerHTML = ICON_CLOSE
    closeBtn.addEventListener('click', props.onClose)
    head.append(backBtn, title, closeBtn)

    const body = document.createElement('main')
    body.className = 'px-body'

    const searchWrap = document.createElement('div')
    searchWrap.className = 'px-search-box'
    searchWrap.innerHTML = ICON_SEARCH
    const searchInput = document.createElement('input')
    searchInput.type = 'search'
    searchInput.className = 'px-search-input'
    searchInput.placeholder = '搜索单词、释义或原句'
    searchInput.value = query
    searchInput.addEventListener('input', () => {
      query = searchInput.value
      renderList()
    })
    searchWrap.append(searchInput)

    const listHost = document.createElement('div')
    listHost.className = 'px-vocab-scroll'

    const undoHost = document.createElement('div')

    function renderUndo() {
      undoHost.replaceChildren()
      if (!lastRemoved) return
      const bar = document.createElement('div')
      bar.className = 'px-undo-bar'
      const text = document.createElement('span')
      text.textContent = `已移除「${lastRemoved.word}」`
      const undoBtn = document.createElement('button')
      undoBtn.type = 'button'
      undoBtn.textContent = '撤销'
      undoBtn.addEventListener('click', async () => {
        if (!lastRemoved) return
        const restored = lastRemoved
        lastRemoved = null
        const ok = await props.onRestore(restored)
        if (ok) {
          items.unshift(restored)
          expandedId = restored.id
        }
        renderList()
        renderUndo()
      })
      bar.append(text, undoBtn)
      undoHost.append(bar)
    }

    function renderList() {
      listHost.replaceChildren()
      if (!props.identityScope) {
        const empty = document.createElement('p')
        empty.className = 'px-helper-copy'
        empty.textContent = '请先登录平行线，或在设置中使用自己的 API。'
        listHost.append(empty)
        return
      }
      const visible = filteredItems()
      if (visible.length === 0) {
        const empty = document.createElement('p')
        empty.className = 'px-helper-copy'
        empty.textContent = query.trim()
          ? '没有找到匹配的生词。'
          : '查词后点击「记单词」，词条会保存在本机。'
        listHost.append(empty)
        return
      }

      const groups = new Map<string, VocabItem[]>()
      for (const item of visible) {
        const label = formatDateGroup(item.savedAt)
        const bucket = groups.get(label) ?? []
        bucket.push(item)
        groups.set(label, bucket)
      }

      let groupIndex = 0
      for (const [label, groupItems] of groups.entries()) {
        const section = document.createElement('section')
        const groupHead = document.createElement('div')
        groupHead.className = 'px-vocab-group-head'
        groupHead.innerHTML = `<span>${label} · ${groupItems.length} 个</span>${groupIndex === 0 ? '<span class="px-vocab-local">仅本机保存</span>' : ''}`
        section.append(groupHead)
        groupIndex++

        for (const item of groupItems) {
          const isExpanded = expandedId === item.id
          const card = document.createElement('article')
          card.className = `px-vocab-card${isExpanded ? ' expanded' : ''}`

          const top = document.createElement('div')
          top.className = 'px-vocab-top'

          const left = document.createElement('div')
          left.style.flex = '1'
          left.style.cursor = 'pointer'
          left.addEventListener('click', () => {
            expandedId = isExpanded ? null : item.id
            renderList()
          })

          const wordEl = document.createElement('div')
          wordEl.className = 'px-vocab-word'
          wordEl.textContent = item.word
          left.append(wordEl)

          const firstSense = item.senses[0]
          if (firstSense) {
            const meaningEl = document.createElement('div')
            meaningEl.className = 'px-vocab-meaning'
            meaningEl.textContent = firstSense.pos
              ? `${firstSense.pos} ${firstSense.meaning}`
              : firstSense.meaning
            left.append(meaningEl)
          }

          if (isExpanded) {
            const removeBtn = document.createElement('button')
            removeBtn.type = 'button'
            removeBtn.className = 'px-text-link'
            removeBtn.style.display = 'inline-flex'
            removeBtn.style.alignItems = 'center'
            removeBtn.style.gap = '4px'
            removeBtn.innerHTML = `${ICON_BOOKMARK_FILLED}<span>已记录</span>`
            removeBtn.addEventListener('click', async () => {
              const removed = await props.onRemove(item.id)
              if (removed) {
                items = items.filter((v) => v.id !== item.id)
                lastRemoved = removed
                if (expandedId === item.id) expandedId = items[0]?.id ?? null
                renderList()
                renderUndo()
              }
            })
            top.append(left, removeBtn)
          } else {
            const expandBtn = document.createElement('button')
            expandBtn.type = 'button'
            expandBtn.className = 'px-head-close'
            expandBtn.setAttribute('aria-label', `展开 ${item.word}`)
            expandBtn.innerHTML = ICON_CHEVRON_RIGHT
            expandBtn.addEventListener('click', () => {
              expandedId = item.id
              renderList()
            })
            top.append(left, expandBtn)
          }

          card.append(top)

          if (isExpanded && item.sourceSentence) {
            const context = document.createElement('div')
            context.className = 'px-vocab-example'
            const heading = document.createElement('div')
            heading.className = 'px-vocab-example-trans'
            heading.textContent = '原句'
            const sentence = document.createElement('div')
            sentence.className = 'px-vocab-example-phrase px-vocab-context'
            sentence.textContent = item.sourceSentence
            context.append(heading, sentence)
            card.append(context)
          }

          if (isExpanded && item.example) {
            const ex = document.createElement('div')
            ex.className = 'px-vocab-example'
            const p1 = document.createElement('div')
            p1.className = 'px-vocab-example-phrase'
            p1.textContent = item.example.phrase
            const p2 = document.createElement('div')
            p2.className = 'px-vocab-example-trans'
            p2.textContent = item.example.translation
            ex.append(p1, p2)
            card.append(ex)
          }

          section.append(card)
        }
        listHost.append(section)
      }
    }

    renderList()
    renderUndo()
    body.append(searchWrap, listHost, undoHost)
    root.append(head, body)
  }

  draw()
}
