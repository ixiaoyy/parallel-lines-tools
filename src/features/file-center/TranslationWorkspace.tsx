import { Alert } from '@mui/material'
import DocumentSource from '../documents/DocumentSource'
import type { DocumentText } from '../documents/source'
import TranslationEditor from '../../pages/tools/office/document-translate/TranslationEditor'
import { feedback } from './feedback'
import type { TranslationIntent, TranslationScope } from './translationIntent'

/** 保留原始页码、段落及行号；限定 PDF 范围时，仍纳入范围内的无文字页提示。 */
function inScope(doc: DocumentText, scope: TranslationScope) {
  const type = doc.format === 'pdf' ? 'page' : doc.format === 'docx' ? 'paragraph' : 'line'
  if (scope.unit !== type) return
  const index = (block: DocumentText['blocks'][number]) => type==='page' ? block.page ?? 0 : block.line
  const last = Math.max(0, ...doc.blocks.map(index), ...doc.emptyPages, ...doc.uncertainPages)
  if (scope.last>last) return
  const includes = (n: number) => n>=scope.first && n<=scope.last
  return {...doc, blocks:doc.blocks.filter(block=>includes(index(block))),
    emptyPages:doc.emptyPages.filter(includes), uncertainPages:doc.uncertainPages.filter(includes)}
}

export default function TranslationWorkspace({ file, request, zh, deliver }: {
  file: File; request: TranslationIntent; zh: boolean; deliver: (file: File) => void
}) {
  const { scope, target, bilingual } = request
  const label = scope ? (zh ? '翻译范围：' : 'Translation scope: ') +
    (scope.unit==='page' ? zh?'页码 ':'Pages ' : scope.unit==='paragraph' ? zh?'正文段落 ':'Paragraphs ' : zh?'行 ':'Lines ') +
    scope.first + (scope.first===scope.last ? '' : '–'+scope.last) : undefined
  return <DocumentSource title={zh?'文档翻译':'Document translation'} source={file} zh={zh}>{doc=>{
    const selected = scope ? inScope(doc,scope) : doc
    if (!selected) return <Alert severity="warning">{feedback(new Error(scope?.unit==='page' && doc.format==='pdf'?'outside':''),!zh)}</Alert>
    return <TranslationEditor doc={selected} zh={zh} target={target} initialBilingual={bilingual} scope={label} deliver={deliver}/>
  }}</DocumentSource>
}
