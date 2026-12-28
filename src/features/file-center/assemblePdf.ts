import { formatOf } from './intent'
import { processPdf } from './pdfOperations'
import { pdfBatchBytes, toPdf } from './toPdf'

/** 按计划中的实际来源排版。连续的非 PDF 共用一次转换，已有 PDF 直接进入原合并器，不栅格化。 */
export async function assemblePdf(input: File[], signal: AbortSignal, english?: boolean) {
  const formats = input.map(formatOf)
  if (!formats.includes('pdf')) {
    const pages = formats.some(f => f === 'txt' || f === 'docx') ? undefined : input.length
    return { file: await toPdf(input, signal), pages }
  }

  // 分段不能绕过原先整批转换的体积限制；已有 PDF 仍适用原合并器的检查。
  const bytes = input.reduce((total, file, i) => total + (formats[i] === 'pdf' ? 0 : file.size), 0)
  if (bytes > pdfBatchBytes) throw new Error('pdf_batch')
  const parts: File[] = []
  for (let i = 0; i < input.length;) {
    if (formats[i] === 'pdf') {
      parts.push(input[i++])
      continue
    }
    const start = i
    while (i < input.length && formats[i] !== 'pdf') i++
    parts.push(await toPdf(input.slice(start, i), signal))
  }
  const { file, pages } = await processPdf(parts, { op: 'merge' }, signal)
  const title = english ? 'Merged · ' + pages + 'p' : '合并文档 · ' + pages + '页'
  return { pages, file: new File([file], title + '.pdf', { type: 'application/pdf' }) }
}
