import { analyze, type Analysis, type Reviewed } from '../../pages/tools/office/excel-merge/analysis/monthly'
import { suggestColumns } from '../../pages/tools/office/excel-merge/analysis/columns'
import { buildReport } from '../../pages/tools/office/excel-merge/analysis/workbook'
import type { Records, Location } from './records'
import type { MonthlyStep } from './monthlyIntent'

export type MonthResult =
  | { kind: 'columns'; headers: string[]; proposal: MonthlyStep; groupMissing:boolean }
  | { kind: 'overflow' }
  | { kind: 'report'; data: Analysis; file?: File }

/** 把实际汇合、筛选、调序后的记录还原成原月报引擎的输入；每张表都保留其本地位置。 */
function reviewed(data: Records): Parameters<typeof analyze>[0] {
  const notes: Reviewed['notes'] = []
  const origins: Reviewed['origins'] = []
  const withFile = (cells: Records['entries'][number]['cells'], source: Location) =>
    [...cells, { value: source.file }]
  const rows = data.entries.map(entry => {
    if (!entry.location) throw new Error('invalid_file_action')
    const { line, issue } = entry.location
    origins.push({ line, issue })
    for (const old of entry.removed ?? []) {
      notes.push({ line:old.location.line, removed:true, reason:old.reason, row:withFile(old.cells,old.location) })
    }
    return withFile(entry.cells, entry.location)
  })
  const removed = notes.length
  return {
    input:rows.length + removed, removed, notes, origins, needsDecision:false,
    result:{ headers:[...data.headers, '来源文件'], rows, formulasWithoutValue:origins.filter(row => row.issue === 'formula').length }
  }
}

/** 未指定的列只提供唯一候选，改名或缺列时重新核实；不能用相邻列补位。 */
export async function monthlyRows(source: Records, step: MonthlyStep, english: boolean): Promise<MonthResult> {
  return monthlyReport(source.headers, () => reviewed(source), step, english)
}

/** 规则重跑直接使用已确认的批次快照，同一字段口径不再解析或拼接原件。 */
export async function monthlyReport(headers: string[], snapshot: () => Parameters<typeof analyze>[0], step: MonthlyStep, english: boolean): Promise<MonthResult> {
  const { date, amount } = suggestColumns(headers)
  const proposal = {
    ...step,
    date:step.date ? (headers.includes(step.date) ? step.date : '') : headers[date] ?? '',
    amount:step.amount ? (headers.includes(step.amount) ? step.amount : '') : headers[amount] ?? '',
    group:headers.includes(step.group) ? step.group : '',
  }
  if (!step.date || !step.amount || !proposal.date || !proposal.amount || (step.group && !headers.includes(step.group))) {
    return { kind:'columns', headers, proposal, groupMissing:!!step.group && !proposal.group }
  }
  const columns = { date:headers.indexOf(step.date), amount:headers.indexOf(step.amount),
    group:step.group ? headers.indexOf(step.group) : -1 }
  let data: Analysis
  try { data = analyze(snapshot(), columns) }
  catch (error) {
    if (error instanceof Error && error.message === 'overflow') return { kind:'overflow' }
    throw error
  }
  if (!data.included.length) return { kind:'report', data }
  const bytes = await buildReport(data, '', !english)
  const file = new File([bytes], english ? 'monthly-report.xlsx' : '月度分析报告.xlsx',
    { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  return { kind:'report', data, file }
}
