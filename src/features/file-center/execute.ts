import { caseDelivery } from './caseRowsDelivery'
import { readSelection } from './caseSelection'
import { failedImage, omitImage } from './repairPlan'
import { jpegStep, jpegReply } from './jpegConsent'
import type { PhotoOutput } from './fileVersions'
import { imageInputs, imageStep, parseCompressionSpec, reviseEncoding } from './imageSpec'
import { ambiguousPages, continuesPdf, extraSheetConditions, formatOf, localPlan, pendingKey, repeatRequest, retainRows, type Check, type Context, type Plan, type Step } from './intent'
import { jsonMessage, jsonQuestion, jsonReply } from './jsonIntent'
import { bindReply, bindingQuestion, checkBinding, proposedName } from './fieldBinding'
import { sameWorkbook, continueRecords, withinWorkbook, replayColumns } from './recordRevision'
import { reviseAlignment } from './alignment'
import { recordStep } from './recordStep'
import { recordSession } from './recordSession'
import { pdfInputs } from './toPdf'
import type { SheetInspection } from './checkSheets'
import { projectRecipe } from './recipeProjection'
import { monthlyAnswer } from './monthlyAnswer'
import type { Analysis } from '../../pages/tools/office/excel-merge/analysis/monthly'
import type { SheetRecipe } from '../../pages/tools/office/excel-merge/workflowRecipe'
import { answerFor, askConflict, choiceAt, decisionFor, type Answers, type PendingMerge } from './mergeDecision'

export type Result = {
  photos?: PhotoOutput[]
  reissued?: true
  recipe?: SheetRecipe
  pending?: PendingMerge
  text: string
  details?: string[]
  file?: File
  pages?: number
  plan?: Plan
  review?: Context
}

export type FileTask = {
  pending?: PendingMerge
  text: string
  messages: string[]
  files: File[]
  last?: File
  previous?: Plan
  decision?: unknown
  approvedLayout?: Context['layout']
  english?: boolean
  inspect?: (value: SheetInspection) => void
  monthly?: (data: Analysis) => void
}

const sheet = (format: string) => format === 'csv' || format === 'xlsx'
const invalid = () => new Error('invalid_file_action')
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** 计划可能跨窗口传回。先校验结构，避免上轮非法参数混入本轮。实际列映射仍由核对程序验证。 */
function isCheck(value: unknown): value is Check {
  const pairs = (rows: unknown, max: number) => Array.isArray(rows) && rows.length > 0 &&
    rows.length <= max && rows.every(pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(name => typeof name === 'string' && name.trim()))
  return object(value) && Object.keys(value).length === ('tolerance' in value ? 5 : 4) &&
    typeof value.trimKeys === 'boolean' && typeof value.literal === 'boolean' &&
    pairs(value.keys, 3) && (value.values === 'common' || pairs(value.values, 99)) && (!('tolerance' in value) ||
      (typeof value.tolerance === 'string' && /^\d{1,13}(?:\.\d{1,2})?$/.test(value.tolerance)))
}

/** 实际文件而非模型声明决定格式与引用合法性。未引用分支、未有成品、额外步骤或参数一律拒绝。 */
export function validatePlan(raw: unknown, formats: string[], last: string | null, messages?: string[], layout?:Context['layout']): Plan {
  if (!object(raw) || Object.keys(raw).length !== 1 || !Array.isArray(raw.steps) ||
    !raw.steps.length || raw.steps.length > 8) throw invalid()
  const sources = new Map(formats.map((f, i) => ['f' + (i + 1), f]))
  if (last) sources.set('last', last)
  const used = new Set<string>()
  const rawSteps = raw.steps
  const steps = rawSteps.map((step, i): Step => {
    if (!object(step) || !Array.isArray(step.from) || !step.from.length || step.from.length > 20 ||
      new Set(step.from).size !== step.from.length) throw invalid()
    const from = step.from.map((ref: unknown) => {
      if (typeof ref !== 'string' || !sources.has(ref)) throw invalid()
      used.add(ref)
      return ref
    })
    const inputs = from.map(ref => sources.get(ref)!)
    const count = Object.keys(step).length
    const images = imageStep(step,from,inputs,messages)
    if (images) {
      sources.set('s'+(i+1),'images')
      return images
    }
    const record = recordStep(step, from, inputs, messages, layout?.find(item=>item.source===from[0])?.paths)
    if (record) {
      if (record.op === 'monthly' && i !== rawSteps.length - 1) throw invalid()
      const type = record.op === 'export' ? record.as : record.op === 'monthly' ? 'xlsx' : 'rows'
      if (type === 'rows' && i === rawSteps.length - 1) throw invalid()
      sources.set('s' + (i + 1), type)
      return record
    }
    sources.set('s' + (i + 1), step.op === 'check' ? 'xlsx' : 'pdf')
    // 模型只需描述成品顺序。已有 PDF 保留原页，纯 PDF 仍由 merge 处理。
    if (step.op === 'pdf' && count === 2 && inputs.some(f => f !== 'pdf') &&
        inputs.every(f => f === 'pdf' || f==='images' || pdfInputs.includes(f))) return { op: 'pdf', from }
    if (step.op === 'merge' && count === 2 && from.length >= 2 && inputs.every(f => f === 'pdf')) return { op: 'merge', from }
    if (step.op === 'extract' && count === 3 && from.length === 1 && inputs[0] === 'pdf' &&
      typeof step.pages === 'string' && step.pages && step.pages.length <= 512) {
      return { op: 'extract', from, pages: step.pages }
    }
    if (step.op === 'check' && count === ('take' in step ? 4 : 3) && from.length === 2 && inputs.every(input=>sheet(input) || input==='rows') && isCheck(step.rules)) {
      // 同名列全选只来自本地明确要求或其重跑，模型不能用通配符扩大核对范围。
      if (messages && step.rules.values === 'common') throw invalid()
      // 记录集的核对只使用对话明确提到的业务列名，不能拿授权结构里的其他路径扩大范围。
      if (messages && inputs.includes('rows') && step.rules.values!=='common') {
        const names=[...step.rules.keys,...step.rules.values].flat()
        if (names.some(name=>!messages.some(line=>!line.startsWith('助手：') && line.replace(/^用户：/,'').includes(name)))) throw invalid()
      }
      // checkSheets 在已解析的真实表头上校验完整规则、列映射和金额精度。
      if ('take' in step) {
        if (typeof step.take!=='string' || !readSelection(step.take,messages) || i===rawSteps.length-1) throw invalid()
        sources.set('s'+(i+1),'rows')
        return {op:'check',from,rules:step.rules,take:step.take}
      }
      return { op: 'check', from, rules: step.rules }
    }
    throw invalid()
  })
  if (steps.slice(1).some((_, i) => !used.has('s' + (i + 1)))) throw invalid()
  return { steps }
}

/** 只为明确要求原行的单路 JSON 读取补列。整行筛选、去重、分支和投影都可能因补列改变结果。 */
function needsOriginalRow(steps:Step[],index:number) {
  let ref='s'+(index+1)
  for (let i=index+1;i<steps.length;i++) {
    const step=steps[i]
    if (!step.from.includes(ref)) continue
    if (steps.slice(i+1).some(next=>next.from.includes(ref))) return false
    if (step.op==='check') return !!readSelection(step.take)?.full && step.rules.values!=='common'
    if (step.op!=='filter' || !step.field) return false
    ref='s'+(i+1)
  }
  return false
}

/** 顺序处理依赖，任一步出错不把中间文件当成最终交付。只在浏览器内缓存仍有后续引用的副本。 */
async function runPlan(task: FileTask, plan: Plan, signal: AbortSignal, answers: Answers = { choices:{} }): Promise<Result> {
  const files = new Map(task.files.map((file, i) => ['f' + (i + 1), file]))
  if (task.last) files.set('last', task.last)
  let result: Result = { text: '' }
  let selectedDelivery:ReturnType<typeof caseDelivery>|undefined
  let bodyCopy = false
  let wordSource = false
  // 只在结果直接交付为合并工作簿或月报时允许沿用已存公式值。中间表再用于核对时仍严格拒绝公式。
  const last = plan.steps.at(-1)
  const mergeCells = (last?.op === 'monthly' || last?.op === 'export' && last.as === 'xlsx') &&
    !plan.steps.slice(0,-1).some(step => step.op === 'export' || step.op === 'check')
  const records = recordSession(signal, mergeCells, task.english)
  const batches = new Map<string,PhotoOutput[]>()
  const origins = new Map<string, string[][]>()
  const sourceColumns = new Map<string, string[]>()
  try {
    for (const [index, step] of plan.steps.entries()) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
      const id = 's' + (index + 1)
      const keep = plan.steps.slice(index + 1).flatMap(next => next.from)
      if (step.op === 'json' || step.op === 'pick' || step.op === 'collect' || step.op === 'rename' || step.op === 'tidy' || step.op === 'filter' || step.op === 'unique' || step.op === 'export' || step.op === 'monthly') {
        const output = await records.run(step, id, files, keep, choiceAt(answers,index),
          step.op==='json' && needsOriginalRow(plan.steps,index))
        if (step.op === 'json') {
          if (output.jsonIssue) return {text:jsonMessage(output.jsonIssue,task.english)}
          if (output.askJson) {
            const {kind, field} = output.askJson
            const term = field === undefined ? step.each : step.columns[field]?.[0]
            const suggestion = term ? proposedName(output.askJson.names,term) : undefined
            const selected=plan.steps.at(-2)
            const delivery=selected?.op==='pick' && plan.steps.at(-1)?.op==='export' ? selected.fields : undefined
            return {...jsonQuestion(output.askJson,step,task.english,suggestion,delivery),
              pending:{plan,index,choices:{},page:0,json:{kind,field,suggestion,unmatched:output.askJson.unmatched,move:output.askJson.move}}}
          }
        }
        if (step.op === 'monthly') {
          if (!output.monthly) throw invalid()
          const month = monthlyAnswer(output.monthly, task)
          if (!month.file) {
            // 没有有效金额或超出导出精度时仍可在原计划里改列，不把旧成品当本次月报。
            const proposal = output.monthly.kind === 'columns' ? output.monthly.proposal : step
            return { ...month, pending:{ plan, index, choices:answers.choices, page:0, monthly:proposal } }
          }
          return { ...month, plan }
        }
        // 后续步骤不得看到未决记录。关闭本次线程，回答后只在本机按原材料恢复计划。
        if (output.alignment) {
          const {ref, before, columns} = output.alignment
          const slot = ref.slice(1)
          return {
            text: task.english ? 'Which column should replace ' + before + ' in file ' + slot + '?' :
              '第' + slot + '份的「' + before + '」应该怎么对应？',
            details:[(task.english ? 'Columns: ' : '实际列名：') + columns.join('、'),
              task.english ? 'Use: File ' + slot + ': source → target' : '可以这样补充：第' + slot + '份的原列名对应目标列名。'],
            pending:{plan,index,choices:{},page:0,alignment:[ref,before]}
          }
        }
        if (output.headers) return {
          text: task.english ? 'Which column identifies a duplicate?' : '按哪一列判断重复？',
          details:[output.headers.join('、')],
          pending:{ plan, index, choices:answers.choices, page:0, missingKey:true }
        }
        if (output.conflict) return askConflict(output.conflict, plan, index, answers, task.english)
        if (output.origins) origins.set(id, output.origins)
        for (const [ref, columns] of output.sourceColumns ?? []) {
          // 每份原件单独核对，下游筛选不能漏掉列名不同的整批记录。
          const binding = checkBinding(plan,index,ref,columns,task.pending?.blank)
          if (binding) return {...bindingQuestion(binding,task.english),pending:{plan,index,choices:{},page:0,binding}}
          sourceColumns.set(ref, columns)
        }
        if (step.op !== 'export') continue
        const audit = output.auditCount && step.as === 'xlsx'
          ? (task.english ? ' See the source sheet for details.' : '处理记录和原行见来源表。') : ''
        result = selectedDelivery && output.file ? selectedDelivery(output.file) :
          { file: output.file, text: (task.english ? output.count + ' records.' : '共 ' + output.count + ' 条。') + audit }
      } else if (step.op === 'check') {
        const { checkSheets, checkedRecords } = await import('./checkSheets')
        const input = await records.forCheck(step.from,files,origins)
        const links=step.from.map(ref => origins.get(ref))
        if (step.take) {
          const selection=readSelection(step.take)
          if (!selection) throw invalid()
          const rows=await checkedRecords(input,step.rules,signal,links,selection,task.english)
          if (last?.op==='export' && last.as==='xlsx' && last.from[0]===id && index===plan.steps.length-2)
            selectedDelivery=caseDelivery(selection,rows,task.english)
          await records.run({op:'checked',from:step.from,rows},id,files,keep)
          continue
        }
        const { summary, details, file } = await checkSheets(input, step.rules, signal, links,
          index === plan.steps.length - 1 ? task.inspect : undefined, task.english)
        result = { file, details, text: summary }
      } else {
        // 图片组在本机按引用展开，只有用户最后要下载多张时才打包。
        const input = step.from.flatMap(ref => batches.get(ref)?.map(item=>item.file) ?? [files.get(ref)!])
        if (step.op==='compress' || step.op==='resize') {
          const {imageBatch}=await import('./imageBatch')
          const terminal=index===plan.steps.length-1
          const resized=step.from.some(ref=>ref.startsWith('s') && plan.steps[Number(ref.slice(1))-1]?.op==='resize')
          const batch=await imageBatch(step,input,terminal,resized,signal,task.english)
          // 对照关系随真实引用传递，不能拿最后输出的下标猜原图顺序。
          const sources=step.from.flatMap(ref=>batches.get(ref)?.map(item=>item.source) ?? [ref])
          if ('issue' in batch) return failedImage(task,plan,index,batch.failed===undefined ? undefined : sources[batch.failed],batch.issue)
          const photos=batch.photos.map((item,i)=>({...item,source:sources[i]}))
          if (!terminal) {
            batches.set(id,photos)
            for (const ref of step.from) if (!keep.includes(ref)) {batches.delete(ref);files.delete(ref)}
            continue
          }
          if (batch.over!==undefined && batch.delivery) {
            const warning=task.english ? 'This image did not reach the target size. Try smaller dimensions or lower quality.' :
              '这张图片未达到目标大小，可尝试减小尺寸或降低质量。'
            const problem=failedImage(task,plan,index,sources[batch.over],warning)
            if (problem.pending) {
              problem.pending.offer={file:batch.delivery,photos,details:batch.details,text:batch.text}
              problem.details=[batch.text,...(batch.details ?? []),task.english ? 'To keep these sizes, reply export as is.' :
                '如需这批文件，可以说「按实际大小导出」。']
            }
            return problem
          }
          result={file:batch.delivery,photos,text:batch.text,details:batch.details}
        } else if (step.op === 'pdf') {
          const { assemblePdf } = await import('./assemblePdf')
          const text = input.some(file => /\.(docx|txt)$/i.test(file.name))
          bodyCopy ||= text
          wordSource ||= input.some(file => /\.docx$/i.test(file.name))
          result = { text: '', ...await assemblePdf(input, signal, task.english) }
        } else {
          const { processPdf } = await import('./pdfOperations')
          const action = step.op === 'merge' ? { op: 'merge' as const } : { op: 'extract' as const, pages: step.pages }
          const pdf = await processPdf(input, action, signal)
          // 连续改页不把英文后缀层层叠在文件名上。按语义命名，输出仍是独立副本。
          const stem = step.op === 'merge' ? (task.english ? 'Merged' : '合并文档')
            : task.english ? 'Selected pages' : '选页副本'
          const label = stem + ' · ' + pdf.pages + (task.english ? 'p' : '页')
          result = { text: '', pages: pdf.pages, file: new File([pdf.file], label + '.pdf', { type: 'application/pdf' }) }
        }
      }
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
      if (!result.file?.size) throw invalid()
      files.set(id, result.file)
      for (const ref of step.from) if (!keep.includes(ref)) { files.delete(ref); batches.delete(ref) }
    }
  } finally {
    records.close()
  }
  if (bodyCopy && result.file?.type === 'application/pdf') {
    // 混排保留原有 PDF 页的文字层，转换限制只适用于本次从文档生成的正文。
    result.text = wordSource
      ? (task.english ? 'Word layout and illustrations are not retained. Converted text is not selectable.' : 'Word 仅保留正文，不含原版式和插图。转换后的正文不可选中。')
      : (task.english ? 'Converted text is not selectable.' : '从文本文件转换的正文不可选中。')
  }
  // 成品成功后才构造规则；未决问题、失败或不完整的投影不提供保存。
  const recipe = projectRecipe(plan, task.files.map(formatOf), sourceColumns)
  return { ...result, plan, ...(recipe ? { recipe } : {}) }
}

/** 补齐缺列只影响当前批次；连续追问携带本批留空决定，不写入成品的可重跑计划。 */
async function perform(task:FileTask,plan:Plan,signal:AbortSignal,answers?:Answers):Promise<Result> {
  // JPEG 转换会改变透明区域；先在对话中问一次，用户同意之前不执行任何转换步骤。
  const index=jpegStep(plan,task.files,task.last)
  if (index!==undefined) return {
    text:task.english ? 'JPEG does not support transparency. Transparent areas will be white. Continue with JPEG?' :
      'JPEG 不支持透明背景，透明区域会变成白色。仍然转为 JPEG 吗？',
    pending:{plan,index,page:0,choices:{},jpeg:true}
  }
  const result = await runPlan(task,plan,signal,answers)
  if (result.pending && task.pending?.blank?.length) result.pending.blank = task.pending.blank
  return result
}

/** 只有确实需要理解原话时才提取结构。结构来自同一批原件，不使用文件名、数据值和数组下标。 */
async function previewRequest(task:FileTask,formats:string[],last:string|null,signal:AbortSignal):Promise<Result> {
  const review:Context={messages:task.messages.slice(-6),formats,last}
  // 用户把范围限定在现有结果内时，规划不需要、也不应再带原 JSON 字段。
  if (!formats.includes('json') || last==='xlsx' && withinWorkbook(task.text)) return {text:'',review}
  const records=recordSession(signal)
  const layout:NonNullable<Context['layout']>=[]
  try {
    for(const [i,format] of formats.entries()){
      if(format!=='json') continue
      const source='f'+(i+1)
      const result=await records.run({op:'structure',from:[source]},source,new Map([[source,task.files[i]]]),[])
      if(result.jsonIssue) return {text:jsonMessage(result.jsonIssue,task.english)}
      if(result.paths?.length) layout.push({source,paths:result.paths})
    }
  } finally { records.close() }
  if(layout.length) review.layout=layout
  return {text:'',review}
}

/** 两个站点共用的文件处理边界。判明请求才执行，无法判断时返回最小上下文，绝不自行向外提交材料。 */
export async function executeTask(task: FileTask, signal: AbortSignal): Promise<Result> {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
  const { files, text, last, previous, decision, english } = task
  if (!files.length || files.some(file => !(file instanceof File))) throw invalid()
  const formats = files.map(formatOf)
  const pdf = last ? formatOf(last) : null
  const tables = files.length === 2 && formats.every(f=>sheet(f) || f==='json')
  if (task.pending && !decision) {
    const action = decisionFor(text)
    if (action === 'cancel') return { text:english ? 'Cancelled.' : '已取消。' }
    if (task.pending.imageFailure) {
      const {slot,count,action,format}=task.pending.imageFailure
      const dropping=action==='skip'
      if (!Number.isInteger(slot) || slot<0 || slot>=count || count!==files.length+(dropping?1:0)) throw invalid()
      // 删去附件后先按原槽位校验待恢复计划，再按当前实际文件校验重新编号的引用。
      const before=formats.slice()
      if (dropping) before.splice(slot,0,format)
      const prior=validatePlan(task.pending.plan,before,pdf)
      // 没有换件且明确接受实际大小才取回已检查过的候选，不再次调用编码器或模型。
      if (!action && task.pending.offer && task.pending.index===prior.steps.length-1 &&
          prior.steps.at(-1)?.op==='compress' && /^(?:按实际大小导出|按现有大小导出|就这样导出|export as is)[。!！]?$/i.test(text.trim())) {
        const {file,photos,text:summary,details}=task.pending.offer
        return {file,photos,text:summary,details,plan:prior}
      }
      if (action==='retry' || action==='replace' || dropping) {
        const revised=dropping ? omitImage(prior,slot) : prior
        if (!revised) throw invalid()
        return perform(task,validatePlan(revised,formats,pdf),signal)
      }
      // 即使压缩后还需要合订，也只修改未达标的那一步，不能丢掉后续交付要求。
      const failed=prior.steps[task.pending.index]
      if (failed?.op==='compress') {
        const request=reviseEncoding(failed.request,text)
        if (request) {
          failed.request=request
          return perform(task,validatePlan(prior,formats,pdf),signal)
        }
      }
      // 允许在失败后直接调整目标，不把旧失败问题当作额外的一步处理。
      return executeTask({...task,pending:undefined,previous:prior},signal)
    }
    const plan = validatePlan(task.pending.plan, formats, pdf)
    if (task.pending.jpeg) {
      const index=jpegStep(plan,files,last)
      if (index===undefined || index!==task.pending.index) throw invalid()
      const answer=jpegReply(plan,index,text)
      if (answer==='cancel') return {text:english?'Cancelled.':'已取消。'}
      if (answer==='continue') return runPlan(task,plan,signal)
      return perform(task,validatePlan(plan,formats,pdf),signal)
    }
    const retained = retainRows(text,plan)
    if (retained) return perform(task, retained, signal)
    if (task.pending.binding) {
      const blank = bindReply(plan,task.pending,text)
      return perform({...task,pending:{...task.pending,blank}},validatePlan(plan,formats,pdf),signal)
    }
    if (task.pending.json) {
      const revised = jsonReply(plan,task.pending,text)
      return perform(task,validatePlan(revised,formats,pdf),signal)
    }
    // 用户修正原件对应关系时必须重算，任何旧的按键取舍都不再适用。
    const revision = reviseAlignment(text, plan, task.pending.alignment)
    if (revision || task.pending.alignment) return perform(task, validatePlan(revision ?? plan, formats, pdf), signal)
    return perform(task, plan, signal, answerFor(task.pending, plan, text))
  }
  // 只索取本批已经生成的工作簿，不重新解析原件，也不重问冲突或调用模型。
  if (!decision && last && pdf==='xlsx' && previous && sameWorkbook(text)) {
    return {text:english ? 'Here is the current workbook.' : '这是当前版本。',file:last,plan:previous,reissued:true}
  }
  // 歧义先由本人澄清，不能交给模型猜页码，也不能清空上版成品。
  if (!tables && ambiguousPages(text)) {
    return { text: '请用逗号分隔页码，例如「提取 PDF 第 1、3-5 页」。' }
  }
  // 仅换一批新附件时可沿用对话中已验证的操作，必须覆盖新批次所有原件，绝不跨批引用旧成品。
  const again = !last && previous && repeatRequest(text)
  if (again) {
    // 空白补件不能授权删行。明确要求沿用时才可重跑包含去重的计划。
    if (!text.trim() && previous.steps.some(s => s.op === 'unique' || (s.op === 'tidy' && s.key))) {
      return {text:english ? 'What should I do with these files?' : '你想怎么处理这些文件？'}
    }
    const refs = new Set(previous.steps.flatMap(step => step.from))
    if (refs.has('last') || !files.every((_, i) => refs.has('f' + (i + 1))) ||
      [...refs].some(ref => ref.startsWith('f') && Number(ref.slice(1)) > files.length)) {
      return { text: english ? 'What should I do with these files?' : '你想怎么处理这些文件？' }
    }
    try { validatePlan(previous, formats, null) } catch {
      // 附件数量相同也可能更换了类型，旧规则不适用时由用户补充目标。
      return { text: english ? 'What should I do with these files?' : '你想怎么处理这些文件？' }
    }
  }
  // 只把本次明确的列名回答接到上一个未完成的键要求；复合指令仍以原话进入规划。
  const key = tables && !decision && !again ? pendingKey(task.messages.at(-2) ?? '') : undefined
  // 先接上本次匹配键，再由完整解析器分离可执行的匹配选项，不能把忽略首尾空白误判成额外步骤。
  const clarification = key && !/^(?:按|以|根据|用|请|把|帮我|不要|取消)/.test(text)
    ? '按' + key + '核对' + text.replace(/^(?:核对|比对|对比|比较)/, '') : text
  const proposal = decision ?? (again ? previous : localPlan(clarification, formats, pdf, previous))
  if (decision && object(decision) && Object.keys(decision).length === 1 &&
    typeof decision.question === 'string' && decision.question.trim() && decision.question.length <= 360) {
    return { text: decision.question }
  }
  if (!proposal) {
    // 明确的单张容量如果拼错或超限，沿用原有提示，不要求用户为纠正数值使用额度。
    if (formats.every(type=>imageInputs.includes(type)) && /压缩|压到|压至|压图/.test(text) &&
        !/pdf|合订|合并|抠图|背景|裁剪|旋转|[?？]/i.test(text)) {
      const parsed=parseCompressionSpec(/图片|照片|图像|压图/.test(text) ? text : '图片'+text)
      if (parsed?.kind==='clarify' && parsed.invalidNumber) return {text:parsed.message}
    }
    const matching = tables && pendingKey(text)
    if (matching) return askForColumns(files, signal, english, matching)
    const comparing=formats.includes('json') ? /核对|对比|比对|对账|比较|compare/i :
      /查|核对|对比|一致|差异|比对|对账|比较|compare (?:the )?two (?:tables|spreadsheets)/i
    if (tables && comparing.test(text) && !/按|以|根据|规则|用|对应/.test(text) &&
        !extraSheetConditions(text) && !previous) {
      return askForColumns(files, signal, english)
    }
    if (formats.includes('other')) return { text: english ? 'File type not supported. Choose an allowed format.' : '文件类型不支持，请选择允许的文件格式。' }
    return previewRequest(task,formats,pdf,signal)
  }
  try {
    let plan = again && !decision ? replayColumns(previous) : validatePlan(proposal, formats, pdf, decision ? task.messages : undefined,decision ? task.approvedLayout : undefined)
    if (decision && last && pdf==='xlsx') {
      // 新步骤先单独按本次授权校验；合入已完成的步骤后再检查全部引用，不能放宽本次授权范围。
      if (withinWorkbook(text) && plan.steps.some(step=>step.from.some(ref=>ref.startsWith('f')))) throw invalid()
      const revision=previous && continueRecords(previous,plan)
      if (revision) plan=validatePlan(revision,formats,null)
    }
    // 补件计划必须同时使用上一版和全部新附件。缺失引用时不能交付看似成功的残件。
    if (continuesPdf(text)) {
      const refs = new Set(plan.steps.flatMap(step => step.from))
      if (pdf !== 'pdf' || !refs.has('last') || !files.every((_, i) => refs.has('f' + (i + 1)))) throw invalid()
    }
    const result=await perform(task, plan, signal)
    // 字面匹配失败才提供结构辅助。普通转换和本机可消歧的追问不增加费用确认。
    const pending=result.pending
    if (!decision && !again && pending?.json?.unmatched && !pending.json.suggestion) {
      const preview=await previewRequest(task,formats,pdf,signal)
      if (preview.review?.layout) return {...result,review:preview.review}
    }
    return result
  } catch (err) {
    if (tables && err instanceof Error && ['missing_column', 'duplicate_column'].includes(err.message)) {
      return askForColumns(files, signal, english)
    }
    throw err
  }
}

/** 列名只给本人核实，不拼进后续模型输入。 */
async function askForColumns(files: File[], signal: AbortSignal, en?: boolean, key?: string) {
  const { sheetHeaders } = await import('./checkSheets')
  // JSON 的列取决于明细层级，未指定匹配关系时只问业务问题，不用表格读取器猜结构。
  const columns = files.some(file=>formatOf(file)==='json') ? [] : await sheetHeaders(files, signal)
  return {
    text: key ? (en ? 'Which fields should I compare?' : '按' + key + '匹配后，你想核对哪些字段？') :
      en ? 'What identifies a matching record, and which values should I compare?' :
      '两份文件里，什么算同一条记录？你希望核对哪些内容？',
    details: columns.length ? [
      ...columns.map((cols, i) => (i ? 'B · ' : 'A · ') + files[i].name + '：' + cols.join('、')),
      en ? 'Compare fields by key. Use → for different names or ask for all common columns.' :
        '列名不同时用「对应」连接两边。也可以说核对其余同名列。'
    ] : undefined,
  }
}
