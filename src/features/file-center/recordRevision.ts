import type { Plan, Step } from './intent'

/** 只有再次索取原成品才直接返回它；带范围、格式变化或新条件的要求不能吞掉。 */
export function sameWorkbook(text:string) {
  return /^(?:请)?(?:帮我|给我)?(?:把|将)?(?:当前|刚才的?|这份|上次的?|上一版的?)?(?:结果|表格|成品)?(?:再次?|重新)?(?:导出|下载|另存|转(?:换)?)(?:一次|一份|一下)?(?:为|成)?(?:一份|一个)?(?:excel|xlsx)(?:表格?|文件)?[。!]*$/i
    .test(text.normalize('NFKC').replace(/\s/g,''))
}

/** 仅把明确要求在成品内继续的指令锁在上一版。更换原件、补列等要求仍可重新规划。 */
export function withinWorkbook(text:string) {
  return /^(?:请)?(?:帮我)?(?:在|从|只在|仅在|仅从|只从)(?:刚才的?|这份|当前|上一版的?|上次的?)(?:结果|成品|表格|excel|明细)(?:中|里|上|内|的基础上)/i.test(text.replace(/\s/g,''))
}

/** 收窄或调整交付列时保留之前读取、过滤和改名。只改最后一个投影，不删掉中间步骤。 */
export function projectColumns(plan:Plan, fields:string[], as?:'xlsx'|'txt'):Plan|undefined {
  const steps=plan.steps.slice()
  const end=steps.at(-1)
  if (end?.op!=='export' || steps.some(step=>step.from.includes('last'))) return
  const output={...end,as:as ?? end.as}
  const before=steps.at(-2)
  if (!fields.length) steps[steps.length-1]=output
  else if (before?.op==='pick') steps.splice(-2,2,{...before,fields},output)
  else if (steps.length<8) steps.splice(-1,1,{op:'pick',from:end.from,fields},{...output,from:['s'+steps.length]})
  else return
  return {steps}
}

/** 当模型只想读上次成品继续处理，复用已经验证的来源链，保持原行号和字段名。
 * 含人工去重取舍、引用历史成品或超出计划长度时，只能按原契约读取实际成品。
 */
export function continueRecords(previous:Plan, request:Plan):Plan|undefined {
  const end=previous.steps.at(-1)
  const first=request.steps[0]
  if (end?.op!=='export' || end.as!=='xlsx' || first?.op!=='collect' || first.from.length!==1 || first.from[0]!=='last' ||
      request.steps.slice(1).some(step=>step.from.some(ref=>!/^s\d+$/.test(ref))) ||
      previous.steps.some(step=>step.from.includes('last') || step.op==='tidy' && step.key) ||
      previous.steps.length+request.steps.length-2>8) return
  const prefix=previous.steps.slice(0,-1)
  const suffix:Step[]=request.steps.slice(1).map(step=>({
    ...step,from:step.from.map(ref=>ref==='s1' ? end.from[0] : 's'+(prefix.length+Number(ref.slice(1))-1))
  }))
  return {steps:[...prefix,...suffix]}
}

/** 更换材料后，仅要求新文件包含当前交付列及实际筛选依据。
 * 只在单路取数、按条件筛选和最后选列时裁减；分支、去重和改名可能依赖其它列，保留原定义。
 */
export function replayColumns(previous:Plan):Plan {
  const steps=previous.steps
  const first=steps[0], selected=steps.at(-2)
  if (first?.op!=='json' || !first.columns.length || selected?.op!=='pick' || steps.at(-1)?.op!=='export') return previous
  const required=new Set(selected.fields)
  for (const step of steps.slice(1,-2)) {
    if (step.op!=='filter' || !step.field) return previous
    required.add(step.field)
  }
  const columns=first.columns.filter(([,name])=>required.has(name))
  if (columns.length!==required.size || columns.length===first.columns.length) return previous
  return {steps:[{...first,columns},...steps.slice(1)]}
}
