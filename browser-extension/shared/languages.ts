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

/** 纯本机轻量语种识别，仅用于界面显示与提示，不发起模型请求。 */
export function detectSourceLanguage(text: string): string {
  const sample = text.trim()
  if (!sample) return 'auto'
  const hiraganaKatakana = (sample.match(/[\u3040-\u30ff]/g) ?? []).length
  if (hiraganaKatakana >= 2) return 'ja'
  const hangul = (sample.match(/[\uac00-\ud7af]/g) ?? []).length
  if (hangul >= 2) return 'ko'
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length
  const latin = (sample.match(/[A-Za-z]/g) ?? []).length
  if (cjk > 0 && cjk >= latin) return 'zh-CN'
  if (latin >= 2) return 'en'
  return 'auto'
}

/**
 * 纯本机判断选区是单个可辨识单词/短词组还是句子，绝不为此发起模型请求。
 * 单个英文/拉丁词（或极短固定短语，如 1-2 个词且无句末标点）展示「AI 查词」；
 * 长短语或句子展示「AI 翻译」。
 */
export function classifySelection(text: string): LookupKind {
  const trimmed = text.trim()
  if (!trimmed || trimmed.includes('\n') || trimmed.length > 36) {
    return 'translate'
  }
  if (/[.!?。！？；;:,，]/.test(trimmed)) return 'translate'
  // 单个英文/拉丁词（允许连字符和撇号，例如 earshot, self-hosted, don't）
  if (/^\p{Script=Latin}[\p{Script=Latin}'’-]*(?: +\p{Script=Latin}[\p{Script=Latin}'’-]*)?$/u.test(trimmed)) return 'word'
  // 日语/韩语单个词（短于 10 字符且不含空格）
  if (/^[\u3040-\u30ff\uac00-\ud7af]{2,10}$/.test(trimmed)) return 'word'
  return 'translate'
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
