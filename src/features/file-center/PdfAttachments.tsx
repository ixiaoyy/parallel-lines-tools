import { sourceName } from './folderSource'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDownward, ArrowUpward, Close, OpenInNew, ChevronLeft, ChevronRight } from '@mui/icons-material'
import type { usePdfTask } from '../../pages/tools/pdf/usePdfTask'
import { selection, togglePage } from '../../pages/tools/pdf/split-pdf/selection'
import { ambiguousPages, localPlan } from './intent'
import type { FileTask, Result } from './execute'
import './pdf-attachments.css'

type Task = ReturnType<typeof usePdfTask>

/** 单步选页、合并复用已读队列；引用上版、混排及多步计划仍交给原执行器。 */
export async function saveDraft(task: Task, input: FileTask, signal: AbortSignal): Promise<Result | undefined> {
  if (!task.ready || task.sources.length !== input.files.length ||
      task.sources.some((item, i) => item.file !== input.files[i]) || input.last || input.decision) return
  const plan = localPlan(input.text, input.files.map(() => 'pdf'), null)
  if (plan?.steps.length !== 1) return
  const step = plan.steps[0]
  if (step.op !== 'merge' && step.op !== 'extract') return
  const range = step.op === 'extract' ? step.pages : undefined
  const chosen = selection(range ?? '', task.total)
  if (typeof chosen === 'string') throw new Error(chosen)
  const file = await task.save(signal, range)
  return { file, plan, text: '', pages: chosen.count }
}

/** 仅在文件确实通过读取后提供本机预览，移除附件立即释放临时地址。 */
function Preview({ file }: { file: File }) {
  const { t } = useTranslation('pdf')
  const [url, setUrl] = useState('')
  useEffect(() => {
    const link = URL.createObjectURL(file.slice(0, file.size, 'application/pdf'))
    setUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [file])
  const label = t('pdfTask.previewSource')
  return <a title={label} aria-label={label + ' · ' + file.name} href={url || undefined} target="_blank" rel="noopener noreferrer">
    <OpenInNew fontSize="small"/>
  </a>
}

/** 只把完整的页码简写转成一句话，其余输入保留原文。 */
export function pageGoal(text: string, english = false) {
  if (!text.trim() || !/^[\d,、\s\-–—至到]+$/.test(text.normalize('NFKC'))) return text
  return english ? 'Extract pages ' + text.trim() : '只保留第' + text.trim() + '页'
}

/** 明确页码按真实总页数核验；多步要求和页码歧义不由点选器解释。 */
export function draftSelection(draft: string, count: number) {
  const text = draft.trim().normalize('NFKC')
  if (!text || ambiguousPages(pageGoal(text))) return
  if (/^[\d,、\s\-–—至到]+$/.test(text)) return selection(text, count)
  const plan = localPlan(text, ['pdf'], null)
  const step = plan?.steps.length === 1 ? plan.steps[0] : undefined
  if (step?.op === 'extract') return selection(step.pages, count)
}

/** 单份 PDF 点选后只更新草稿，用户发送前不执行。一次只显示 12 页，跨组保持已选范围。 */
function Pages({ count, draft, edit }: {count: number; draft: string; edit: (text: string) => void}) {
  const { t, i18n } = useTranslation('pdf')
  const english = i18n.resolvedLanguage !== 'zh'
  const result = draftSelection(draft, count)
  const chosen = typeof result === 'string' ? undefined : result
  const [open, setOpen] = useState(false)
  const [group, setGroup] = useState(0)
  // 不用页码按钮覆盖用户的多步要求。
  if (draft.trim() && result === undefined) return null
  const first = group * 12 + 1
  const last = Math.min(first + 11, count)
  function update(value: string) { edit(pageGoal(value, english)) }
  return <>
    <div className="fc-pdf-line">
      <button type="button" aria-expanded={open} onClick={() => {
        setGroup(Math.floor(((chosen?.ranges[0]?.[0] ?? 1) - 1) / 12))
        setOpen(!open)
      }}>{t('pdfTask.pick')}</button>
      <button type="button" onClick={() => update('1-' + count)}>{t('pdfTask.all')}</button>
      {typeof result === 'string' ? <span role="alert">{t(`pdfTask.${result}`)}</span>
        : chosen && <span>{t('pdfTask.rangeSummary', { range: chosen.summary, count: chosen.count })}</span>}
    </div>
    {open && <>
      {count > 12 && <div className="fc-pdf-line">
        <button type="button" aria-label={t('pdfTask.previous')} disabled={!group} onClick={() => setGroup(group - 1)}><ChevronLeft/></button>
        <span>{first}–{last} / {count}</span>
        <button type="button" aria-label={t('pdfTask.next')} disabled={last === count} onClick={() => setGroup(group + 1)}><ChevronRight/></button>
      </div>}
      <div className="fc-pdf-pages">{Array.from({length:last - first + 1}, (_, i) => {
        const n = first + i
        const marked = !!chosen?.ranges.some(([lo, hi]) => lo <= n && hi >= n)
        return <button key={n} type="button" aria-pressed={marked} aria-label={t('pdfTask.page',{page:n})}
          disabled={marked && chosen?.count === 1} onClick={() => update(togglePage(chosen, n))}>{n}</button>
      })}</div>
    </>}
  </>
}

/** 页数和顺序是本次附件的属性，不提供额外的工具选择或第二个发送入口。 */
export function PdfAttachments({ task, draft, edit, pending }: {
  task: Task; draft: string; edit: (text: string) => void; pending: boolean
}) {
  const { t } = useTranslation('pdf')
  const multiple = task.sources.length > 1
  let offset = 0
  function move(i: number, next: number) {
    const order = [...task.sources]
    order.splice(next, 0, ...order.splice(i, 1))
    task.change(order)
  }
  return <div className="fc-pdf">
    <ol>{task.sources.map(({file,id},i) => {
      const info = task.byId.get(id)
      const valid = info && 'pages' in info
      const start = offset + 1
      if (valid) offset += info.pages
      return <li key={id}>
        <div><strong>{multiple && (i + 1) + '. '}{sourceName(file)}</strong>
          <small>{(file.size / 1024).toFixed(1)} KB
            {valid && ' · ' + t('pdfTask.pages',{count:info.pages})}
            {multiple && task.ready && ' · ' + t('pdfTask.outputPages',{range:start===offset ? String(start) : start+'–'+offset})}
          </small>
          {info && 'issue' in info && <small role="alert">{t(`pdfTask.${info.issue}`)}</small>}
        </div>
        {valid && <Preview file={file}/>}
        {multiple && <>
          <button type="button" disabled={!i} aria-label={t('pdfTask.moveUp') + ' ' + (i+1)} onClick={() => move(i,i-1)}><ArrowUpward fontSize="small"/></button>
          <button type="button" disabled={i===task.sources.length-1} aria-label={t('pdfTask.moveDown') + ' ' + (i+1)} onClick={() => move(i,i+1)}><ArrowDownward fontSize="small"/></button>
        </>}
        <button type="button" aria-label={t('pdfTask.remove') + ' ' + (i+1)}
          onClick={() => task.change(task.sources.filter(s => s.id!==id))}><Close fontSize="small"/></button>
      </li>
    })}</ol>
    {task.stage === 'reading' && <div className="fc-pdf-line">
      <span role="status">{t('pdfTask.reading')} {task.byId.size}/{task.sources.length}</span>
      <button type="button" onClick={task.cancel}>{t('pdfTask.cancel')}</button>
    </div>}
    {task.notice && <div className="fc-pdf-line"><span role="status">{t(`pdfTask.${task.notice}`)}</span>
      {!task.ready && <button type="button" onClick={task.retry}>{t('pdfTask.retry')}</button>}
    </div>}
    {task.ready && !multiple && !pending && <Pages key={task.sources[0].id} count={task.total} draft={draft} edit={edit}/>}
    {multiple && <div className="fc-pdf-line">
      {task.ready && <span>{t('pdfTask.mergeSummary',{files:task.sources.length,count:task.total})}</span>}
      <button type="button" onClick={() => task.change([])}>{t('pdfTask.clear')}</button>
    </div>}
  </div>
}
