import { imageSpec, reviseEncoding } from './imageSpec'
import type { Plan } from './intent'

/** 只检查本次实际引用的照片，逐步跟踪中间格式。不会因为同批有一张未使用的 PNG 就询问。 */
export function jpegStep(plan:Plan, files:File[], last?:File) {
  const alpha=new Set<string>()
  files.forEach((file,index)=>{if (file.type!=='image/jpeg') alpha.add('f'+(index+1))})
  if (last && last.type!=='image/jpeg') alpha.add('last')
  for (const [index,step] of plan.steps.entries()) {
    if (step.op!=='compress' && step.op!=='resize') continue
    const spec=imageSpec(step.request)
    const target=spec?.op==='compress' ? spec.format : 'keep'
    const possible=step.from.some(ref=>alpha.has(ref))
    if (target==='jpeg' && possible) return index
    if (target!=='jpeg' && (possible || target!=='keep')) alpha.add('s'+(index+1))
  }
}

/** 只接受当前提醒后的独立确认或改格式，不能从规划、旧版本和普通的「确认保存」借用许可。 */
export function jpegReply(plan:Plan,index:number,text:string) {
  const request=text.trim().replace(/[。!！]$/,'')
  if (/^(?:可以|是|是的|同意|好|好的|继续|确认|仍要转为\s*jpe?g|yes|confirm)$/i.test(request)) return 'continue'
  if (/^(?:不|不要|否|不同意|算了|no)$/i.test(request)) return 'cancel'
  const format=/^(?:不[，,]\s*)?(?:换成|换为|改成|改为|改用|转成|转为|用)\s*(webp|png)$/i.exec(request)
  const step=plan.steps[index]
  if (format && step?.op==='compress') {
    const replacement=reviseEncoding(step.request,'改为'+format[1])
    if (replacement) step.request=replacement
  }
  return 'review'
}
