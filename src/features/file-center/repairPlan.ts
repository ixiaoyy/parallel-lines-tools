import { formatOf, type Plan } from './intent'
import type { FileTask, Result } from './execute'

/** 只移除直接参与图片组的原件。不能清空单独分支，不能改动页号、表格映射等其他引用。 */
export function omitImage(plan:Plan,slot:number):Plan|undefined {
  const ref='f'+(slot+1)
  let found=false
  const affected=new Set([ref])
  for(const [index,step] of plan.steps.entries()) {
    if (!['resize','compress','pdf','merge','extract'].includes(step.op) || step.from.includes('last')) return
    // 合订后再按位置取页时，跳过前面的图片会把后面的页错当成目标页。
    if (step.from.some(input=>affected.has(input))) {
      if (step.op==='extract') return
      affected.add('s'+(index+1))
    }
    if (!step.from.includes(ref)) continue
    if ((step.op!=='compress' && step.op!=='resize') || step.from.length===1) return
    found=true
  }
  if (!found) return
  // s 编号是执行顺序，不受删去一个原件影响。只重排后面的 f 引用。
  return {steps:plan.steps.map(step=>({...step,from:step.from.filter(item=>item!==ref).map(item=>{
    const n=item.startsWith('f') ? Number(item.slice(1)) : 0
    return n>slot+1 ? 'f'+(n-1) : item
  })}))}
}

/** 按真实来源定位原附件；同名文件、用户指定的调序和多次转码都不能改变需更换的位置。 */
export function failedImage(task:FileTask,plan:Plan,index:number,source:string|undefined,text:string):Result {
  if (!source || !/^f[1-9]\d*$/.test(source)) return {text}
  const slot=Number(source.slice(1))-1
  const original=task.files[slot]
  if (!original || plan.steps.some(step=>step.from.includes('last'))) return {text}
  const canSkip=!!omitImage(plan,slot)
  const details=[
    (task.english?'Attachment '+(slot+1):'第 '+(slot+1)+' 份附件')+' · '+original.name,
    task.english ? 'Send a replacement with replace.'+(canSkip?' Or reply skip.':'') :
      '补发一张图片并说「替换」即可继续。'+(canSkip?'也可以说「跳过这张」。':'')
  ]
  return {text,details,pending:{plan,index,choices:{},page:0,imageFailure:{slot,count:task.files.length,canSkip,format:formatOf(original)}}}
}
