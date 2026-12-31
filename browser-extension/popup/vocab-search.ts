import type { VocabItem } from '../shared/types.js'

interface Span { start: number; end: number }

/** 搜索用的临时文本。仅折叠拉丁字母的重音，保留日文浊点等其他文字的区别。 */
function searchable(text: string, exact: boolean, positions?: Map<number, number>): string {
  if (!/[^\x00-\x7f]/.test(text)) return text
  let removed = 0
  return text.replace(/[‘’ʼ]/g, "'").replace(/[‐‑]/g, '-').replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\p{Script=Latin}[\u0300-\u036f]+|(?=[^\x00-\x7f])\p{Script=Latin}/gu, (letter, start: number) => {
      const value = exact ? letter.normalize('NFC') : letter.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      if (positions && value.length !== letter.length) {
        // 例如分开编码的 e 和重音合成一个字母，命中末尾必须包含原有重音。
        removed += letter.length - value.length
        positions.set(start + letter.length - removed, removed)
      }
      return value
    })
}

/** 一次输入共用一条字面量匹配规则，不改变收藏键、展示文本或复制内容。 */
export class VocabSearch {
  private readonly exact: boolean
  private readonly pattern: RegExp

  constructor(needle: string) {
    this.exact = /\p{Script=Latin}[\u0300-\u036f]/u.test(needle.normalize('NFD'))
    const literal = searchable(needle, this.exact).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    this.pattern = new RegExp(literal, 'giu')
  }

  /** 筛选只判断存在性，不为全词本建立高亮坐标。 */
  readonly hit = (text?: string): boolean => !!text && searchable(text, this.exact).search(this.pattern) >= 0

  matches(item: VocabItem): boolean {
    return this.hit(item.word) || this.hit(item.phonetic) ||
      item.senses.some(s => this.hit(s.meaning) || this.hit(s.pos)) ||
      this.hit(item.sourceSentence) || this.hit(item.example?.phrase) || this.hit(item.example?.translation)
  }

  /** 仅对实际展示的片段映射 UTF-16 坐标；按顺序走过长度发生变化的位置。 */
  *ranges(text: string): Generator<Span, undefined> {
    const positions = new Map<number, number>()
    const value = searchable(text, this.exact, positions)
    const changes = positions.entries()
    let change = changes.next()
    let delta = 0
    function original(index: number) {
      while (!change.done && change.value[0] <= index) {
        delta = change.value[1]
        change = changes.next()
      }
      return index + delta
    }
    for (const match of value.matchAll(this.pattern)) {
      const index = match.index!
      yield { start: original(index), end: original(index + match[0].length) }
    }
  }
}
