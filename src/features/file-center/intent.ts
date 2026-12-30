import { exactRepeat } from './batchRevision'
import { caseRequest } from './caseSelection'
import { imageInputs, imageSpec, reviseEncoding, type ImageStep } from './imageSpec'
import type { JsonLayout } from './jsonLayout'
import type { RecordStep } from './recordStep'
import { pdfInputs } from './toPdf'
import { jsonPlan } from './jsonIntent'
import { reviseAlignment } from './alignment'
import { tablePlan } from './mergeIntent'
import { monthlyPlan } from './monthlyIntent'

export type Check = {
  keys: [string, string][]; values: [string, string][] | 'common'
  trimKeys: boolean; literal: boolean; tolerance?: string
}
export type Step =
  | import('./documentIntent').DocumentStep
  | ImageStep
  | RecordStep
  | { op: 'pdf'; from: string[] }
  | { op: 'merge'; from: string[] }
  | { op: 'extract'; from: string[]; pages: string }
  | { op: 'check'; from: string[]; rules: Check; take?:string }
export type Plan = { steps: Step[] }
export type Context = { messages: string[]; formats: string[]; last: string | null; layout?:JsonLayout }

/** 只在用户明确要把新附件接到上一版时保留 PDF；换批、否定或咨询不能引用旧文件。 */
export function continuesPdf(text: string) {
  const value = text.normalize('NFKC').replace(/\s/g, '')
  if (/不|别|取消|无需|怎么|如何|能否|可以吗|[?？]/.test(value)) return false
  if (/^(?:请|帮我|再)*(?:追加|附加)(?:到)?(?:末尾|最后面?|后面)?[。!]*$/.test(value)) return true
  return /(?:追加|附加|加到|放到|放在|接到|接在|插到|插入|拼到|并入|合并到)/.test(value) &&
    /(?:上一版|上一个|上一份|上次的|刚才的|刚生成的|之前的)/.test(value)
}

/** 有新附件、无新要求时沿用上轮；有其他条件则按新要求重新判断。 */
export function repeatRequest(text: string) {
  return !text.trim() || exactRepeat(text)
}

const clean = (s: string) => s.normalize('NFKC').trim().replace(/[\s，,、。!！]+$/g, '')
const start = /^(?:麻烦|请)?(?:你)?(?:帮我|给我|帮忙)?(?:直接)?(?:把|将)?/
const pdf = /^(?:(?:这|那)?(?:些|几份|两个|两份|一份|个|份|批|张|两张|几张)?(?:附件|文件|图片|图|照片|文档|word|docx|txt|材料|它们|它))?(?:都|一起|直接|先|合在一起|合并)?(?:转|转为|转成|转到|转换为|转换成|转换|生成|做成|导出为|导出成|另存为)(?:一个|一份|1个|1份)?pdf(?:文件|文档|格式)?$/i

/** 明确的转换要求走本机捷径。必须整句匹配，不能把附加条件、提问或否定指令截成转 PDF。 */
export function simplePdf(text: string) {
  const query = clean(text).replace(/\s+/g, '').replace(start, '')
  return pdf.test(query) || /^convert(?:the|these|this)?(?:images?|files?|documents?)?topdf$/i.test(query)
}

/** 引号内的字面列名不按连接词拆开；异名列必须明确给出左右对应关系。 */
function namedPairs(raw: string, quoted: string[]): [string, string][] | undefined {
  if (!raw || /[?？;:；：+=<>≠%≤≥]|不含|忽略|剔除|以内|大于|小于|超过|误差|容差|允许|排除|差额|差值|偏差|不得|绝对|筛选|正则|仅限|至少|最多|不超过|只统计/.test(raw)) return
  if (/第一[份张]|第二[份张]|分别|映射|另一/.test(raw)) return
  const result: [string, string][] = []
  for (const pair of raw.split(/、|,|和|以及|与/)) {
    const fields = pair.split(/对应|→/).map((part, side) => {
      // 只去掉与当前方向一致的侧标，不能把反向对应自动调换。
      if (/对应|→/.test(pair)) part = part.replace(side ? /^\s*B表?的/i : /^\s*A表?的/i, '')
      const name = part.trim()
      const token = /^\uE000(\d+)\uE001$/.exec(name)
      return token ? quoted[Number(token[1])] : name
    })
    if (fields.length > 2 || fields.some(field => !field?.trim() || /[\uE000\uE001\r\n]/.test(field))) return
    result.push([fields[0], fields[1] ?? fields[0]])
  }
  return result
}

/** 只解析整段、显式的匹配选项；支持用户在拿到结果后单独修改一项。 */
function comparisonOptions(text: string) {
  const options: Partial<Pick<Check, 'trimKeys' | 'literal'>> = {}
  const parts = text.split(',')
  while (parts.length) {
    const option = parts.at(-1)!.replace(/\s/g, '')
    if (/^(?:关联键|匹配列|键)(?:忽略|去掉|保留)首尾(?:空白|空格)$/.test(option)) {
      if ('trimKeys' in options) break
      options.trimKeys = !option.includes('保留')
    } else if (/^(?:核对字段)?(?:允许|不允许)(?:相同字面的)?数字和文本(?:按字面)?匹配$/.test(option)) {
      if ('literal' in options) break
      options.literal = !option.includes('不允许')
    } else break
    parts.pop()
  }
  return { body: parts.join(',').trim(), options }
}

/** 复合目标交回规划。用户明确用引号标出的列名可以包含动作词。 */
export function extraSheetConditions(text: string) {
  const request = text.replace(/「[^」]+」|『[^』]+』|"[^"]+"|'[^']+'|\u201c[^\u201d]+\u201d/g, '')
  return /然后|之后|接着|再(?:只|把|将|按|用|筛|合|保留|去重|输出|导出)|只(?:要|留|保留|显示|输出)|仅(?:留|保留|显示|输出)|筛选|去重|汇总|排序|导出|生成|剔除|排除|忽略|不含|同时|并且|并(?:将|把|给|标|列出|整理|保留)|整理成|[,，;；]\s*(?:合并|标出|标记|列出|保留|显示|输出|给我)/.test(request)
}

/** 业务词完全由对话提供。换一个字段时保留本轮已经确认的关联条件，不切换匹配口径。 */
export function explicitComparison(text: string, previous?: Check): Check | undefined {
  if (/[\uE000\uE001]/.test(text)) return
  const quoted: string[] = []
  const masked = text.replace(/「([^」]+)」|『([^』]+)』|"([^"]+)"|'([^']+)'|\u201c([^\u201d]+)\u201d/g,
    (_, ...matches) => '\uE000' + (quoted.push(matches.slice(0, 5).find(Boolean)) - 1) + '\uE001')
  // 中英文都能只凭明确列名本机执行，英文列名保留大小写。
  const normalized = clean(masked)
    .replace(/^compare (.+?) (?:by|using) (.+)$/i, '按$2核对$1')
    .replace(/^match (.+?)[, ]+compare (.+)$/i, '按$1核对$2')
    .replace(/, *trim keys$/i, ',关联键忽略首尾空白')
    .replace(/, *match numbers and text$/i, ',允许数字和文本匹配')
    .replace(/核对(?:all )?common columns$/i, '核对同名列')
  const { body, options } = comparisonOptions(normalized)
  if (!body && previous && Object.keys(options).length) return { ...previous, ...options }
  if (!body || extraSheetConditions(body)) return
  const tolerance = body.match(/(?:,?\s*(?:绝对)?(?:相差|差额|差值|误差)(?:超过|大于)\s*(\d+(?:\.\d{1,2})?)\s*元?(?:才|就)?(?:算|视为|标为|算作|标记为)?(?:不一致|有问题|问题|差异|异常|有差异)?)$/)
  const query = body.slice(0, tolerance?.index).replace(start, '')
    .replace(/^(?:这|那)?(?:两个|两份|两张|2个|2份|2张)(?:文件|表格|表|附件|excel|csv|json(?:文件)?)[,\s]*/i, '')
  const request = query.match(/^(?:(?:以|按照|按|用|根据)\s*(.+?)(?:为准|为键|作为关联键|进行匹配|匹配|关联|对齐)?\s*,?\s*)?(?:再|改为|换成|只|再帮我)?(?:检查|查|核对|比对|比较|对比|看看|看|找出|核实)(?:一下|下)?\s*(.+?)(?:是否一致|是不是一致|一不一致|是否相同|有没有问题|有无差异|是否有差异|有没有差异|是否一样|对不对|的差异|有无问题|是否有问题)?[?？]?$/)
  if (!request) return
  const keys = request[1] ? namedPairs(request[1], quoted) : previous?.keys
  const target = request[2].replace(/^(?:这|那)?(?:两|2)(?:份|张|个)?\s*(?:excel|csv|xlsx|json(?:文件)?|表格|表|文件)(?:的)?\s*/i, '')
  const values = /^(?:其他|所有|全部|其余)?同名(?:列|字段)$/.test(target) ? 'common' : namedPairs(target, quoted)
  if (!keys || !values) return
  if (keys.length > 3 || values.length > 99) return
  const limit = tolerance?.[1] ?? (!request[1] && previous?.tolerance)
  return { keys, values, trimKeys: previous?.trimKeys ?? false, literal: previous?.literal ?? false,
    ...options, ...(limit ? { tolerance: limit } : {}) }
}

/** 列名问题只缺对照字段时，下一句可以只补这部分，不复用更早批次的条件。 */
export function pendingKey(value: string) {
  const text = clean(value).replace(/^用户[:：]/, '').replace(start, '')
  if (extraSheetConditions(text)) return
  return /^(?:按照|按|用|以|根据)\s*(.+?)\s*(?:核对|对比|比对|比较)(?:一下)?(?:(?:这|那)?(?:两|2)(?:份|张|个)?\s*(?:excel|csv|xlsx|表格|表|文件))?$/i.exec(text)?.[1]
}

/** 只保留格式枚举，不向工作台或模型发送文件名、表头、表内数字。 */
export function formatOf(file: File): string {
  return /\.(json|csv|xlsx|png|jpe?g|webp|txt|docx|pdf|md)$/i.exec(file.name)?.[1].toLowerCase() ?? 'other'
}

/** 保留数字之间的边界。空格或重复页标记不能把第 1、3 页错误拼成第 13 页。 */
export function ambiguousPages(text: string) {
  const input = text.normalize('NFKC')
  return /页|PDF|extract pages/i.test(input) && /\d(?:\s+|\s*页\s*第?\s*|\s*第\s*)\d/.test(input)
}

/** 只识别完整选页要求。兼容页码在动词前后、上版和原件，不消费后续附加条件。 */
function requestedPages(value: string) {
  const input = clean(value).replace(/\s/g, '').replace(start, '').replace(/^(?:只|仅)?从/, '')
    .replace(/^extractpages([\d,\-–—]+)$/i, '提取第$1页')
  if (!/页|pdf/i.test(input)) return
  const source = /(?:原件|原文件|刚才的|刚生成的|合并后的|这份|上次的|上一个)(?:pdf(?:文件|文档)?|文件)?|pdf(?:文件|文档)?|文件/i
  const body = input.replace(source, '#').replace(/^#(?:中|里面?)?(?:的|把|将)?/, '')
  const leading = /^(?:只|仅)?(?:单独)?(?:(?:提取|抽取|拆分|截取)出?|抽出|拆出|取出?|导出|保留|保存|留|要)(?:从)?(?:#(?:中|里面?)?的?)?/
  const trailing = /(?:从#(?:中|里面?)?)?(?:单独)?(?:(?:提取|抽取|拆分|截取)(?:出来)?|(?:抽出|拆出|取出|导出)来?|保留(?:下来)?|保存)$/
  if (!leading.test(body) && !trailing.test(body)) return
  const spec = leading.test(body) ? body.replace(leading, '') : body.replace(trailing, '')
  const pages = spec.replace(/^前(\d+)页$/, '1-$1').replace(/[至到ー–—~]/g, '-').replace(/[、和及]/g, ',')
    .replace(/(^|[,-])第/g, '$1').replace(/页(?=[,-]|$)/g, '')
  if (/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(pages)) return { pages, original: /原件|原文件/.test(input) }
}

function mergeRequest(message: string) {
  if (/^mergepdfs$/i.test(message)) return true
  // 数量修饰的是原件时才允许复数；不能把要求多个输出的指令解释成一份。
  const source = /(?:这|那)?(?:(?:[二两三四五六七八九十多几]|[2-9]|[1-9]\d+)[个份]|些|批|份|个|所有|全部)?(?:pdf(?:文件|文档)?|文件)/i
  const action = /^(?:按顺序|按文件顺序)?(?:合并[成为到]|合成|拼成|拼接[成为到])/.test(message)
    ? message : message.replace(source, '')
  return /^(?:按顺序|按文件顺序)?(?:合在一起|(?:合并|合成|拼接|拼成)(?:在一起|(?:成|为|到)?(?:一份|一个|1个|1份|一起)?(?:pdf|文件)?)?)$/i.test(action)
}

/** 仅匹配整句明确的首尾位置。指定中间页或另有要求时交回规划，不能擅自改成末尾。 */
function placement(part: string) {
  if (/^(?:追加|附加)(?:到)?(?:末尾|最后面?|后面)?$/.test(part)) return 'last'
  const request = /^(?:把|将)?(?:(?:这|那|新|刚上传的)?(?:一|两|几)?(?:个|份|张|些|批)?(?:新)?(?:附件|文件|图片|图|照片|文档|材料|PDF|Word|它们|它))?(追加|附加|加|放|接|插入|插|拼|并入|合并)(?:到|在|至)?(?:上一版|上一个|上一份|上次的|刚才的|刚生成的|之前的)(?:的)?(?:PDF|文件|成品|文档|结果)?(?:的)?(前面|开头|最前面|首页前|后面|最后|末尾|尾部|最后面)?$/i.exec(part)
  if (!request) return
  if (request[2]) return /前|开头/.test(request[2]) ? 'first' : 'last'
  if (/追加|附加|接/.test(request[1])) return 'last'
}

const keepRows = /^(?:请)?(?:(?:不需要|不要|不用|无需|别|不|取消)去重|保留(?:所有|全部)?重复(?:记录|行|项)?)$/

/** 取消去重只撤销删行，保留引用顺序、字段映射、用户指定的去空格和筛选。 */
export function retainRows(text:string, plan?:Plan):Plan|undefined {
  if (!plan || !keepRows.test(text.trim().replace(/[。!！]$/,'')) ||
      !plan.steps.some(s => s.op === 'unique' || s.op === 'tidy' && s.key) ||
      plan.steps.some(s => s.from.includes('last'))) return
  return {steps:plan.steps.map(step => {
    if (step.op === 'tidy' && step.trim) return {...step,key:''}
    if (step.op === 'tidy' || step.op === 'unique') return {op:'collect',from:step.from}
    return step
  })}
}

/** 同一批图片既可直接交付，也可把整个中间结果传给下一步。改参数从原件重做，不对 ZIP 再压缩。 */
function imagePlan(text:string, formats:string[], previous?:Plan):Plan|undefined {
  if (!formats.length || formats.length>20 || !formats.every(f=>imageInputs.includes(f))) return
  const input=formats.length>1 ? clean(text).replace(/[,，]?(?:并|再)?打包(?:下载|成zip|为zip)?$/i,'') : clean(text)
  const prior=previous?.steps.at(-1)
  const continuing=prior?.op==='compress' || prior?.op==='resize'
  if (continuing && prior.op==='compress') {
    const request=reviseEncoding(prior.request,input)
    if (request) return {steps:[...previous!.steps.slice(0,-1),{...prior,request}]}
  }
  const from=formats.map((_,i)=>'f'+(i+1))
  const steps:Step[]=continuing && !previous!.steps.some(s=>s.from.includes('last')) ? previous!.steps.slice() : []
  // 单一体积目标可附带长边和格式。只拆明确的先后关系，整句不认识则不执行局部。
  const actions=input.replace(/^(?:接着|然后再?|再)/,'').split(/\s*[,，]?\s*(?:然后再?|接着|再(?!转成(?:jpeg|jpg|png|webp)))\s*/i)
  const parts=actions.length>1 && actions.every(part=>imageSpec(part)) ? actions : imageSpec(input) ? [input] : actions
  for (const [index,part] of parts.entries()) {
    const spec=imageSpec(part)
    const end=steps.at(-1)
    const refs=steps.length ? ['s'+steps.length] : from
    if (spec && (!end || end.op==='compress' || end.op==='resize')) {
      if (!index && end?.op===spec.op) steps[steps.length-1]={...end,request:part}
      else steps.push({op:spec.op,request:part,from:refs})
      continue
    }
    if (!end) return
    const command=clean(part).replace(/\s/g,'').replace(start,'')
    if ((end.op==='resize' || end.op==='compress') && (simplePdf(command) || /pdf/i.test(command) && mergeRequest(command))) {
      steps.push({op:'pdf',from:refs})
      continue
    }
    const pages=requestedPages(part)
    if (!pages || pages.original || end.op!=='pdf' && end.op!=='extract') return
    steps.push({op:'extract',from:refs,pages:pages.pages})
  }
  if (steps.length<=8) return {steps}
}

/** 将明确要求编译为依赖前一步成品的操作，首个与后续文件共用同一格式校验。 */
export function localPlan(text: string, formats: string[], last: string | null, previous?: Plan): Plan | undefined {
  // 仅移除独立的「不沿用」开场白。不得截掉针对某项操作的否定，或改写仍在处理的旧批次。
  if (!last && !previous) text=text.trim().replace(/^(?:请)?(?:这批|这次)?(?:不要|不用|别|不再|不必|无需)(?:再)?(?:按|照|沿用)(?:上次|刚才|之前)(?:的)?(?:要求|规则|方式|方法)?(?:做|来|处理)?[，,；;。]\s*/,'')
  // 默认就是保留原行。只消化独立的保留要求，不从互相冲突的指令中截取去重动作。
  if (formats.every(f => ['json','csv','xlsx'].includes(f))) {
    const clauses = text.trim().replace(/[。!！]$/, '').split(/\s*[，,;；]\s*/)
    const retained = retainRows(text,previous)
    if (retained) return retained
    const rest = clauses.filter(clause => !keepRows.test(clause))
    if (rest.length && rest.length < clauses.length && !rest.some(clause => /去重|重复/.test(clause))) text = rest.join('，')
  }
  const images=imagePlan(text,formats,previous)
  if (images) return images
  // 优先区分「只保留有差异的记录」与选列，不能将整句当作 JSON 字段。
  const lastStep=previous?.steps.at(-1)
  const penultimate=previous?.steps.at(-2)
  const continuing=lastStep?.op==='export' && penultimate?.op==='check' && penultimate.take
  if (lastStep?.op==='check' || continuing) {
    const before=continuing ? {steps:previous!.steps.slice(0,-1)} : previous
    const follow=comparisonPlan(text,formats,before)
    if (follow) return follow
  }
  const selected=jsonPlan(text,formats,previous)
  if (selected) return selected
  if (formats.includes('json')) return comparisonPlan(text,formats,previous)
  if (formats.every(f => f === 'csv' || f === 'xlsx')) {
    const corrected = reviseAlignment(text, previous)
    if (corrected) return corrected
  }
  const report = monthlyPlan(text, formats, previous)
  if (report) return report
  const stack = tablePlan(text, formats, previous)
  if (stack) return stack
  if (ambiguousPages(text)) return
  const from = formats.map((_, i) => 'f' + (i + 1))
  const pdfs = formats.length > 0 && formats.every(f => f === 'pdf')
  let command = clean(text).replace(/\s/g, '').replace(start, '').replace(/^先/, '')
  // 只有当前版本本身是这份 Word 时才消解指代。仍需下方完整解析全部转换、选页条件。
  if (last==='docx' && formats.length===1 && formats[0]==='docx') {
    command=command.replace(/^(?:(?:刚才|刚刚|刚|上次)(?:生成|导出|做|给我)?的?(?:那份|这份)?|这份|那份|上一版|当前版本)(?:的)?(?:word|docx|文档|文件|清单|成品)?(?:也|再)?(?=转|转换|导出|另存|生成|做成)/i,'')
  }
  // 不能丢掉末尾未说完的操作，否则会把半句直接当成完整任务交付。
  const parts = command.replace(/^再/, '').split(/,?(?:(?:然后|之后|接着)再?|再)(?:从中)?/)
  const steps: Step[] = []
  for (const [index, part] of parts.entries()) {
    const selection = requestedPages(part)
    if (selection) {
      if (selection.original && index) return
      const source = index ? 's' + index : last === 'pdf' && !selection.original ? 'last'
        : pdfs && formats.length === 1 ? 'f1' : undefined
      if (!source) return
      steps.push({ op: 'extract', from: [source], pages: selection.pages })
    } else if (index === 0 && last === 'pdf' && !previous && continuesPdf(part)) {
      const where = placement(part)
      if (!where || !from.length || from.length >= 20) return
      steps.push({ op: pdfs ? 'merge' : 'pdf', from: where === 'first' ? [...from, 'last'] : ['last', ...from] })
    } else if (index === 0 && (simplePdf(part) || ((pdfs || /pdf/i.test(part)) && mergeRequest(part)))) {
      if (!formats.length || (pdfs && formats.length < 2)) return
      steps.push({ op: pdfs ? 'merge' : 'pdf', from })
    } else break
  }
  // 表格等材料不能直接传给转换器。交由规划判断是否需要先整理记录，不能截掉非 PDF 条件。
  if (steps.length && steps.length === parts.length && steps.length <= 8 &&
      formats.every(f => f === 'pdf' || pdfInputs.includes(f))) return { steps }
  return comparisonPlan(text, formats, previous)
}

/** 只在字段和匹配关系明确时本机执行。JSON 分别解析，原表直读，保持用户指定的左右顺序。 */
function comparisonPlan(text:string, formats:string[], previous?:Plan):Plan|undefined {
  const prior = previous?.steps.at(-1)
  const check = prior?.op === 'check' ? prior.rules : undefined
  // 可在核对的同一句指定输出范围，也可以拿到报告后再说；只吃完整、可识别的末段。
  const query=clean(text)
  const tail=query.split(/[,;]/)
  // 至多回看范围与原行说明两段；不对长输入逐项拼接所有后缀。
  const split=Math.max(0,tail.length-2)
  const startAt=caseRequest(tail.slice(split).join(',')) ? split :
    caseRequest(tail.at(-1)!) ? tail.length-1 : -1
  const take=startAt<0 ? undefined : tail.slice(startAt).join(',')
  const base=take ? tail.slice(0,startAt).join(',') : text
  const command = clean(base).replace(/\s/g,'').replace(start,'').replace(/^先/,'')
  let rules = !base && take ? check : explicitComparison(base, check)
  if (!rules && check) {
    const limit = /^(?:把)?(?:容差|阈值|误差|允许误差|差额)(?:改成|调整为|改为|设为|为|是)?(\d+(?:\.\d{1,2})?)元?$/.exec(command)
    if (limit) rules = { ...check, tolerance: limit[1] }
    if (/^(?:改为|改成)?(?:必须)?(?:完全一致|严格一致|不允许误差)$/.test(command)) {
      const { tolerance: _, ...exact } = check
      rules = exact
    }
  }
  if (!rules) return
  const deliver=(steps:Step[],from:string[],selection?:string):Plan|undefined=>{
    if (steps.length+(selection?2:1)>8) return
    steps.push({op:'check',from,rules,...(selection ? {take:selection} : {})})
    if (selection) steps.push({op:'export',from:['s'+steps.length],as:'xlsx'})
    return {steps}
  }
  const fieldsFor = (side:number) => rules.values==='common' ? [] :
    [...new Set([...rules.keys,...rules.values].map(pair=>pair[side]))]
  // 修改核对口径时沿用实际来源及筛选步骤，不能把中间表悄悄换回未经筛选的原件。
  if (prior?.op === 'check' && previous) {
    if (previous.steps.some(step => step.from.includes('last'))) return
    const steps = previous.steps.slice(0,-1)
    // 直接读取 JSON 后换对照列，补入本轮明确要求的字段，不删除已有别名和用户确认的列表层级。
    for (const [side,ref] of prior.from.entries()) {
      const index = Number(ref.slice(1))-1
      const step=steps[index]
      if (!ref.startsWith('s') || step?.op!=='json' || !step.columns.length) continue
      if (rules.values==='common') {
        if (step.columns.some(([source,title])=>source!==title)) return
        steps[index]={...step,columns:[]}
        continue
      }
      const columns=step.columns.slice()
      for (const name of fieldsFor(side)) {
        if (columns.some(([,title])=>title===name)) continue
        if (columns.length>=100 || columns.some(([source])=>source===name)) return
        columns.push([name,name])
      }
      steps[index]={...step,columns}
    }
    return deliver(steps,prior.from,take ?? prior.take)
  }
  if (formats.length!==2 || !formats.every(f=>['xlsx','csv','json'].includes(f))) return
  const steps:Step[]=[]
  const from=formats.map((format,side)=>{
    const ref='f'+(side+1)
    if (format!=='json') return ref
    // 让提取器用用户给出的字段判定明细层级。核对同名列时保留全量列，交给本机求交集。
    const fields=fieldsFor(side)
    steps.push({op:'json',from:[ref],each:'',columns:fields.map(name=>[name,name])})
    return 's'+steps.length
  })
  return deliver(steps,from,take)
}
