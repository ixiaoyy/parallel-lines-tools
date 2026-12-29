import type { CaseSelection } from './caseSelection'
import type { Records } from './records'

const titles:Record<CaseSelection['scope'],[string,string]>={
  issues:['异常记录','Exceptions'],changed:['差异记录','Differences'],review:['待复核记录','Needs review'],
  unmatched:['单边记录','One-sided records'],onlyA:['仅 A 有的记录','A only'],
  onlyB:['仅 B 有的记录','B only'],same:['匹配记录','Matches']
}

/** 只给直接交付的核对记录命名。后续如果又筛选或拆分，不能拿筛选前的组数做结论。 */
export function caseDelivery(selection:CaseSelection,rows:Records,english=false) {
  const title=titles[selection.scope][english?1:0]
  const groups=new Map<string,Set<number>>()
  for(const {cells} of rows.entries) {
    const key=String(cells[1]!.value)
    if (!groups.has(key)) groups.set(key,new Set())
    groups.get(key)!.add(Number(cells[0]!.value))
  }
  const count=rows.entries.length
  const parts=Array.from(groups,([label,ids])=>english ? label+': '+ids.size : label+' '+ids.size+' 组')
  const text=english ? (count ? parts.join(', ')+'. '+count+' rows.' : 'No matching records.') :
    (count ? parts.join('，')+'，共 '+count+' 行。' : '没有符合条件的记录。')
  return (file:File)=>({
    text,file:new File([file],title+' · '+count+(english?' rows':' 行')+'.xlsx',{type:file.type})
  })
}
