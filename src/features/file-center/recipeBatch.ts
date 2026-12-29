import { alignTables, exportWorkbook, previewValue, readBatch, type SourceTable } from '../../pages/tools/office/excel-merge/service'
import { review, type Policy } from '../../pages/tools/office/excel-merge/review'
import { auditSheet } from '../../pages/tools/office/excel-merge/auditSheet'
import type { useMergeLabels } from '../../pages/tools/office/excel-merge/useMergeLabels'
import { compareRecipeHeaders, readSheetRecipe, type SheetRecipe } from '../../pages/tools/office/excel-merge/workflowRecipe'
import { confirmsExport, decisionFor } from './mergeDecision'
import type { MonthlyStep } from './monthlyIntent'
import type { MonthResult } from './monthlyRows'

type Labels = ReturnType<typeof useMergeLabels>
type Change = ReturnType<typeof compareRecipeHeaders>[number]
type Report = ReturnType<typeof review>
export type ReplayRequest = { text: string; batch?: { files: File[]; recipe: SheetRecipe; labels: Labels }; month?: MonthlyStep; english?: boolean }
export type ReplayResult =
  | { kind:'month'; output:MonthResult; step:MonthlyStep }
  | { kind:'changed'; changes: Change[] }
  | { kind:'preview'; conflicts: number; count: number; removed: number; anomalies: number; blanks: number;
      details: string[]; page: number; pages: number; policy: Policy }
  | { kind:'done'; file: File; count: number }

/** 只在发生顺序变化或用户明确指出改名时对齐。缺列、新增列、槽位不符均不可隐式放行。 */
function remap(tables: SourceTable[], recipe: SheetRecipe, text: string) {
  if (tables.length !== recipe.slots.length) return
  const mapping = recipe.slots.map(slot => new Map(slot.from.map((name, i) => [name, slot.to[i]])))
  if (!/^(?:按列名(?:重新)?对齐|按原列名匹配|align by name)$/i.test(text)) {
    const pair = /^(?:把|将)?(?:第(\d+)份(?:的)?)?(.+?)(?:对应|改为|改成|→)(.+)$/.exec(text)
    if (!pair) return
    const actual = pair[2].trim(), original = pair[3].trim()
    const matches = tables.flatMap(({headers}, i) =>
      (!pair[1] || Number(pair[1]) === i + 1) && headers.includes(actual) && !headers.includes(original) &&
      mapping[i].has(original) && !mapping[i].has(actual) ? [i] : [])
    if (matches.length !== 1) return
    const slot = mapping[matches[0]]
    slot.set(actual, slot.get(original)!)
    slot.delete(original)
  }
  const columns = tables.map(({headers}, i) => headers.map(name => mapping[i].get(name)))
  if (columns.some((row, i) => row.length !== mapping[i].size || row.some(name => !name))) return
  return columns as string[][]
}

/** 原件、临时映射和预览只属于当前线程。重新选文件改用新线程，不继承上轮冲突取舍。 */
export function recipeBatch() {
  let tables: SourceTable[] | undefined
  let recipe: SheetRecipe
  let labels: Labels
  let changes: Change[] = []
  let aligned: ReturnType<typeof alignTables> | undefined
  let report: Report | undefined
  let policy: Policy = 'ask'
  let page = 0

  return async ({batch, text, month, english}: ReplayRequest): Promise<ReplayResult> => {
    if (batch) {
      const checked = readSheetRecipe(batch.recipe)
      if (!checked || tables) throw new Error('invalid_recipe')
      recipe = checked
      labels = batch.labels
      // 同名文件用实际上传位置区分，不改动原文件名或把名称持久化进规则。
      const names = batch.files.map(file => file.name)
      tables = await readBatch(batch.files.map((file, i) => names.indexOf(file.name) === names.lastIndexOf(file.name)
        ? file : { name:(i + 1) + ' · ' + file.name, size:file.size, arrayBuffer:() => file.arrayBuffer() }))
      changes = compareRecipeHeaders(recipe, tables.map(table => table.headers))
    }
    if (!tables) throw new Error('no_batch')
    if (!aligned) {
      const columns = changes.length ? (!batch && remap(tables, recipe, text)) : recipe.slots.map(slot => slot.to)
      if (!columns) return { kind:'changed', changes }
      aligned = alignTables(tables, columns, labels.source)
      report = review(aligned, recipe.key, recipe.trim, 'ask')
    } else if (report) {
      // 不允许未处理的冲突进入月报，按已核对的映射、顺序和取舍汇总。
      if (month && !report.needsDecision) {
        const { monthlyReport } = await import('./monthlyRows')
        const snapshot = report
        const output = await monthlyReport(snapshot.result.headers.slice(0,-1), () => snapshot, month, !!english)
        return {kind:'month', output, step:month}
      }
      const decision = decisionFor(text)
      if ((decision === 'first' || decision === 'last' || decision === 'all') && report.conflicts) {
        policy = decision
        report = review(aligned, recipe.key, recipe.trim, policy)
        page = 0
      } else if (decision === 'next') page++
      else if (decision === 'back') page--
      else if (!report.needsDecision && confirmsExport(text)) {
        // 只从已经预览的快照导出，不因翻页、空回答或之前的决定自动生成。
        const bytes = exportWorkbook(report.result, labels.sheet, auditSheet(report, labels))
        const file = new File([bytes], labels.file, {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
        return { kind:'done', file, count:report.result.rows.length }
      }
    }
    if (!report) throw new Error('no_report')
    // 先列出所有需要核实的来源，再列结果；按页取值，不截断导出内容。
    const { notes, result, needsDecision } = report
    const length = notes.length + (needsDecision ? 0 : result.rows.length)
    const pages = Math.max(1, Math.ceil(length / 10))
    page = Math.max(0, Math.min(page, pages - 1))
    const details: string[] = []
    for (let i = page * 10; i < Math.min((page+1)*10, length); i++) {
      const note = notes[i], j = i - notes.length
      const row = note ? note.row : result.rows[j]
      const line = note ? note.line : report.origins[j].line
      const decision = note?.reason === 'conflict' && needsDecision ? labels.pending : note?.removed ? labels.excluded : labels.kept
      const label = note ? labels[note.reason] + ' · ' + decision : '#' + (j+1)
      const fields = row.slice(0,-1).map((cell, n) => {
        const value = previewValue(cell)
        const display = typeof cell?.value === 'string' ? JSON.stringify(value)
          : cell?.dateFormat ? value + ' [' + cell.dateFormat + ']' : value || '—'
        return result.headers[n] + '：' + display
      })
      details.push(label + ' · ' + previewValue(row[row.length-1]) + ' · ' + labels.line + ' ' + line + '　' + fields.join('，'))
    }
    return { kind:'preview', count:result.rows.length, conflicts:report.conflicts, policy,
      removed:report.removed, anomalies:report.anomalies, blanks:result.formulasWithoutValue, details, page, pages }
  }
}
