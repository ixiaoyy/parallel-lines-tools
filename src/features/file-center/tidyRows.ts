import { review, type Policy } from '../../pages/tools/office/excel-merge/review'
import { previewValue } from '../../pages/tools/office/excel-merge/service'
import type { Row } from '../../pages/tools/office/excel-merge/table'
import type { Records } from './records'

export type Resolution = Exclude<Policy, 'ask'>
export type Conflict = { count: number; rows: number; page: number; pages: number; details: string[] }
export type Choice = { policy?: Resolution; page?: number }
export type Audit = { source: string; action: string; field: string; key: string; reason: string; values: string }

/** 同名列会对齐，但同一张表内不能覆盖已有列或忽略不存在的列。 */
export function rename(data: Records, columns: [string, string][]): Records {
  const mapping = new Map(columns)
  if (columns.some(([name]) => !data.headers.includes(name))) throw new Error('missing_column')
  const headers = data.headers.map(name => mapping.get(name) ?? name)
  if (new Set(headers).size !== headers.length) throw new Error('duplicate_column')
  return { ...data, headers }
}

/** 对比时区分文本、数字和日期，避免两侧显示值相同而看不出冲突。 */
function display(cell: Row[number]): string {
  if (!cell) return '（空）'
  if (cell.dateFormat) return previewValue(cell) + ' [' + cell.value + '; ' + cell.dateFormat + ']'
  return typeof cell.value === 'string' ? JSON.stringify(cell.value) : String(cell.value)
}

/** 在记录集中复用原表格核查算法。最后一列是内部行指针，不参与清洗、比较或者业务字段输出。 */
export function tidy(data: Records, key: string, trim: boolean, choice: Choice): Records | Conflict {
  const column = data.headers.indexOf(key)
  if (key && column < 0) throw new Error('missing_column')
  const book = {
    headers: [...data.headers, ''],
    rows: data.entries.map((entry, i) => [...entry.cells, { value: i }]),
    origins: data.entries.map((entry, i) => ({ line: i, issue:entry.location?.issue })),
    formulasWithoutValue: 0
  }
  const report = review(book, key, trim, choice.policy ?? 'ask')
  const describe = (row: Row, cols: number[]) => cols.map(i =>
    data.headers[i] + '：' + display(row[i])).join('，')
  if (report.needsDecision) {
    const notes = report.notes.filter(note => note.reason === 'conflict')
    const pages = Math.ceil(notes.length / 10)
    const page = Math.min(pages - 1, choice.page ?? 0)
    const details = notes.slice(page * 10, page * 10 + 10).map(note => {
      const origin = data.entries[note.line].origins.join('；')
      const diff = describe(note.row, [...note.differences!])
      return key + ' ' + display(note.row[column]) + ' · ' + diff + '（' + origin + '）'
    })
    return { count: report.conflicts, rows: notes.length, page, pages, details }
  }

  // 每条被折叠的记录仍可在来源表核对；不把缺键行和重复行混为一类。
  const history = data.entries.map(entry => entry.audit?.slice() ?? [])
  const removed = data.entries.map(entry => entry.removed?.slice() ?? [])
  for (const note of report.notes) {
    // 读取器已经登记公式和错误单元格；它们不属于空键。
    if (note.reason === 'formula' || note.reason === 'cellError') continue
    const location = data.entries[note.line].location
    if (note.retainedIndex !== undefined && location) {
      removed[note.retainedIndex].push({
        location, cells:note.row.slice(0,-1), reason:note.reason === 'conflict' ? 'conflict' : 'same'
      }, ...removed[note.line])
    }
    const audit = history[note.retainedIndex ?? note.line]
    if (note.removed) audit.push(...history[note.line])
    const action = note.removed ? '排除' : '保留'
    const reason = note.reason === 'conflict' ? '同键冲突' : note.reason === 'same' ? '相同记录' : '缺少键值'
    const values = describe(note.row, [...(note.differences ?? [])])
    for (const source of data.entries[note.line].origins) {
      audit.push({ source, action, field:key, key: display(note.row[column]), reason, values })
    }
  }
  return {
    headers:data.headers,
    entries:report.result.rows.map((cells, i) => ({
      cells: cells.slice(0, -1), origins:data.entries[report.origins[i].line].origins,
      audit: history[report.origins[i].line], location:data.entries[report.origins[i].line].location,
      removed:removed[report.origins[i].line]
    }))
  }
}
