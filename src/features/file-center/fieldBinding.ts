import type { Plan } from './intent'
import type { PendingMerge } from './mergeDecision'

export type Binding = { ref:string; target:string; names:string[]; suggestion?:string; sparse:boolean }
type Need = { name:string; filter:boolean; multiple:boolean }

/** 从筛选和选列逆推到原件。只沿真正被引用的分支走，改名按相反方向还原。 */
function needs(plan:Plan, index:number, file:string) {
  const result:Need[] = []
  function trace(ref:string, need:Need) {
    if (!ref.startsWith('s')) return
    const i = Number(ref.slice(1))-1
    if (i < index) return
    const step = plan.steps[i]
    if (step.op === 'rename') {
      const before = step.columns.find(([,after])=>after===need.name)?.[0]
      if (before) need={...need,name:before}
    }
    if (step.op === 'collect' && step.from.length>1) need={...need,multiple:true}
    if (i === index) {
      if (step.from.includes(file)) result.push(need)
      return
    }
    // 已写出的文件有独立的表头，不跨越导出边界猜测来源。
    if (step.op==='export' || step.op==='monthly' || step.op==='check') return
    for (const input of step.from) trace(input,need)
  }
  for (const step of plan.steps.slice(index+1)) {
    // 关联键和对照值按各自分支核实，避免合并后部分来源缺列，被当成空键或零差额。
    if (step.op==='check') {
      const pairs=step.rules.values==='common' ? step.rules.keys : [...step.rules.keys,...step.rules.values]
      for (const [side,ref] of step.from.entries()) {
        for (const pair of pairs) trace(ref,{name:pair[side],filter:true,multiple:false})
      }
    }
    // 汇合前确认标题和网址在各自原件里都有来源，避免只拿到恰好同名的一侧。
    if (step.op==='items') for (const name of [...step.columns,step.link].filter(Boolean))
      trace(step.from[0],{name,filter:true,multiple:false})
    if (step.op==='filter' && step.field) trace(step.from[0],{name:step.field,filter:true,multiple:false})
    if (step.op==='pick') for (const name of step.fields) trace(step.from[0],{name,filter:false,multiple:false})
  }
  return result
}

/** 格式差异只用来提议。不能自动合并两个大小写不同的真实列，更不能凭相似度覆盖。 */
export function proposedName(names:string[], target:string) {
  const fold = (s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g,'')
  const key = fold(target)
  if (!key) return
  const matches = names.filter(name=>fold(name)===key)
  return matches.length===1 ? matches[0] : undefined
}

/** 合并会给缺列的一侧补空。筛选前须先确认，不能把它误当作整份材料均不匹配。 */
export function checkBinding(plan:Plan,index:number,ref:string,original:string[],blank:string[]=[]):Binding|undefined {
  const step=plan.steps[index]
  if (step.op!=='collect' && step.op!=='json') return
  const renamed=step.op==='collect' ? step.align?.filter(([source])=>source===ref) : undefined
  const names=original.map(name=>renamed?.find(([,before])=>before===name)?.[2] ?? name)
  for (const {name:target,filter,multiple} of needs(plan,index,ref)) {
    if (names.includes(target) || blank.includes(JSON.stringify([index,ref,target]))) continue
    const suggestion=proposedName(names,target)
    // 多份文件的普通选列允许稀疏数据；仅存在疑似同列或影响筛选时才打断。
    if (multiple && !filter && !suggestion) continue
    return {ref,target,names,suggestion,sparse:multiple}
  }
}

export function bindingQuestion({ref,target,names,suggestion,sparse}:Binding,english?:boolean) {
  const n=ref.slice(1)
  const text=suggestion
    ? english ? 'Does '+suggestion+' in file '+n+' mean '+target+'?' : '第 '+n+' 份的「'+suggestion+'」就是「'+target+'」吗？'
    : english ? 'Which field in file '+n+' means '+target+'?' : '第 '+n+' 份里，哪个字段表示「'+target+'」？'
  const details=[(english?'Available fields: ':'实际字段：')+names.join('、')]
  if (sparse) details.push(english?'If absent, reply leave blank.':'这份材料确实没有这一项，可以说「留空」。')
  return {text,details}
}

/** 只改这次追问所在的原件。明确留空只对本批有效；重新绑定后从原始材料重新执行。 */
export function bindReply(plan:Plan,pending:PendingMerge,text:string) {
  const {index,binding,blank=[]}=pending
  const step=plan.steps[index]
  if (!binding || (step.op!=='json' && step.op!=='collect') || !step.from.includes(binding.ref)) throw new Error('invalid_file_action')
  const {ref,target,names,suggestion,sparse}=binding
  const reply=text.trim().replace(/[。!！]$/,'')
  if (sparse && /^(?:留空|没有|这份没有|leave blank)$/i.test(reply)) return [...blank,JSON.stringify([index,ref,target])]
  const value=/^(?:确认|对|是|是的|可以|没错|yes)$/i.test(reply) ? suggestion :
    reply.replace(/^(?:用|是|改用|就是)/,'').trim().replace(/^「(.+)」$/,'$1')
  if (!value || !names.includes(value) || value===target) return blank
  if (step.op==='collect') {
    const pairs=step.align ?? []
    const previous=pairs.find(([source,,after])=>source===ref && after===value)
    if (previous) previous[2]=target
    else step.align=[...pairs,[ref,value,target]]
  } else {
    const pairs:[string,string][] = step.columns.length ? step.columns : names.map(name=>[name,name])
    step.columns=pairs.map(([path,name])=>[path,name===value ? target : name])
  }
  return blank
}
