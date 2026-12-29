import type { Plan } from './intent'
import type { RecordStep } from './recordStep'
import { tablePlan } from './mergeIntent'

export type MonthlyStep = Extract<RecordStep, { op:'monthly' }>
type Fields = Pick<MonthlyStep, 'date' | 'amount' | 'group'>

const clean = (value: string) => value.trim().replace(/[。!！]+$/, '').replace(/^(?:请)?(?:帮我|给我|麻烦)?/, '').trim()
const goal = /^(?:再|继续)?(?:出|做|生成|制作|导出)?(?:一份|个)?(?:月报|月度(?:分析|图表)?报告|月度汇总|月度分析|按月汇总|monthly report)$/i

/** 只读整句中用户给出的字段角色；任一条件不明则交给规划，不能只取其中三列。 */
function fields(text: string): Partial<Fields> | undefined {
  const parsed: Partial<Fields> = {}
  const clauses = text.split(/[，,；;]/).map(s => s.trim())
  for (const clause of clauses) {
    if (goal.test(clause)) continue
    if (/^(?:不分组|只看总额|no group)$/i.test(clause) && parsed.group === undefined) {
      parsed.group = ''
      continue
    }
    const role = /^(?:改按|按|用|以)(.+?)(归月|分组)$/.exec(clause)
    const label = /^(日期|时间|金额|分组|date|amount|group)(?:列)?\s*(?:改为|改用|改成|用|是|为|按|[:：=])\s*(.+)$/i.exec(clause)
    const amount = /^(?:按月|每月)?(?:汇总|统计)(.+)$/.exec(clause)
    const key = role ? role[2] === '归月' ? 'date' : 'group' :
      label ? /日期|时间|date/i.test(label[1]) ? 'date' : /金额|amount/i.test(label[1]) ? 'amount' : 'group' :
      amount ? 'amount' : undefined
    const name = (role?.[1] ?? label?.[2] ?? amount?.[1] ?? '').trim().replace(/^「(.+)」$/, '$1')
    if (!key || parsed[key] !== undefined || !name || name.length > 160 || /然后|筛选|排除|换算|同比|预测|平均|排序|并发送|[?？\r\n]/.test(name)) return
    parsed[key] = name
  }
  return parsed
}

/** 补字段可以只说一项；候选不当作用户确认，未知答复不执行。 */
export function monthlyReply(text: string, step: MonthlyStep, proposal: MonthlyStep): MonthlyStep | undefined {
  const answer = clean(text)
  const confirmed = /^(?:确认|是|可以|好|就这样|按这个来|yes|confirm)$/i.test(answer)
  let update = confirmed ? {} : fields(answer)
  // 若只剩一项不明确，允许直接回答列名；执行前仍由本机按真实表头精确匹配。
  if (!update && !/[，,；;？?\n]/.test(answer) && answer.length <= 160) {
    const name = answer.replace(/^(?:就)?用/, '').trim()
    if (name && step.group && !proposal.group) update = {group:name}
    else if (name && !!proposal.date !== !!proposal.amount) update = proposal.date ? {amount:name} : {date:name}
  }
  if (!update || (!confirmed && !Object.keys(update).length)) return
  const next = { ...step, ...update }
  if (confirmed) {
    if (!proposal.date || !proposal.amount || (step.group && !proposal.group)) return
    next.date = proposal.date
    next.amount = proposal.amount
  }
  const selected = [next.date,next.amount,next.group].filter(Boolean)
  return new Set(selected).size === selected.length ? next : undefined
}

/** 已保存规则有独立的已核对快照，只能改月报字段，不重复运行合并。 */
export function snapshotMonth(text: string, previous?: { step: MonthlyStep; proposal?: MonthlyStep }) {
  if (previous?.proposal) return monthlyReply(text, previous.step, previous.proposal) ?? previous.step
  const request = clean(text)
  if (!previous && !/月报|月度|按月|归月|每月|monthly report/i.test(request)) return
  const options = fields(request)
  if (!options) return
  const base: MonthlyStep = previous?.step ?? { op:'monthly',from:['last'],date:'',amount:'',group:'' }
  const next = { ...base, ...options }
  const selected = [next.date,next.amount,next.group].filter(Boolean)
  return new Set(selected).size === selected.length ? next : undefined
}

/** 完整的本机月报要求可接在已执行的记录集上，不把下载后的汇总工作表再次当原始明细。 */
export function monthlyPlan(text: string, formats: string[], previous?: Plan): Plan | undefined {
  const request = clean(text)
  const prior = previous?.steps.at(-1)
  const month = /月报|月度|按月|归月|每月|monthly report/i.test(request)
  if (!month && prior?.op !== 'monthly') return
  const parts = request.split(/[，,]?(?:然后|接着|再)(?=出|做|生成|制作|按月|每月)/)
  if (parts.length > 2) return
  const target = parts.at(-1)!
  const options = fields(target)
  if (!options || !formats.length || !formats.every(f => f === 'csv' || f === 'xlsx')) return
  const base = parts.length > 1 ? tablePlan(parts[0], formats) : previous
  if (parts.length > 1 && !base) return
  if (base?.steps.some(step => step.from.includes('last'))) return
  const end = base?.steps.at(-1)
  if (base && end?.op !== 'monthly' && end?.op !== 'export') return
  const steps: Plan['steps'] = base ? base.steps.slice(0,-1)
    : [{op:'collect',from:formats.map((_,i) => 'f' + (i+1))}]
  const action: MonthlyStep = end?.op === 'monthly' ? { ...end, ...options } :
    {op:'monthly',from:end?.from ?? ['s1'],date:'',amount:'',group:'',...options}
  const selected = [action.date,action.amount,action.group].filter(Boolean)
  if (new Set(selected).size !== selected.length) return
  return { steps:[...steps, action] }
}
