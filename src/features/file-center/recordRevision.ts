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

/** 调整交付列时保留 JSON 业务名与路径映射；有改名、合并或去重时不能向前猜测列的归属。 */
export function projectMapped(plan:Plan,fields:string[],as?:'xlsx'|'txt') {
  const steps=plan.steps.slice()
  const first=steps[0]
  if (first?.op==='json' && first.columns.length &&
      !steps.some(step=>step.op==='rename' || step.op==='collect' || step.op==='tidy' || step.op==='unique')) {
    const mapped=first.columns.slice()
    for (const name of fields) {
      if (mapped.some(pair=>pair[1]===name)) continue
      if (mapped.some(pair=>pair[0]===name) || mapped.length===100) return
      mapped.push([name,name])
    }
    steps[0]={...first,columns:mapped}
  }
  return projectColumns({steps},fields,as)
}

/** 只解析整句明确的列增减或改序。涉及其他条件、整行筛选或删除重复记录，回到本批范围重新规划。 */
export function reviseColumns(previous:Plan,text:string):Plan|undefined {
  const {steps}=previous
  const first=steps[0],last=steps.at(-1),projection=steps.at(-2)
  if (last?.op!=='export' || (first?.op!=='json' && first?.op!=='collect')) return
  if (steps.slice(1,projection?.op==='pick'?-2:-1).some(step=>step.op!=='filter' || !step.field)) return
  const original=projection?.op==='pick' ? projection.fields : first.op==='json' ? first.columns.map(pair=>pair[1]) : []
  if (!original.length) return
  const delta=text.trim().replace(/[。!！]$/,'')
    .replace(/^(?:请|帮我|麻烦)?(?:下一?批|换一批|这批|这次|这些)?(?:文件|材料|数据)?[，,：:]?\s*/,'')
    .replace(/^(?:也|还|还是|继续)?(?:同样处理|照旧|一样|(?:和|跟)(?:上次|刚才|之前)一样|(?:按|照|按照|沿用)(?:上次|刚才|之前|上批|上一批)的?(?:要求|规则|方式)?(?:来|做|处理)?)[，,；;]?\s*/,'')
    .replace(/^(?:不过|但是|另外|这次|只需|只要再|请|帮我)*/,'')
    .replace(/[，,；;](?:其他|其余)(?:要求|条件)?不变$/,'').trim()
  const edit=/^(?:再|多|另)?(增加|新增|加上|加|补上|补|删除|去掉|移除|只保留|只要|只留)(?:一列|一个字段|字段)?[：:]?\s*(.+)$/.exec(delta)
  if (!edit || /[，,；;。\r\n!?！？=<>]|去重|重复|然后|并|筛选|包含|排除|保留|排序|改为|只取|导出|每行|生成|大于|小于|等于|满足|或者|同时|不要|以及|另外|转换/.test(edit[2])) return
  // 数量、范围与附加动作并非字段。例如「只留前两项」不能据此去原件中找「前两项」列。
  if (/^(?:前|后|第|最后)[一二三四五六七八九十两\d]+(?:项|条|个|列|行)|(?:再|还要|同时)(?:加|去掉|改)/.test(edit[2])) return
  const names=edit[2].split('、').map(name=>name.trim().replace(/^「([^」]+)」$/,'$1'))
  if (names.some(name=>!name || name.length>160) || new Set(names).size!==names.length) return
  const remove=/^(?:删除|去掉|移除)$/.test(edit[1])
  if (remove && names.some(name=>!original.includes(name))) return
  const fields=remove ? original.filter(name=>!names.includes(name)) :
    edit[1].startsWith('只') ? names : [...original,...names.filter(name=>!original.includes(name))]
  if (!fields.length || fields.length>100) return
  const revised=projectMapped(previous,fields)
  return revised && replayColumns(revised)
}
