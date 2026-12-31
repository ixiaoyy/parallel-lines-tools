import { ICON_CHEVRON_DOWN } from '../shared/icons.js'
import { control, copyAction } from '../content/translation-results.js'
import type { VocabItem } from '../shared/types.js'

/** 只复制当前展开项的完整收藏，不从高亮节点、折叠摘要或当前引擎重新取值。 */
export function addCopyTools(card: HTMLElement, footer: HTMLElement, item: VocabItem, meanings: string[]): void {
  const split = document.createElement('div')
  split.className = 'px-vocab-copy'
  const options = document.createElement('div')
  options.className = 'px-vocab-parts'
  options.hidden = true
  const manual = document.createElement('div')
  manual.className = 'px-vocab-manual'

  function copy(label: string, text: string) {
    return copyAction(label, () => text, failed => {
      manual.replaceChildren()
      if (!failed) return
      // 剪贴板不可用时只选中本次要复制的文字，便于使用系统复制快捷键。
      const field = document.createElement('textarea')
      field.readOnly = true
      field.rows = 3
      field.spellcheck = false
      field.setAttribute('aria-label', label)
      field.value = text
      manual.append(field, /Mac/.test(navigator.platform) ? '⌘ C' : 'Ctrl + C')
      field.focus({ preventScroll: true })
      field.select()
      manual.scrollIntoView({ block: 'nearest' })
    }, label)
  }

  const translation = meanings.join('\n')
  const senses = item.senses.length > 1 || item.senses.some(s => s.pos)
  options.append(copy('复制原文', item.word), copy(senses ? '复制释义' : '复制译文', translation))
  if (item.sourceSentence) options.append(copy('复制原句', item.sourceSentence))
  if (item.example) options.append(copy('复制示例', [item.example.phrase, item.example.translation].filter(Boolean).join('\n')))

  function show(open: boolean) {
    options.hidden = !open
    more.setAttribute('aria-expanded', String(open))
    manual.replaceChildren()
    if (open) {
      options.scrollIntoView({ block: 'nearest' })
      if (more.matches(':focus-visible')) options.querySelector('button')?.focus({ preventScroll: true })
    }
  }
  const more = control('更多复制选项', ICON_CHEVRON_DOWN, () => show(options.hidden))
  more.setAttribute('aria-expanded', 'false')
  split.append(copy('复制双语', item.word + '\n\n' + translation), more)
  footer.append(split)
  card.append(footer, options, manual)
  card.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || (options.hidden && !manual.childElementCount)) return
    event.preventDefault()
    event.stopPropagation()
    show(false)
    more.focus({ preventScroll: true })
  })
}
