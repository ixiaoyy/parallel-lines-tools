import {
  ICON_BACK,
  ICON_BOOKMARK_FILLED,
  ICON_CHEVRON_RIGHT,
  ICON_CLOSE,
  ICON_SEARCH,
} from '../shared/icons.js'
import { VocabSearch } from './vocab-search.js'
import { addCopyTools } from './vocab-copy.js'
import { formatDateGroup, languageLabel } from '../shared/languages.js'
import { pronounce } from '../shared/local-speech.js'
import { vocabWordRange } from '../shared/vocab-context.js'
import type { ProviderMode, VocabItem } from '../shared/types.js'

export interface VocabViewProps {
  provider: ProviderMode
  signedIn: boolean
  onBook: (provider: ProviderMode) => void
  items: VocabItem[] | null
  identityScope: string | null
  onBack: () => void
  onClose: () => void
  onRemove: (id: string) => Promise<VocabItem | null>
  onRestore: (item: VocabItem) => Promise<boolean>
}

/** 02B 扩展弹窗 · 回看生词 */
export function renderVocabView(root: HTMLElement, props: VocabViewProps): void {
  // 当前词本的独立快照仅在后台确认移除或撤销后更新；切换时父级会换掉整份快照。
  const items = props.items ?? []
  let query = ''
  let expandedId: string | null = items[0]?.id ?? null
  let lastRemoved: VocabItem | null = null
  let removedAt = 0
  let pattern: VocabSearch | undefined

  // 以纯文本标识命中位置，原句、释义和搜索词都不作为 HTML 执行。
  function matched(text: string, cls: string, selected?: ReturnType<typeof vocabWordRange>) {
    const node = document.createElement('span')
    node.className = cls
    if (!selected && !pattern && !text.includes('\t')) { node.textContent = text; return node }
    // 搜索在整句上匹配，再在各片段内加粗原选词，跨越词边界的搜索仍是一次完整命中。
    const append = (parent: HTMLElement, start: number, end: number) => {
      if (start === end) return
      if (!selected || end <= selected.start || start >= selected.end) {
        // 用细线标出实际的列边界，文字仍保留 Tab，搜索和复制不混入装饰字符。
        const value = text.slice(start, end)
        if (!value.includes('\t')) { parent.append(value); return }
        for (const part of value.split(/(\t+)/)) {
          if (!part.startsWith('\t')) { parent.append(part); continue }
          const tabs = document.createElement('span')
          tabs.className = 'px-vocab-tabs'
          tabs.textContent = part
          parent.append(tabs)
        }
        return
      }
      const left = Math.max(start, selected.start)
      const right = Math.min(end, selected.end)
      const strong = document.createElement('strong')
      strong.textContent = text.slice(left, right)
      parent.append(text.slice(start, left), strong, text.slice(right, end))
    }
    let offset = 0
    if (pattern) {
      for (const { start, end } of pattern.ranges(text)) {
        append(node, offset, start)
        const highlight = document.createElement('mark')
        offset = end
        append(highlight, start, offset)
        node.append(highlight)
      }
    }
    append(node, offset, text.length)
    return node
  }

  // 折叠卡只创建命中附近的短预览。按字素边界截取，不能把组合字符或表情截成两半。
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  function previewText(text: string, cls: string): HTMLElement {
    const match = pattern?.ranges(text).next().value
    const offset = match?.start ?? -1
    // 短词保留完整拼写。长句向前多留一个短单词，避免截断命中前的英文词尾。
    let from = Math.max(0, offset - 10)
    if (text.length <= 14 || /^[ -~]{1,22}$/.test(text)) from = 0
    if (!from && text.length <= 96) return matched(text, cls)
    const prefix = text.slice(Math.max(0, from - 6), from).match(/[a-z]+$/i)
    if (prefix && /[a-z]/i.test(text[from])) from -= prefix[0].length
    const segments = graphemes.segment(text)
    const start = segments.containing(from)!.index
    const last = segments.containing(Math.max(start + 95, (match?.end ?? 0) - 1))
    const end = last ? last.index + last.segment.length : text.length
    const node = matched(text.slice(start, end), cls)
    if (start) node.prepend('…')
    if (end < text.length) node.append('…')
    return node
  }

  function filteredItems(): VocabItem[] {
    const search = pattern
    return search ? items.filter(item => search.matches(item)) : items
  }

  function draw(): void {
    const choosing = document.activeElement === root.querySelector('.px-head select')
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
    // 临时切换引擎收藏后，无需修改默认服务就能查看对应的已隔离词本。
    const book = document.createElement('select')
    book.className = 'px-select'
    book.setAttribute('aria-label', '选择生词本')
    book.add(new Option('本机', 'native'))
    if (props.signedIn) book.add(new Option('平行线账号', 'platform'))
    book.add(new Option('自有 API', 'byok'))
    book.value = props.provider
    book.addEventListener('change', () => props.onBook(book.value as ProviderMode))
    head.append(backBtn, title, book, closeBtn)

    const body = document.createElement('main')
    body.className = 'px-body'

    // 尚未完成身份核对时只保留切换与返回，不能把旧内容、撤销或复制入口留在新标题下。
    root.append(head, body)
    if (choosing) book.focus({ preventScroll: true })
    if (props.items === null) {
      const busy = document.createElement('progress')
      busy.setAttribute('aria-label', '读取生词本')
      busy.className = 'px-book-progress'
      body.append(busy)
      return
    }

    const searchWrap = document.createElement('div')
    searchWrap.className = 'px-search-box'
    searchWrap.innerHTML = ICON_SEARCH
    const searchInput = document.createElement('input')
    searchInput.type = 'search'
    searchInput.className = 'px-search-input'
    searchInput.placeholder = '搜索单词、释义或原句'
    searchInput.value = query
    // 只记录第一次输入前的阅读位置；继续输入、零命中和改写搜索词都不能覆盖它。
    let beforeSearch: ReturnType<typeof rememberPosition> | undefined
    searchInput.addEventListener('input', () => {
      if (query.trim() === searchInput.value.trim()) return
      if (!pattern) beforeSearch = rememberPosition()
      query = searchInput.value
      const needle = query.trim()
      pattern = needle ? new VocabSearch(needle) : undefined
      if (!needle && beforeSearch) {
        restorePosition(beforeSearch)
        beforeSearch = undefined
        return
      }
      listHost.scrollTop = 0
      renderList(null, true)
      listHost.querySelector('mark')?.scrollIntoView({ block: 'nearest' })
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
        const position = removedAt
        lastRemoved = null
        undoBtn.disabled = true
        const ok = await props.onRestore(restored)
        if (!body.isConnected) return
        if (ok) {
          // 撤销恢复原来的时间分组和顺序，不把旧词置于今日之前。
          items.splice(position, 0, restored)
          // 等待撤销时可能已改变搜索条件，不把无关词条强行展开。
          if (filteredItems().includes(restored)) expandedId = restored.id
        }
        renderList(expandedId === restored.id ? restored.id : null)
        renderUndo()
      })
      bar.append(text, undoBtn)
      undoHost.append(bar)
    }

    // 只分批创建卡片，筛选、日期分组和计数始终针对当前词本的全部匹配项。
    const batchSize = 32
    let visible: VocabItem[] = []
    let shown = 0
    let openCard: { item: VocabItem; card: HTMLElement } | undefined
    const groups = new Map<string, { count: number; section?: HTMLElement }>()
    let groupTime = 0
    // 同一词头有多个语种方向时才在折叠行标注。null 表示当前结果中已有多个方向。
    const directions = new Map<string, string | null>()

    /** 单段双语收藏超过一屏才拆出正文。按实际排版判定，不截断原文或把长段留在收起按钮中。 */
    function fitReadingPair() {
      if (!openCard) return
      const { card, item } = openCard
      if (item.phonetic || item.sourceSentence || item.example || item.senses.length !== 1 || item.senses[0].pos ||
          card.offsetHeight <= listHost.clientHeight || card.classList.contains('px-vocab-pair')) return
      card.classList.add('px-vocab-pair')
      const toggle = card.querySelector<HTMLButtonElement>('.px-vocab-toggle')!
      const source = toggle.querySelector<HTMLElement>('.px-vocab-word')!
      const details = card.querySelector<HTMLElement>('.px-vocab-details')!
      toggle.prepend('原文')
      toggle.setAttribute('aria-label', '收起原文和译文')
      details.before(source)
      details.prepend('译文')
      // 正文独立滚动，只有溢出时才增加键盘停靠点。
      for (const pane of [source, details.querySelector<HTMLElement>('.px-vocab-definition')!]) {
        pane.setAttribute('role', 'region')
        pane.setAttribute('aria-label', pane === source ? '原文' : '译文')
        if (pane.scrollHeight > pane.clientHeight) pane.tabIndex = 0
      }
    }

    /** 取可见词条作为定位点，不另存正文、节点或搜索内容。 */
    function rememberPosition() {
      const cards = Array.from(listHost.querySelectorAll<HTMLElement>('.px-vocab-card'))
      const bounds = listHost.getBoundingClientRect()
      const first = cards.findIndex(card => card.getBoundingClientRect().bottom > bounds.top)
      const active = openCard ? cards.indexOf(openCard.card) : -1
      const index = active >= first && active >= 0 && cards[active].getBoundingClientRect().top < bounds.bottom ? active : first
      const y = index < 0 ? 0 : cards[index].getBoundingClientRect().top - bounds.top
      const panes = Array.from(listHost.querySelectorAll('[role=region]'), pane => pane.scrollTop)
      return { expandedId, shown, index, id: visible[index]?.id, y, panes }
    }

    /** 清空搜索时按原条目恢复；若期间有删除，不按过期的像素位置跳到其他词。 */
    function restorePosition(saved: ReturnType<typeof rememberPosition>) {
      expandedId = saved.expandedId && items.some(item => item.id === saved.expandedId) ? saved.expandedId : null
      renderList(null, false, saved.shown)
      const index = visible.findIndex(item => item.id === saved.id)
      const cards = listHost.getElementsByClassName('px-vocab-card')
      const anchor = cards[index < 0 ? Math.min(saved.index, shown - 1) : index]
      if (anchor) listHost.scrollTop += anchor.getBoundingClientRect().top - listHost.getBoundingClientRect().top - saved.y
      listHost.querySelectorAll('[role=region]').forEach((pane, i) => { pane.scrollTop = saved.panes[i] ?? 0 })
    }

    /** 搜索从头开始，其他操作保留已浏览的范围。 */
    function renderList(focusId: string | null = null, openFirst = false, previous = shown) {
      listHost.replaceChildren()
      openCard = undefined
      groups.clear()
      directions.clear()
      visible = props.identityScope ? filteredItems() : []
      shown = 0
      if (openFirst) expandedId = visible[0]?.id ?? null
      if (!visible.length) {
        const empty = document.createElement('p')
        empty.className = 'px-helper-copy'
        empty.textContent = !props.identityScope ? '请先登录平行线，或在设置中使用自己的 API。'
          : query.trim() ? '没有找到匹配的生词。' : '查词后点击「记单词」，词条会保存在本机。'
        listHost.append(empty)
        return
      }
      groupTime = Date.now()
      for (const item of visible) {
        const pair = item.sourceLang + ':' + item.targetLang
        const prior = directions.get(item.normalizedWord)
        if (prior === undefined) directions.set(item.normalizedWord, pair)
        else if (prior !== pair) directions.set(item.normalizedWord, null)
        const label = formatDateGroup(item.savedAt, groupTime)
        const group = groups.get(label)
        if (group) group.count++
        else groups.set(label, { count: 1 })
      }
      const target = focusId ? visible.findIndex(item => item.id === focusId) + 1 : 0
      appendCards(openFirst ? batchSize : Math.max(batchSize, previous, target))
      fitReadingPair()
      if (target) {
        const active = listHost.querySelector<HTMLElement>('.px-vocab-card.expanded')
        if (active) reveal(active)
      }
    }

    /** 滚近底部时追加下一批；同一日期跨批时继续写入原分组。 */
    function appendCards(until: number) {
      const end = Math.min(until, visible.length)
      for (; shown < end; shown++) {
        const item = visible[shown]
        const label = formatDateGroup(item.savedAt, groupTime)
        const group = groups.get(label)!
        if (!group.section) {
          group.section = document.createElement('section')
          const head = document.createElement('div')
          head.className = 'px-vocab-group-head'
          head.textContent = label + ' · ' + group.count + ' 个'
          group.section.append(head)
          listHost.append(group.section)
        }
        group.section.append(makeCard(item))
      }
    }

    listHost.addEventListener('scroll', () => {
      if (shown < visible.length && listHost.scrollHeight - listHost.scrollTop <= listHost.clientHeight * 2) {
        appendCards(shown + batchSize)
      }
    }, { passive: true })
    // 键盘直达末尾时先补齐剩余行，让浏览器原生 End 仍能滚到真正的最后一个词。
    listHost.addEventListener('keydown', event => {
      if (event.key === 'End' && event.target instanceof HTMLElement && !event.target.matches('[role="region"],textarea')) appendCards(visible.length)
    })

    // 只在搜索框和词头之间移动，保留输入法选词、组合键和按钮原生的 Enter / 空格操作。
    body.addEventListener('keydown', event => {
      if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const from = event.target
      const cards = listHost.getElementsByClassName('px-vocab-card')
      let index = -1
      if (from instanceof HTMLButtonElement && from.matches('.px-vocab-toggle')) {
        index = Array.from(cards).indexOf(from.closest('.px-vocab-card')!)
      } else if (from !== searchInput || event.key !== 'ArrowDown') return
      else if (!pattern && listHost.scrollTop > 0) index = Math.max(0, rememberPosition().index) - 1
      const next = index + (event.key === 'ArrowDown' ? 1 : -1)
      if (next >= visible.length) return
      event.preventDefault()
      if (next < 0) return searchInput.focus()
      if (next === shown) appendCards(shown + batchSize)
      const target = cards[next]
      if (target instanceof HTMLElement) reveal(target)
    })

    /** 展开超长条目时优先显示搜索命中处；没有搜索时从词头读起。 */
    function reveal(card: HTMLElement) {
      card.querySelector<HTMLButtonElement>('.px-vocab-toggle')?.focus({ preventScroll: true })
      const tall = card.clientHeight > listHost.clientHeight
      card.scrollIntoView({ block: tall ? 'start' : 'nearest' })
      if ((tall || card.classList.contains('px-vocab-pair')) && pattern) card.querySelector('mark')?.scrollIntoView({ block: 'nearest' })
    }

    /** 创建单个词条；展开态按当前词条 ID 判断，不依赖滚动批次。 */
    function makeCard(item: VocabItem): HTMLElement {
      const isExpanded = expandedId === item.id
      const card = document.createElement('article')
      card.className = `px-vocab-card${isExpanded ? ' expanded' : ''}`

      const top = document.createElement('div')
      top.className = 'px-vocab-top'

      const toggle = document.createElement('button')
      toggle.className = 'px-vocab-toggle'
      toggle.type = 'button'
      toggle.setAttribute('aria-expanded', String(isExpanded))
      toggle.addEventListener('click', () => {
        expandedId = isExpanded ? null : item.id
        // 只替换原来展开的卡和当前卡；滚动区和其余词条保持不动。
        const prior = openCard
        openCard = undefined
        if (prior && prior.card !== card) prior.card.replaceWith(makeCard(prior.item))
        const replacement = makeCard(item)
        card.replaceWith(replacement)
        fitReadingPair()
        reveal(replacement)
      })
      if (isExpanded) openCard = { item, card }
      const title = isExpanded ? matched(item.word, 'px-vocab-word') : previewText(item.word, 'px-vocab-word')
      toggle.append(title)
      if (item.phonetic) toggle.append(matched(item.phonetic, 'px-vocab-phonetic'))
      const direction = languageLabel(item.sourceLang) + ' → ' + languageLabel(item.targetLang)
      if (!isExpanded && directions.get(item.normalizedWord) === null) {
        const hint = document.createElement('span')
        hint.className = 'px-vocab-direction'
        hint.textContent = direction
        toggle.append(hint)
      }
      const expand = document.createElement('span')
      expand.className = 'px-vocab-chevron'
      expand.innerHTML = ICON_CHEVRON_RIGHT
      toggle.append(expand)
      top.append(toggle)
      card.append(top)

      // 展开时显示全部义项；收起时优先预览匹配的义项或例句，避免搜得到却看不见。
      const hit = (text?: string) => pattern?.hit(text) ?? false
      const meanings = item.senses.map(sense => (sense.pos ? sense.pos + ' ' : '') + sense.meaning)
      if (!isExpanded) {
        // 词头已经高亮时显示实际释义，避免同一句里不同语种的同形词看上去完全相同。
        const preview = meanings.find(hit) ?? (hit(item.word) ? meanings[0] :
          [item.sourceSentence, item.example?.phrase, item.example?.translation].find(hit) ?? meanings[0])
        if (preview) toggle.append(previewText(preview, 'px-vocab-preview'))
      } else {
        const details = document.createElement('div')
        details.className = 'px-vocab-details'
        for (const sense of item.senses) {
          const row = document.createElement('div')
          row.className = 'px-vocab-meaning'
          if (sense.pos) row.append(matched(sense.pos, 'px-vocab-pos'))
          row.append(matched(sense.meaning, 'px-vocab-definition'))
          details.append(row)
        }
        function example(label: string, phrase: string, translation?: string, selected?: ReturnType<typeof vocabWordRange>) {
          const area = document.createElement('div')
          area.className = 'px-vocab-example'
          const heading = document.createElement('span')
          heading.className = 'px-vocab-tag'
          heading.textContent = label
          area.append(heading, matched(phrase, 'px-vocab-example-phrase', selected))
          if (translation) area.append(matched(translation, 'px-vocab-example-trans'))
          details.append(area)
        }
        if (item.sourceSentence) {
          const selected = vocabWordRange(item.sourceSentence, item.word, item.wordOffset)
          example('原句', item.sourceSentence, undefined, selected)
        }
        if (item.example) example('AI 用法示例', item.example.phrase, item.example.translation)
        card.append(details)

        const footer = document.createElement('div')
        footer.className = 'px-vocab-footer'
        const languages = document.createElement('span')
        languages.textContent = direction
        const removeBtn = document.createElement('button')
        removeBtn.type = 'button'
        removeBtn.className = 'px-vocab-remove'
        removeBtn.setAttribute('aria-label', '取消收藏 ' + item.word)
        removeBtn.title = '取消收藏'
        removeBtn.innerHTML = ICON_BOOKMARK_FILLED + '<span>已记录</span>'
        removeBtn.addEventListener('click', async () => {
          removeBtn.disabled = true
          const removed = await props.onRemove(item.id)
          if (!body.isConnected) return
          if (!removed) { removeBtn.disabled = false; return }
          const position = visible.indexOf(item)
          removedAt = items.findIndex(v => v.id === item.id)
          lastRemoved = removed
          // 删除中间词条时继续看下一条；删除末条时回到上一条。
          const here = expandedId === item.id
          if (here) expandedId = visible[position + 1]?.id ?? visible[position - 1]?.id ?? null
          items.splice(removedAt, 1)
          renderList(here ? expandedId : null)
          renderUndo()
        })
        // 展开项只朗读收藏时的词头，原句、释义和例句不提交给语音服务。
        footer.append(languages, pronounce(item.word, item.sourceLang))
        addCopyTools(card, footer, item, meanings)
        footer.append(removeBtn)
      }
      return card
    }

    body.append(searchWrap, listHost, undoHost)
    renderList()
    renderUndo()
  }

  draw()
}
