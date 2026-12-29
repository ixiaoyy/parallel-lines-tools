import type { RecordStep } from './recordStep'
import { pdfInputs } from './toPdf'

export type Check = {
  keys: [string, string][]; values: [string, string][]
  trimKeys: boolean; literal: boolean; tolerance?: string
}
export type Step =
  | RecordStep
  | { op: 'pdf'; from: string[] }
  | { op: 'merge'; from: string[] }
  | { op: 'extract'; from: string[]; pages: string }
  | { op: 'check'; from: string[]; rules: Check }
export type Plan = { steps: Step[] }
export type Context = { messages: string[]; formats: string[]; last: string | null }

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
  return !text.trim() || /^(?:这(?:批|两份|些)也一样|这(?:批|些)也按刚才的来|照刚才的做|同样处理)[。！!]*$/.test(text.trim())
}

const clean = (s: string) => s.normalize('NFKC').trim().replace(/[\s，,、。!！]+$/g, '')
const start = /^(?:麻烦|请)?(?:你)?(?:帮我|给我|帮忙)?(?:直接)?(?:把|将)?/
const pdf = /^(?:(?:这|那)?(?:些|几份|两个|两份|一份|个|份|批|张|两张|几张)?(?:附件|文件|图片|图|照片|文档|word|docx|txt|材料|它们|它))?(?:都|一起|直接|先|合在一起|合并)?(?:转|转为|转成|转到|转换为|转换成|转换|生成|做成|导出为|导出成|另存为)(?:一个|一份|1个|1份)?pdf(?:文件|文档|格式)?$/i

/** 明确的转换要求走本机捷径。必须整句匹配，不能把附加条件、提问或否定指令截成转 PDF。 */
export function simplePdf(text: string) {
  const query = clean(text).replace(/\s+/g, '').replace(start, '')
  return pdf.test(query) || /^convert(?:the|these|this)?(?:images?|files?|documents?)?topdf$/i.test(query)
}

/** 仅在用户明确说出字段和相等关系时直达；列名来自原句，不假定业务领域和列顺序。 */
function namedPairs(raw: string): [string, string][] | undefined {
  if (!raw || /[?？;:；：+=<>≠%≤≥]|不含|忽略|剔除|以内|大于|小于|超过|误差|容差|允许|排除|差额|差值|偏差|不得|绝对|筛选|正则|仅限|至少|最多|不超过|只统计/.test(raw)) return
  // 两侧异名不能把整段口述误当成列名。需要理解映射时留给会话，不生成错误的同列规则。
  if (/对应|第一[份张]|第二[份张]|分别|映射|另一/.test(raw)) return
  const names = raw.split(/、|,|和|以及|与/).map(name => name.trim().replace(/^[「『\u201c"']|[」』\u201d"']$/g, ''))
  if (!names.every(name => !!name && name.length <= 80 && !/[\r\n]/.test(name))) return
  return names.map(name => [name, name])
}

/** 复合目标交回规划。用户明确用引号标出的列名可以包含动作词。 */
export function extraSheetConditions(text: string) {
  const request = text.replace(/「[^」]+」|『[^』]+』|"[^"]+"|'[^']+'|\u201c[^\u201d]+\u201d/g, '')
  return /然后|之后|接着|再(?:只|把|将|按|用|筛|合|保留|去重|输出|导出)|只(?:要|留|保留|显示|输出)|仅(?:留|保留|显示|输出)|筛选|去重|汇总|排序|导出|生成|剔除|排除|忽略|不含|同时|并且|并(?:将|把|给|标|列出|整理|保留)|整理成|[,，;；]\s*(?:合并|标出|标记|列出|保留|显示|输出|给我)/.test(request)
}

/** 业务词完全由对话提供。换一个字段时保留本轮已经确认的关联条件，不切换匹配口径。 */
export function explicitComparison(text: string, previous?: Check): Check | undefined {
  if (extraSheetConditions(text)) return
  const tolerance = clean(text).match(/(?:,?\s*(?:绝对)?(?:相差|差额|差值|误差)(?:超过|大于)\s*(\d+(?:\.\d{1,2})?)\s*元?(?:才|就)?(?:算|视为|标为|算作|标记为)?(?:不一致|有问题|问题|差异|异常|有差异)?)$/)
  const query = clean(text).slice(0, tolerance?.index).replace(start, '')
    .replace(/^(?:这|那)?(?:两个|两份|两张|2个|2份|2张)(?:文件|表格|表|附件|excel|csv)[,\s]*/i, '')
  const request = query.match(/^(?:(?:以|按照|按|用|根据)\s*(.+?)(?:为准|为键|作为关联键|进行匹配|匹配|关联|对齐)?\s*,?\s*)?(?:再|改为|换成|只|再帮我)?(?:检查|查|核对|比对|比较|对比|看看|看|找出|核实)(?:一下|下)?\s*(.+?)(?:是否一致|是不是一致|一不一致|是否相同|有没有问题|有无差异|是否有差异|有没有差异|是否一样|对不对|的差异|有无问题|是否有问题)?[?？]?$/)
  if (!request) return
  const keys = request[1] ? namedPairs(request[1]) : previous?.keys
  const values = namedPairs(request[2])
  if (!keys || !values) return
  if (keys.length > 3 || values.length > 99) return
  const limit = tolerance?.[1] ?? (!request[1] && previous?.tolerance)
  return { keys, values, trimKeys: previous?.trimKeys ?? false, literal: previous?.literal ?? false,
    ...(limit ? { tolerance: limit } : {}) }
}

/** 只保留格式枚举，不向工作台或模型发送文件名、表头、表内数字。 */
export function formatOf(file: File): string {
  return /\.(csv|xlsx|png|jpe?g|webp|txt|docx|pdf)$/i.exec(file.name)?.[1].toLowerCase() ?? 'other'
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

/** 将明确要求编译为依赖前一步成品的操作，首个与后续文件共用同一格式校验。 */
export function localPlan(text: string, formats: string[], last: string | null, previous?: Plan): Plan | undefined {
  if (ambiguousPages(text)) return
  const from = formats.map((_, i) => 'f' + (i + 1))
  const pdfs = formats.length > 0 && formats.every(f => f === 'pdf')
  const command = clean(text).replace(/\s/g, '').replace(start, '').replace(/^先/, '')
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
  if (formats.length !== 2 || !formats.every(f => /^(xlsx|csv)$/.test(f))) return
  const prior = previous?.steps.at(-1)
  const check = prior?.op === 'check' ? prior.rules : undefined
  const rules = explicitComparison(text, check)
  if (rules) return { steps: [{ op: 'check', from, rules }] }
  if (!check) return
  const limit = /^(?:把)?(?:容差|阈值|误差|允许误差|差额)(?:改成|调整为|改为|设为|为|是)?(\d+(?:\.\d{1,2})?)元?$/.exec(command)
  if (limit) return { steps: [{ op: 'check', from, rules: { ...check, tolerance: limit[1] } }] }
  if (/^(?:改为|改成)?(?:必须)?(?:完全一致|严格一致|不允许误差)$/.test(command)) {
    const { tolerance: _, ...exact } = check
    return { steps: [{ op: 'check', from, rules: exact }] }
  }
}
