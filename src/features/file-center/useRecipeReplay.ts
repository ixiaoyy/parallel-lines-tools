import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSheetRecipe } from '../../pages/tools/office/excel-merge/useSheetRecipe'
import { useMergeLabels } from '../../pages/tools/office/excel-merge/useMergeLabels'
import type { MergeError } from '../../pages/tools/office/excel-merge/table'
import type { ReplayRequest, ReplayResult } from './recipeBatch'
import { snapshotMonth, type MonthlyStep } from './monthlyIntent'
import { monthlyAnswer } from './monthlyAnswer'
import type { FileTask, Result } from './execute'
import { confirmsExport, decisionFor } from './mergeDecision'

type Failure = { kind:'error'; issue?: MergeError['issue']; detail?: MergeError['detail'] }

/** 保存的规则只接收一次。换原件、取消或离开时释放旧批次，导出后可继续使用同一快照，不把预览和回答交给模型。 */
export function useRecipeReplay() {
  const handoff = useSheetRecipe()
  const labels = useMergeLabels()
  const { t, i18n } = useTranslation()
  const zh = i18n.resolvedLanguage === 'zh'
  const say = (cn:string, en:string) => zh ? cn : en
  const worker = useRef<Worker>()
  const json=useRef<{result:Result;preview:Result}>()
  const month = useRef<{ step: MonthlyStep; proposal?: MonthlyStep }>()
  const [phase, setPhase] = useState<'idle' | 'changed' | 'preview' | 'done'>('idle')
  const monthRequest = (text: string) => handoff.incoming?.recipe.type!=='pingx-json-export-v1' && (phase === 'preview' || phase === 'done') && decisionFor(text) !== 'cancel'
    ? snapshotMonth(text, month.current) : undefined

  function release() {
    json.current=undefined
    worker.current?.terminate()
    worker.current = undefined
    month.current = undefined
  }
  useEffect(() => release, [])
  function reset() {
    release()
    setPhase('idle')
  }
  function abandon() {
    reset()
    handoff.abandon()
  }

  /** 旧表头不一致时展示每个槽位的实际变化，不直接按位置配对。 */
  function describe(data: ReplayResult | Failure, inspect:FileTask['monthly']): Result {
    if (data.kind === 'month') {
      month.current = {step:data.step, proposal:data.output.kind === 'columns' ? data.output.proposal : undefined}
      return monthlyAnswer(data.output, { english:!zh, monthly:inspect })
    }
    month.current = undefined
    if (data.kind === 'error') {
      reset()
      return { text: data.issue ? t(`excelMerge.errors.${data.issue}`, data.detail ?? {}) : t('excelMerge.errors.unexpected') }
    }
    if (data.kind === 'changed') {
      setPhase('changed')
      const details = data.changes.map(item => {
        const prefix = say('文件槽位 ', 'File slot ') + (item.index+1) + '：'
        if (!item.next) return prefix + say('未选择对应文件。','No file selected for this slot.')
        if (!item.before) return prefix + say('新增文件。','An extra file.')
        if (item.order) return prefix + say('字段顺序不同。','Column order changed.')
        return prefix + [
          item.missing.length ? say('缺少：','Missing: ') + item.missing.join('、') : '',
          item.extra.length ? say('新增：','New: ') + item.extra.join('、') : ''
        ].filter(Boolean).join('；')
      })
      details.push(say('只有列顺序变化时可以回复「按列名对齐」。单列改名可说明新列对应哪个原列。','For reordered columns reply align by name. For a renamed column specify its previous name.'))
      return { text:say('表头或文件槽位有变化，已暂停套用规则。','Headers or file slots changed. Saved rules are paused.'), details }
    }
    if (data.kind === 'done') {
      setPhase('done')
      return { file:data.file, text:t('excelMerge.done',{count:data.count}) }
    }
    setPhase('preview')
    const pending = data.conflicts && data.policy === 'ask'
    const more = data.pages > 1 ? say(' 第 '+(data.page+1)+'/'+data.pages+' 页，可说上一页或下一页。',' Page '+(data.page+1)+'/'+data.pages+'. Reply next or back.') : ''
    const text = pending
      ? say('有 '+data.conflicts+' 组内容冲突。按原件顺序，每组保留第一条、最后一条，还是全部保留？',
          data.conflicts+' conflicting groups. Keep first, keep last or keep all?')
      : say('预览共 '+data.count+' 行，移出 '+data.removed+' 行，异常 '+data.anomalies+' 行。核对后回复「确认导出」。',
          'Preview: '+data.count+' rows, '+data.removed+' removed, '+data.anomalies+' flagged. Reply export to continue.')
    const details = data.details.slice()
    if (data.blanks) details.unshift(t('excelMerge.missingFormulaResults',{count:data.blanks}))
    return {text:text + more, details}
  }

  /** 一次发送最多一个命令。交接失败或新文件未就绪时绝不回退为普通合并。 */
  async function run(files:File[], text:string, signal:AbortSignal, inspect:FileTask['monthly']): Promise<Result> {
    if (signal.aborted) throw new DOMException('Cancelled','AbortError')
    if (decisionFor(text) === 'cancel') {
      abandon()
      return {text:say('已取消。','Cancelled.')}
    }
    if (files.length) reset()
    const recipe=handoff.incoming?.recipe
    if (recipe?.type==='pingx-json-export-v1') {
      if (files.length) {
        const {previewJsonRecipe}=await import('./jsonReplay')
        const batch=await previewJsonRecipe(recipe,files,signal,!zh)
        signal.throwIfAborted()
        if (!batch || 'issue' in batch) {
          setPhase('changed')
          if (batch?.issue) return {text:batch.issue}
          return {text:say('这批文件与已保存的字段不匹配，已停止导出。请换文件或说明新的要求。','The file does not match the saved fields. Export stopped. Choose another file or describe a new request.')}
        }
        json.current=batch
        setPhase('preview')
        return batch.preview
      }
      if (json.current) {
        if (!confirmsExport(text)) return json.current.preview
        // 只交付已核对的快照，不读取第二遍，重复确认不再占用新版本。
        const {result}=json.current
        json.current=undefined
        setPhase('done')
        return result
      }
      return {text:say('把要处理的文件发来吧。','Please attach the files.')}
    }
    if (!handoff.incoming || (!files.length && !worker.current)) return {text:say('把要处理的文件发来吧。','Please attach the files.')}
    const channel = worker.current ??= new Worker(new URL('./recipeBatch.worker.ts', import.meta.url), {type:'module'})
    const batch = files.length ? {files, recipe:recipe!, labels} : undefined
    return new Promise<Result>((resolve, reject) => {
      const abort = () => finish()
      const timeout = setTimeout(abort, 120000)
      function finish(data?: ReplayResult | Failure) {
        clearTimeout(timeout)
        signal.removeEventListener('abort',abort)
        channel.onmessage = channel.onmessageerror = channel.onerror = null
        if (!data || worker.current !== channel || signal.aborted) {
          if (worker.current === channel) reset()
          reject(new Error('worker_failed'))
        } else resolve(describe(data, inspect))
      }
      signal.addEventListener('abort',abort,{once:true})
      channel.onmessage = event => finish(event.data)
      channel.onerror = channel.onmessageerror = abort
      try { channel.postMessage({text, batch, month:batch ? undefined : monthRequest(text), english:!zh} satisfies ReplayRequest) }
      catch { abort() }
    })
  }
  return { ...handoff, phase, reset, abandon, run, monthRequest }
}
