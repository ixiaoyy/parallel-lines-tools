import type { MonthResult } from './monthlyRows'
import type { FileTask, Result } from './execute'

/** 只向当前用户列出实际表头和计算结果。完整月报快照不进入模型上下文或工作台消息包。 */
export function monthlyAnswer(output: MonthResult, task: Pick<FileTask, 'english' | 'monthly'>): Result {
  const say = (zh:string, en:string) => task.english ? en : zh
  if (output.kind === 'overflow') return {
    text:say('金额绝对值合计超过可精确导出的 15 位整数分，请减少数据量或核对单位。',
      'The absolute total exceeds 15 digits in cents. Reduce the batch or verify the units.')
  }
  if (output.kind === 'columns') {
    const { headers, proposal: p } = output
    const date = p.date || say('待确认','?')
    const amount = p.amount || say('待确认','?')
    const group = p.group || say('不分组','No grouping')
    const groupMissing = output.groupMissing
    const complete = p.date && p.amount && !groupMissing
    const question = groupMissing ? say('要按哪个字段分组？也可以回复「不分组」。', 'Which column should I group by, or no group?') :
      p.date && !p.amount ? say('要汇总哪一列金额？','Which amount column should I sum?') :
      !p.date && p.amount ? say('用哪一列确定月份？','Which date column should determine the month?') :
      say('用哪一列确定月份，哪一列计算金额？需要分组时也请告诉我分组列。','Which columns contain the date, amount and optional group?')
    return {
      text:complete ? say('按「'+date+'」归月，汇总「'+amount+'」，'+(p.group ? '按「'+group+'」分组' : group)+'。这样统计可以吗？',
        'Use '+date+' for months, sum '+amount+', '+group+'?') :
        question,
      details:[say('实际列名：','Columns: ') + headers.join('、'),
        say('可以这样补充：日期用…，金额用…，按…分组。','Specify date, amount and group by name.')]
    }
  }

  const { data, file } = output
  task.monthly?.(data)
  if (!file) return { text:say('没有可汇总的记录。请核对列选择与未计入的行。','No valid data. Check your columns and excluded rows.') }
  const money = (cents:number) => (cents / 100).toFixed(2)
  const last = data.months.at(-1)!
  const details = [
    say('统计列：','Columns: ')+[data.fields.date, data.fields.amount, data.fields.group].filter(Boolean).join(' / '),
    ...data.months.slice(-12).map(row => row.month + ' · ' + money(row.cents) + (row.delta === undefined ? '' :
      say(' · 环比增减 ',' · Change ') + money(row.delta)))
  ]
  const decline = data.declines[0]
  if (decline) details.push(say('最大降额：','Largest decrease: ')+decline.name+' · '+decline.month+' · '+money(-decline.delta!))
  return {
    text: say(last.month+' 合计 '+money(last.cents)+'。共计入 '+data.included.length+' 行，未计入 '+data.skipped.length+' 行。',
      last.month+' total: '+money(last.cents)+'. '+data.included.length+' included, '+data.skipped.length+' excluded.'),
    file, details
  }
}
