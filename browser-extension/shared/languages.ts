import type { LanguageOption, LookupKind } from './types.js'

export const LANGUAGE_PAIR_HINT = '请检查原文语言和目标语言，选择两种不同的语言。'

export const TARGET_LANGUAGES: readonly LanguageOption[] = [
  { code: 'zh-CN', label: '简体中文', shortLabel: '简体中文' },
  { code: 'zh-TW', label: '繁体中文', shortLabel: '繁体中文' },
  { code: 'en', label: '英语', shortLabel: '英语' },
  { code: 'ja', label: '日语', shortLabel: '日语' },
  { code: 'ko', label: '韩语', shortLabel: '韩语' },
  { code: 'fr', label: '法语', shortLabel: '法语' },
  { code: 'de', label: '德语', shortLabel: '德语' },
  { code: 'es', label: '西班牙语', shortLabel: '西班牙语' },
]

// 仅防极端整页误选导致 DOM 遍历卡顿；真实长度边界由平台接口（8 KiB 完整 prompt）或自有 API 模型响应决定。
export const MAX_DOM_SELECTION_BYTES = 128 * 1024

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

export function languageLabel(code: string): string {
  if (!code || code === 'auto') return '自动检测'
  const normalized = code.toLowerCase()
  const exact = TARGET_LANGUAGES.find(
    (item) => item.code.toLowerCase() === normalized,
  )
  if (exact) return exact.label
  const prefix = normalized.split('-')[0]
  if (prefix === 'zh') return '中文'
  const matched = TARGET_LANGUAGES.find(
    (item) => item.code.toLowerCase().split('-')[0] === prefix,
  )
  return matched ? matched.label : code.toUpperCase()
}

/** 仅在自动识别缺少可靠结果时使用。页面语言可能只描述外壳，不代表选区的书写系统。 */
export function selectionLanguageHint(text: string, hint = ''): string {
  const sample = text.trim().slice(0, 1024)
  if (!sample) return ''
  const page = hint.trim().toLowerCase().replaceAll('_', '-')
  const base = page.split('-')[0]
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sample)
  const hangul = /\p{Script=Hangul}/u.test(sample)
  const han = (sample.match(/\p{Script=Han}/gu) ?? []).length
  const latin = (sample.match(/\p{Script=Latin}/gu) ?? []).length
  if (kana && !hangul) return 'ja'
  if (hangul && !kana) return 'ko'
  if (han && han >= latin) {
    // 纯汉字无法区分日文与简繁体，优先保留相容的站点或字幕标注。
    if (base === 'ja' || base === 'ko') return base
    if (base === 'zh' && /-(?:tw|hk|mo|hant)(?:-|$)/.test(page)) return 'zh-TW'
    return 'zh-CN'
  }
  if (latin && !kana && !hangul) {
    if (base && base !== 'auto' && base !== 'und') {
      try {
        if (new Intl.Locale(page).maximize().script === 'Latn') return base
      } catch {
        // 非标准 lang 不作为识别结果，仍可按选中文字判断。
      }
    }
    return 'en'
  }
  return base === 'auto' || base === 'und' ? '' : page
}

/** 仅把扩展支持的语言代码带入 AI 参数；不把页面的原始 lang 传给模型。 */
export function detectSourceLanguage(text: string, hint = ''): string {
  const code = selectionLanguageHint(text, hint)
  return TARGET_LANGUAGES.find(item => item.code === code)?.code ?? 'auto'
}

/** 语种未声明或标注异常时沿用浏览器默认的分段规则。 */
export function vocabularySegmenter(
  language: string, granularity: 'sentence' | 'word',
): Intl.Segmenter {
  try {
    return new Intl.Segmenter(language && language !== 'auto' ? language : undefined, { granularity })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return new Intl.Segmenter(undefined, { granularity })
  }
}

/** 拉丁词保留原有重音、撇号及常见连字符，不把破折号或数字范围当作词的一部分。 */
export function isLatinWord(text: string): boolean {
  return /^\p{Script=Latin}[\p{Script=Latin}\p{M}'’\u2010\u2011-]*$/u.test(text)
}

/**
 * 纯本机判断选区是单个可辨识单词/短词组还是句子，绝不为此发起模型请求。
 * 单个英文/拉丁词（或极短固定短语，如 1-2 个词且无句末标点）展示「AI 查词」；
 * 长短语或句子展示「AI 翻译」。
 */
export function classifySelection(text: string, language = 'auto'): LookupKind {
  const trimmed = text.trim()
  if (!trimmed || trimmed.includes('\n') || trimmed.length > 36) {
    return 'translate'
  }
  if (/[.!?。！？；;:,，]/.test(trimmed)) return 'translate'
  // 排版用的不换行空格与普通词间空格采用相同规则，不修改实际提交文本。
  const words = trimmed.split(/[ \u00a0\u202f]+/u)
  if (words.length <= 2 && words.every(isLatinWord)) return 'word'
  // 汉字之间没有天然空格。只接受分词器完整覆盖的单个短词，不将多词短句误作词典请求。
  if (/\p{Script=Han}/u.test(trimmed) &&
      /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,10}$/u.test(trimmed)) {
    const first = vocabularySegmenter(language, 'word').segment(trimmed).containing(0)
    return first?.isWordLike && first.segment === trimmed ? 'word' : 'translate'
  }
  // 日语/韩语单个词（短于 10 字符且不含空格）
  if (/^[\u3040-\u30ff\uac00-\ud7af]{2,10}$/.test(trimmed)) return 'word'
  return 'translate'
}

/** 制表符分列的正文保留引擎实际返回的边界空列，不根据原文补造缺列。普通译文沿用去空白规则。 */
export function selectionTranslation(source: string, output: string): string {
  return source.includes('\t') && output.includes('\t') ? output : output.trim()
}

export function normalizeWordKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function formatDateGroup(timestamp: number, now = Date.now()): string {
  const target = new Date(timestamp)
  const current = new Date(now)
  const startOfToday = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate(),
  ).getTime()
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  ).getTime()
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000)
  if (diffDays === 0) return '今天'
  if (diffDays === 1) return '昨天'
  const y = target.getFullYear()
  const m = String(target.getMonth() + 1).padStart(2, '0')
  const d = String(target.getDate()).padStart(2, '0')
  return y === current.getFullYear() ? `${m}-${d}` : `${y}-${m}-${d}`
}
