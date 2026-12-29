import { documentStep } from './documentIntent'
import type { Check, Context, Plan, Step } from './intent'
import { imageStep } from './imageSpec'
import { readSelection } from './caseSelection'
import { recordStep } from './recordStep'
import { pdfInputs } from './toPdf'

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
export function validatePlan(raw: unknown, formats: string[], last: string | null, messages?: string[], layout?:Context['layout'], workspace=false): Plan {
  if (!object(raw) || Object.keys(raw).length !== 1 || !Array.isArray(raw.steps) ||
    !raw.steps.length || raw.steps.length > 8) throw invalid()
  // 仅供本机历史、换批及工作台交接恢复；模型输出和清单计划无权创建 HTML 报告。
  const comparison=!messages && !workspace && documentStep(raw.steps,formats)
  if (comparison) return {steps:[comparison]}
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
    // 工作台的记录分支只能读取和变换材料，最后一步才能交付记录。普通文件任务不能要求裸记录。
    if (workspace && (i===rawSteps.length-1 ? step.op!=='items' :
        !['collect','json','rename','filter','pick','unique','tidy'].includes(String(step.op)) &&
        !(step.op==='check' && 'take' in step))) throw invalid()
    const images = imageStep(step,from,inputs,messages)
    if (images) {
      sources.set('s'+(i+1),'images')
      return images
    }
    const record = recordStep(step, from, inputs, messages, layout?.find(item=>item.source===from[0])?.paths)
    if (record) {
      if (record.op==='items') {
        if (!workspace || i!==rawSteps.length-1) throw invalid()
        return record
      }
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
  if (workspace && (last!==null || !formats.length || !formats.every((_,i)=>used.has('f'+(i+1))))) throw invalid()
  if (steps.slice(1).some((_, i) => !used.has('s' + (i + 1)))) throw invalid()
  return { steps }
}
