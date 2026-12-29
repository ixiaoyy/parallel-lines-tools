import type { Plan, Step } from './intent'
import { reviseAlignment } from './alignment'

const subject = /^(?:这|那)?(?:[一二两三四五六七八九十几多\d]+[个张份]|些|批)?\s*(?:(?:excel|xlsx|csv)(?:文件|表格|表)?|表格|数据表|表(?!头)|文件|附件)/i
const join = /^(?:按表头)?(?:合并(?:到一起|在一起|成一张表格?)?|合在一起|拼在一起|合成一张表格?)/
const trim = /^(?:去掉|清除|清理|去除|删除|去)(?:文本)?首尾空[格白]/

/** 仅编译整句明确、且执行顺序无歧义的本机请求。其他目标仍由模型组合可用操作。 */
export function tablePlan(text: string, formats: string[], previous?: Plan): Plan | undefined {
  if (!formats.length || formats.length > 20 || !formats.every(f => f === 'csv' || f === 'xlsx')) return
  const command = /^merge spreadsheets[.!]?$/i.test(text.trim()) ? '按表头合并' : text.normalize('NFKC').trim().replace(/[。!]+$/, '').replace(/^(?:请)?(?:帮我|给我|帮忙)?(?:把|将)?/, '')
  if (!/合并|合在一起|合成一张表|拼在一起|去重|首尾空[白格]/.test(command)) return
  const words = command.split(/\s*(?:[,、]\s*)?(?:然后再?|接着|再|,|并且)\s*/).map(part => part.trim())
  const corrections = words.filter(word => /对应|改为|改成|对齐到|→/.test(word))
  let merged = false
  let cleaned = false
  let key = ''
  for (const [i, phrase] of words.filter(word => !corrections.includes(word)).entries()) {
    let action = phrase.replace(/^先/, '')
    // 文件类型来自附件，不能靠删除无法识别的前缀把复杂要求缩成单步。
    if (!i) action = action.replace(subject,'').trim()
    const match = join.exec(action)
    if (match) {
      if (merged || cleaned || key) return
      merged = true
      const remainder = action.slice(match[0].length).trim().replace(subject,'').trim()
      if (!remainder) continue
      action = remainder.replace(/^(?:后|并)/,'').trim()
    }
    if (trim.test(action) && !cleaned && !key && !action.replace(trim, '')) {
      cleaned = true
      continue
    }
    const by = /^按照?\s*(?:「([^」]+)」|([\p{L}\d_ .-]+?))\s*去重$/u.exec(action)
    if (!by || key) return
    key = (by[1] ?? by[2]).trim()
    if (!key || /[和与及或]|排序|核对|匹配|筛选|忽略|删除|保留|合并|去重/.test(by[2] ?? '')) return
  }
  if (!merged && !key && !cleaned) return
  const end = previous?.steps.at(-1)
  // 对成品追加清洗时，保留前一步的过滤、列名和原件范围。不对成品文件再做合并。
  if (!merged && previous && end?.op === 'export') {
    if (previous.steps.length >= 8 || previous.steps.some(step => step.from.includes('last'))) return
    const base = corrections.length ? reviseAlignment(corrections.join('，'), previous) : previous
    if (!base) return
    return { steps:[...base.steps.slice(0,-1), {op:'tidy',from:end.from,key,trim:cleaned},
      {...end,from:['s'+base.steps.length]}] }
  }
  const steps: Step[] = [{ op:'collect', from: formats.map((_, i) => 'f' + (i + 1)) }]
  if (cleaned || key) steps.push({ op:'tidy', from:['s1'], key, trim:cleaned })
  steps.push({ op:'export', from:['s' + steps.length], as:'xlsx' })
  return corrections.length ? reviseAlignment(corrections.join('，'), { steps }) : { steps }
}

/** 旧工作台指定手填去重键时，用户只须说列名。空格选项仍生效，新的完整要求不拼接预设。 */
export function manualSheetGoal(text: string, trim: boolean) {
  const answer = text.trim().replace(/[。!！]$/, '')
  const skip = /^(?:不去重|全部保留|keep all)$/i.test(answer)
  const key = /^(?:按照?)?「([^」]+)」(?:去重)?$/.exec(answer)?.[1] ??
    /^按照?\s*([\p{L}\d_ .-]+?)\s*去重$/u.exec(answer)?.[1] ??
    (/^[\p{L}\d_ .-]{1,160}$/u.test(answer) && !/合并|去重|保留|不|然后|取消|导出|统计|按|筛选|首尾|转成|月报/.test(answer) ? answer : '')
  if (!skip && !key) return text
  return ['按表头合并', trim && '去掉文本首尾空格', !skip && '按「' + key.trim() + '」去重'].filter(Boolean).join('，')
}
