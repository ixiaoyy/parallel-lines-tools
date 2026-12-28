import { limits as documentLimits, readDocument } from '../documents/source'
import { exportWorkbook, limits, previewValue, readSourceTable } from '../../pages/tools/office/excel-merge/service'
import type { Row } from '../../pages/tools/office/excel-merge/table'
import type { RecordStep } from './recordStep'

type Entry = { cells: Row; origins: string[] }
type Records = { headers: string[]; entries: Entry[] }
type Input = { ref: string; file?: File }
export type Command = { id: string; step: RecordStep; inputs: Input[]; keep: string[] }
export type Output = { file?: File; count: number; origins?: string[][] }
const invalid = () => new Error('invalid_file_action')

/** 同一份材料的每条记录附原行或页段。拒绝无法核实的单元格和读不完整的文字层。 */
async function read(file: File, ref: string): Promise<Records> {
  const source = ref === 'last' ? '上一版' : ref.startsWith('f') ? '第 ' + ref.slice(1) + ' 份' : '中间文件 ' + ref.slice(1)
  const label = source + ' · ' + file.name
  if (/\.(csv|xlsx)$/i.test(file.name)) {
    const sheet = await readSourceTable(file)
    if (sheet.origins.some(origin => origin.issue || origin.diagnostics?.length)) throw invalid()
    return {
      headers: sheet.headers,
      entries: sheet.rows.map((cells, i) => ({ cells, origins: [label + ' · 第 ' + sheet.origins[i].line + ' 行'] }))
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
  const rows = parts.reduce((sum, part) => sum + part.entries.length, 0)
  const sources = parts.reduce((sum, part) => part.entries.reduce((n, row) => n + row.origins.length, sum), 0)
  if (headers.length > limits.columns || rows > limits.rows || sources > limits.rows ||
      rows * headers.length > limits.cells) throw invalid()
  const entries: Entry[] = []
  for (const part of parts) {
    const indexes = headers.map(name => part.headers.indexOf(name))
    for (const { cells, origins } of part.entries) entries.push({ cells: indexes.map(i => cells[i] ?? null), origins })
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
  return { headers: data.headers, entries }
}

/** 整行按值、类型及日期格式精确去重，不修改其他分支，保留所有原始位置。 */
function unique(data: Records): Records {
  const rows = new Map<string, Entry>()
  for (const { cells, origins } of data.entries) {
    const key = JSON.stringify(cells.map(cell => cell && [cell.value, cell.dateFormat]))
    const first = rows.get(key)
    if (first) first.origins.push(...origins)
    else rows.set(key, { cells, origins: [...origins] })
  }
  return { headers: data.headers, entries: [...rows.values()] }
}

/** 结果首表保持业务字段与单元格类型。来源另表按结果行号回查，不能作为下次筛选的数据列。 */
function deliver({ headers, entries }: Records, format: 'xlsx' | 'txt'): File {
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
  const audit = entries.flatMap((row, i) => row.origins.map(origin => [{ value: i + 2 }, { value: origin }]))
  const bytes = exportWorkbook({ headers, rows, formulasWithoutValue: 0 }, '结果', {
    name: '来源', headers: ['结果行号', '原始位置'], rows: audit
  })
  return new File([bytes], title + '.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** 一个任务持有一组记录引用，跨分支只读复用；执行后释放无后续引用的中间结果。 */
export function recordExecutor() {
  const cache = new Map<string, Records>()
  return async ({ id, step, inputs, keep }: Command): Promise<Output> => {
    let data: Records
    if (step.op === 'collect') {
      const bytes = inputs.reduce((sum, source) => sum + (source.file?.size ?? 0), 0)
      if (bytes > limits.bytes) throw invalid()
      const parts: Records[] = []
      // 逐份检查累计预算，不能等到解开最后一份工作簿才发现整批越界。
      let rows = 0, cells = 0
      for (const { ref, file } of inputs) {
        const part = file ? await read(file, ref) : cache.get(ref)
        if (!part) throw invalid()
        rows += part.entries.length
        cells += part.entries.length * part.headers.length
        if (rows > limits.rows || cells > limits.cells) throw invalid()
        parts.push(part)
      }
      data = combine(parts)
    } else {
      const source = cache.get(step.from[0])
      if (!source) throw invalid()
      data = step.op === 'filter' ? filter(source, step) : step.op === 'unique' ? unique(source) : source
    }
    if (step.op !== 'export') cache.set(id, data)
    for (const key of cache.keys()) if (!keep.includes(key)) cache.delete(key)
    const file = step.op === 'export' ? deliver(data, step.as) : undefined
    // 只有继续参与本轮处理的中间表需要携带行号映射，不把映射传给工作台或模型。
    const origins = step.op === 'export' && step.as === 'xlsx' && keep.includes(id)
      ? data.entries.map(row => row.origins) : undefined
    return { file, count: data.entries.length, origins }
  }
}
