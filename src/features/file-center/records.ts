import { projectItems, type ResultItem } from './resultSource'
import { limits as documentLimits, readDocument } from '../documents/source'
import { exportWorkbook, limits, previewValue, readSourceTable } from '../../pages/tools/office/excel-merge/service'
import type { ReadTable, Row, CellIssue } from '../../pages/tools/office/excel-merge/table'
import type { RecordStep } from './recordStep'
import { rename, tidy, type Choice, type Conflict, type Audit } from './tidyRows'

export type Location = { file: string; line: number; issue?: CellIssue }
type Entry = {
  cells: Row; origins: string[]; audit?: Audit[]
  location?: Location; removed?: { cells: Row; location: Location; reason:'same' | 'conflict' }[]
}
export type Records = { headers: string[]; entries: Entry[] }
type Input = { ref: string; file?: File }
export type Command = { id: string; step: RecordStep | {op:'checked';from:string[];rows:Records} | {op:'structure';from:string[]} | {op:'comparison';from:string[]}; inputs: Input[]; keep: string[]; choice?: Choice; complete?:boolean; mergeCells?: boolean; english?: boolean }
export type Output = {
  items?:ResultItem[]
  table?: ReadTable
  file?: File; count: number; origins?: string[][]; conflict?: Conflict; auditCount?: number; headers?: string[]
  alignment?: { ref:string; before:string; columns:string[] }
  paths?: string[]
  jsonSource?:import('./jsonRows').JsonSource
  askJson?: import('./jsonRows').Clarification
  jsonIssue?: import('./jsonRows').Problem
  monthly?: import('./monthlyRows').MonthResult
  sourceColumns?: [string, string[]][]
}
const invalid = () => new Error('invalid_file_action')

/** 同一份材料的每条记录附原行或页段。拒绝无法核实的单元格和读不完整的文字层。 */
async function read(file: File, ref: string, mergeCells = false): Promise<Records> {
  const source = ref === 'last' ? '上一版' : ref.startsWith('f') ? '第 ' + ref.slice(1) + ' 份' : '中间文件 ' + ref.slice(1)
  const label = source + ' · ' + file.name
  if (/\.(csv|xlsx)$/i.test(file.name)) {
    const sheet = await readSourceTable(file, mergeCells ? 'merge' : 'compare')
    if (!mergeCells && sheet.origins.some(origin => origin.issue || origin.diagnostics?.length)) throw invalid()
    return {
      headers: sheet.headers,
      entries: sheet.rows.map((cells, i) => {
        const { line, issue } = sheet.origins[i]
        const source = label + ' · 第 ' + line + ' 行'
        return {
          cells, origins:[source], location:{file:label, line, issue},
          audit:issue ? [{source, action:'保留',field:'',key:'',reason:issue === 'formula' ? '无缓存公式' : '错误单元格', values:''}] : undefined
        }
      })
    }
  }
  const doc = await readDocument(file, () => {})
  if (doc.emptyPages.length || doc.uncertainPages.length) throw invalid()
  return {
    headers: ['正文'],
    entries: doc.blocks.map(block => {
      const page = block.page ? '第 ' + block.page + ' 页 · ' : ''
      const location = '第 ' + block.line + (doc.format === 'docx' ? ' 段' : ' 行')
      return { cells: [{ value: block.text }], origins: [label + ' · ' + page + location] }
    })
  }
}

/** 先对齐实际列名再拼接。多次引用同一分支也受行、列、单元格和来源数量约束。 */
function combine(parts: Records[]): Records {
  const headers = [...new Set(parts.flatMap(part => part.headers))]
  // 还要重新对齐移出行以备追溯，按实际展开的行数计算单元格预算。
  const sources = parts.reduce((sum, part) => part.entries.reduce((n, row) => n + Math.max(row.origins.length, 1 + (row.removed?.length ?? 0)), sum), 0)
  if (headers.length > limits.columns || sources > limits.rows || sources * headers.length > limits.cells) throw invalid()
  const entries: Entry[] = []
  for (const part of parts) {
    const indexes = headers.map(name => part.headers.indexOf(name))
    // 分支先去重再汇合时，移出行也要跟随列顺序，不能用新列位回查旧值。
    const reorder = (cells: Row) => indexes.map(i => cells[i] ?? null)
    for (const row of part.entries) entries.push({
      ...row, cells:reorder(row.cells), removed:row.removed?.map(old => ({...old, cells:reorder(old.cells)}))
    })
  }
  return { headers, entries }
}

/** 空字段表示在每行任一单元格上匹配；排除操作对整行取反，不因其余列不匹配而漏排。 */
function filter(data: Records, step: Extract<RecordStep, { op: 'filter' }>): Records {
  const index = data.headers.indexOf(step.field)
  if (step.field && index < 0) throw invalid()
  const exact = step.test === 'equals' || step.test === 'differs'
  const exclude = step.test === 'excludes' || step.test === 'differs'
  const entries = data.entries.filter(({ cells }) => {
    const matches = (index < 0 ? cells : [cells[index]]).some(cell => {
      const text = previewValue(cell)
      return exact ? text === step.value : text.includes(step.value)
    })
    return exclude ? !matches : matches
  })
  return { ...data, entries }
}

/** 整行按值、类型及日期格式精确去重，不修改其他分支，保留所有原始位置。 */
function unique(data: Records): Records {
  const rows = new Map<string, Entry>()
  const entries: Entry[] = []
  for (const row of data.entries) {
    // 缺缓存公式或错误值不能因为空白看起来相同就被折叠。
    if (row.location?.issue) { entries.push(row); continue }
    const { cells, origins, audit } = row
    const key = JSON.stringify(cells.map(cell => cell && [cell.value, cell.dateFormat]))
    const first = rows.get(key)
    if (first) {
      first.origins.push(...origins)
      if (audit) (first.audit ??= []).push(...audit)
      if (row.location) (first.removed ??= []).push({cells,location:row.location,reason:'same'}, ...(row.removed ?? []))
    } else {
      const entry = { ...row, origins: [...origins], audit: audit?.slice(), removed:row.removed?.slice() }
      rows.set(key,entry)
      entries.push(entry)
    }
  }
  return { ...data, entries }
}

/** 结果首表保持业务字段与单元格类型。来源另表按结果行号回查，不能作为下次筛选的数据列。 */
function deliver({ headers, entries }: Records, format: 'xlsx' | 'txt', notes: Audit[]): File {
  const title = '整理结果 · ' + entries.length + ' 条'
  if (format === 'txt') {
    const lines: string[] = []
    let size = 0
    for (const row of entries) {
      const values = row.cells.flatMap((cell, i) => !cell ? [] :
        [headers[i] === '正文' ? previewValue(cell) : headers[i] + '：' + previewValue(cell)])
      const line = values.join('；') + '\n来源：' + row.origins.join('；')
      size += line.length + 2
      if (size > documentLimits.chars) throw invalid()
      lines.push(line)
    }
    return new File([lines.join('\n\n') || '共 0 条。'], title + '.txt', { type: 'text/plain' })
  }
  // Excel 的单格上限不能由写入库静默截断。
  if (entries.some(row => row.cells.some(cell => typeof cell?.value === 'string' && cell.value.length > 32767) ||
    row.origins.some(origin => origin.length > 32767))) throw invalid()
  const rows = entries.map(row => row.cells)
  const audit: Row[] = entries.flatMap((row, i) => row.origins.map(origin => [{ value: i + 2 }, { value: origin }]))
  const fields = ['结果行号', '原始位置']
  if (notes.length) {
    fields.push('去重决定','依据','去重列','键值','差异内容')
    for (const note of notes) {
      const values = [note.source,note.action,note.reason,note.field,note.key,note.values]
      if (values.some(value => value.length > 32767)) throw invalid()
      audit.push([null, ...values.map(value => ({value}))])
    }
  }
  // 保留移出时的整行和对应的成品行。先过滤再导出时只展开命中组，不能混入其他材料。
  const removed: Row[] = entries.flatMap((row,i) => (row.removed ?? []).map(({cells, location, reason}) => [
    {value:i+2}, {value:location.file}, {value:location.line}, {value:reason === 'same' ? '相同记录' : '同键冲突'}, ...cells
  ]))
  const bytes = exportWorkbook({ headers, rows, formulasWithoutValue: 0 }, '结果', {
    name: '来源', headers: fields, rows: audit
  }, { name:'已移出', headers:['结果行号','来源文件','原行','原因',...headers], rows:removed })
  return new File([bytes], title + '.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** 一个任务持有一组记录引用，跨分支只读复用；执行后释放无后续引用的中间结果。 */
export function recordExecutor() {
  const cache = new Map<string, Records>()
  return async ({ id, step, inputs, keep, choice, complete, mergeCells, english }: Command): Promise<Output> => {
    let data: Records
    const sourceColumns: [string, string[]][] = []
    let jsonSource:Output['jsonSource']
    // 核对只取已经完成的一个分支。临时行号与核对报告的来源表一一对应，包括空键和全空记录。
    if (step.op === 'comparison') {
      const source = cache.get(step.from[0])
      if (!source || step.from.length!==1) throw invalid()
      const {headers,entries} = source
      return {
        count: entries.length, origins: entries.map(row => row.origins),
        table: {headers, rows:entries.map(row => row.cells), formulasWithoutValue:0,
          origins:entries.map((_,i) => ({line:i+2}))}
      }
    }
    // 结构检查是本地确认前的只读操作，不是模型可调用的步骤。
    if (step.op === 'structure') {
      const { describeJson } = await import('./jsonRows')
      if (inputs.length!==1 || !inputs[0].file) throw invalid()
      const output=await describeJson(inputs[0].file)
      return 'issue' in output ? {count:0,jsonIssue:output.issue} : {count:0,paths:output.paths}
    }
    if (step.op==='checked') {
      // 仅执行器可交接已核对的记录，模型计划不能自行注入单元格或来源。
      data=step.rows
    } else if (step.op === 'json') {
      const { file, ref } = inputs[0]
      if (!file) throw invalid()
      const { jsonRows } = await import('./jsonRows')
      const output = await jsonRows(file, ref, step, complete)
      if ('issue' in output) return {count:0,jsonIssue:output.issue}
      if ('ask' in output) return {count:0,askJson:output.ask}
      data = output.data
      // 只传这一份读取实际命中的路径，不把记录、来源明细传入保存流程。
      jsonSource=output.source
      sourceColumns.push([ref,data.headers])
    } else if (step.op === 'collect') {
      const bytes = inputs.reduce((sum, source) => sum + (source.file?.size ?? 0), 0)
      if (bytes > limits.bytes) throw invalid()
      const parts: Records[] = []
      // 逐份检查累计预算，不能等到解开最后一份工作簿才发现整批越界。
      let rows = 0, cells = 0
      for (const { ref, file } of inputs) {
        const part = file ? await read(file, ref, mergeCells) : cache.get(ref)
        if (!part) throw invalid()
        // 只记录真实原表的字段顺序，用于核实这次完整成品能否保存为已有规则。
        if (file && /^f\d+$/.test(ref) && /\.(csv|xlsx)$/i.test(file.name)) sourceColumns.push([ref,part.headers])
        rows += part.entries.length
        cells += part.entries.length * part.headers.length
        if (rows > limits.rows || cells > limits.cells) throw invalid()
        // 先按原件引用改列，再按统一列名拼接。缺列或覆盖已有列时只返回问题，不生成半份结果。
        const fields = step.align?.filter(([id]) => id === ref)
        if (fields?.length) {
          const mapping = new Map(fields.map(([,name,target]) => [name,target]))
          const next = part.headers.map(name => mapping.get(name) ?? name)
          const bad = fields.find(([,name,target]) => !part.headers.includes(name) || next.indexOf(target) !== next.lastIndexOf(target))
          if (bad) return {count:0, alignment:{ref, before:bad[1], columns:part.headers}}
          parts.push({...part, headers:next})
        } else parts.push(part)
      }
      data = combine(parts)
    } else {
      const source = cache.get(step.from[0])
      if (!source) throw invalid()
      if (step.op==='items') {
        // 直接交给本机工作台，不写工作簿，不让用户重新打开中间文件。
        const {headers,entries}=source
        const items=projectItems({headers,rows:entries.map(row=>row.cells)},entries.map(row=>row.origins),step)
        return {count:items.length,items}
      }
      if (step.op === 'monthly') {
        const { monthlyRows } = await import('./monthlyRows')
        return {count:source.entries.length, monthly:await monthlyRows(source,step,!!english)}
      }
      if (step.op === 'pick') {
        // 只把交付列写入结果和移出行，不能把单独用于筛选的字段复制到明细表。
        const indexes = step.fields.map(field => source.headers.indexOf(field))
        if (indexes.includes(-1)) throw new Error('missing_column')
        const project = (cells: Row) => indexes.map(i => cells[i])
        data = {headers:step.fields, entries:source.entries.map(row => ({
          ...row, cells:project(row.cells), removed:row.removed?.map(old => ({...old,cells:project(old.cells)})),
          audit:row.audit?.map(note => ({...note,key:step.fields.includes(note.field) ? note.key : '',values:''}))
        }))}
      } else if (step.op === 'tidy') {
        // 缺列不产生未去重的假成品。只把可核实的列名交还当前用户，不写进模型请求。
        if (step.key && !source.headers.includes(step.key)) return { count:source.entries.length, headers:source.headers }
        const prepared = tidy(source, step.key, step.trim, choice ?? {})
        if ('details' in prepared) return { count:source.entries.length, conflict:prepared }
        data = prepared
      } else if (step.op === 'rename') data = rename(source, step.columns)
      else data = step.op === 'filter' ? filter(source, step) : step.op === 'unique' ? unique(source) : source
    }
    if (step.op !== 'export') cache.set(id, data)
    for (const key of cache.keys()) if (!keep.includes(key)) cache.delete(key)
    // 只输出最后命中行的依据，分支汇合后同一份原始记录至多写入一次。
    const notes = step.op === 'export' ? [...new Set(data.entries.flatMap(row => row.audit ?? []))] : []
    if (notes.length > limits.rows) throw invalid()
    const file = step.op === 'export' ? deliver(data, step.as, notes) : undefined
    // 只有继续参与本轮处理的中间表需要携带行号映射，不把映射传给工作台或模型。
    const origins = step.op === 'export' && step.as === 'xlsx' && keep.includes(id)
      ? data.entries.map(row => row.origins) : undefined
    return { file, count: data.entries.length, origins, auditCount:notes.length, sourceColumns, jsonSource }
  }
}
