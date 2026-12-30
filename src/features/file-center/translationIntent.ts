import { readable } from './documentIntent'
import { languages, type Language } from '../../pages/tools/office/document-translate/model'

export type TranslationScope = { unit: 'page' | 'paragraph' | 'line'; first: number; last: number }
export type TranslationIntent = { target: Language | ''; bilingual: boolean; scope?: TranslationScope }
export const translationKeywords = ['文档翻译', '双语排版', 'PDF 翻译', 'Word 翻译', 'document-translate', 'translate documents', 'bilingual DOCX']
const targets: Record<string, Language> = {
  中文:'zh', 简体中文:'zh', 英文:'en', 英语:'en', 日文:'ja', 日语:'ja', 韩文:'ko', 韩语:'ko', 法文:'fr', 法语:'fr',
  德文:'de', 德语:'de', 西班牙文:'es', 西班牙语:'es', chinese:'zh', english:'en', japanese:'ja', korean:'ko',
  french:'fr', german:'de', spanish:'es'
}

/** 旧链接只有目标语言；其他参数不作为会话要求。 */
export function translationTarget(hash: string): Language | '' {
  const code = /^#desk-translation-v1\?target=([a-z]{2})$/.exec(hash)?.[1]
  return code && Object.hasOwn(languages, code) ? code as Language : ''
}

/** 只把明确的文档翻译交给逐段核对，不把扫描、原版排版或组合任务静默改为全篇翻译。 */
export function translationRequest(goal: string, files: File[] = []): TranslationIntent | 'unsupported' | 'syntax' | undefined {
  const text = goal.normalize('NFKC').trim().toLowerCase()
  if (!/翻译|翻成|译成|译为|(?:只|仅)翻|translate/.test(text) ||
      /^(?:如何|怎么|怎样|为什么|请问|推荐|能否|能不能|how|what)|工具|教程|脚本|[?？]$/.test(text) ||
      !(/文档|合同|协议|附件|原件|文件|pdf|word|docx|txt|markdown|\bdocument\b/.test(text) ||
        files.length && files.every(readable))) return
  if (text.length>240 || /[\r\n\t]|扫描|图片|原版式|原样排版|还原|印章|对比|比对|总结|摘要|邮件|上传|发送|译回|(?:导出|另存|保存|输出)(?:为|成)?\s*(?:pdf|xlsx|txt)|original layout|scanned|compare|summary/.test(text))
    return 'unsupported'
  const clauses = [...text.matchAll(/(?:第\s*)?(\d+)(?:\s*[-–—~至到]\s*(\d+))?\s*(页|段|行)|\b(pages?|paragraphs?|lines?)\s+(\d+)(?:\s*[-–—~]\s*(\d+))?/g)]
  const rest = text.replace(/(?:第\s*)?\d+(?:\s*[-–—~至到]\s*\d+)?\s*[页段行]|\b(?:pages?|paragraphs?|lines?)\s+\d+(?:\s*[-–—~]\s*\d+)?/g,'')
  const restricted = /(?:只|仅)(?:翻译|翻)|\b(?:only|first|last)\b[^,.]*\b(?:pages?|paragraphs?|lines?)\b/.test(text)
  const unsupportedRange = /(?:第|前|后)\s*[\d一二三四五六七八九十]+[^，。,.]{0,12}[页段行]|\d+\s*[,、]|(?:至|到)(?:最后|末尾)|(?:first|last)\b[^,.]*\b(?:pages?|paragraphs?|lines?)\b/.test(rest)
  if (clauses.length>1 || restricted && !clauses.length || unsupportedRange) return 'syntax'
  const targetNames = [...text.matchAll(/(?:翻译成|翻译为|翻成|译成|译为|\b(?:to|into))\s*(简体中文|中文|英文|英语|日文|日语|韩文|韩语|法文|法语|德文|德语|西班牙文|西班牙语|chinese|english|japanese|korean|french|german|spanish)/g)]
  if (new Set(targetNames.map(match=>targets[match[1]])).size>1) return 'unsupported'
  const bilingual = !/仅译文|只要译文|纯译文|不(?:要|用|需)双语|translation only/.test(text)
  const target = targetNames.length ? targets[targetNames[0][1]] : ''
  const span = clauses[0]
  if (!span) return { target, bilingual }
  const first = Number(span[1] ?? span[5]), last = Number(span[2] ?? span[6] ?? first)
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first<1 || last<first) return 'syntax'
  const unit = span[3]==='页' || span[4]?.startsWith('page') ? 'page' :
    span[3]==='段' || span[4]?.startsWith('paragraph') ? 'paragraph' : 'line'
  return { target, bilingual, scope:{unit,first,last} }
}

/** 兼容目标语言预填及单文件交接；原始正文永远不进 URL。 */
export function translationGoal(target: Language | '', english: boolean) {
  return english ? 'Translate document' + (target ? ' into '+({zh:'Chinese',en:'English',ja:'Japanese',ko:'Korean',fr:'French',de:'German',es:'Spanish'}[target]) : '') :
    target ? '把文档翻译成'+({zh:'中文',en:'英文',ja:'日语',ko:'韩语',fr:'法语',de:'德语',es:'西班牙语'}[target]) : '翻译文档'
}
