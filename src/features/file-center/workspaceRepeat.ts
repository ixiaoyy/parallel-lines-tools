import { formatOf, repeatRequest, type Context, type Plan } from './intent'
import type { Delivery } from './workspaceReview'
import { hasRevision } from './batchRevision'
import { publishPdf } from './toPdf'

export type Actions={steps:unknown[][];format:'list'|'word'|'pdf';title:string;sections:unknown[];todo:unknown[]|null;end:true}
type ListChange={request:string;plan:Actions}
export type Repeat={changes?:ListChange[];read:Plan;actions:Actions;sheet:boolean;messages:string[];formats:string[]}
export type Joint={delivery:Delivery;upcoming?:string;repeat?:Repeat;earlier?:Delivery;trail?:string[]}

/** 只接收工作台确认过的结构。复用时工作台仍按实际来源重新校验每步参数。 */
export function isActions(value:unknown):value is Actions {
  const plan=value as Actions
  return !!plan && typeof plan==='object' && Object.keys(plan).length===6 && plan.end===true &&
    ['list','word','pdf'].includes(plan.format) && typeof plan.title==='string' && !!plan.title.trim() &&
    Array.isArray(plan.sections) && !!plan.sections.length && plan.sections.length<=8 &&
    (plan.todo===null || Array.isArray(plan.todo)) && Array.isArray(plan.steps) && !!plan.steps.length && plan.steps.length<=16 &&
    plan.steps.every(step=>Array.isArray(step) && typeof step[0]==='string')
}

/** 只保留成功交付的操作；不保存授权、原件、上批条目、字段预览或工作台身份。旧版回执仍可下载。 */
export function completed(data:Record<string,unknown>,read:Plan|undefined,sheet:boolean,context:Context,files:File[],changes?:ListChange[]):Repeat|undefined {
  const plan=data.plan
  const end=read?.steps.at(-1)
  if (!read || !isActions(plan) || (changes?.at(-1)?.plan ?? plan).title!==data.title ||
      plan.steps.some(([op])=>op==='previous' || op==='earlier')) return
  const sources=plan.steps.filter(step=>step[0]==='result')
  if (sources.length!==1 || sources[0].length!==3) return
  const [,columns,link]=sources[0]
  if (!Array.isArray(columns) || !columns.every(c=>typeof c==='string') || typeof link!=='string') return
  if (sheet ? end?.op!=='export' || end.as!=='xlsx' :
      end?.op!=='items' || end.link!==link || JSON.stringify(end.columns)!==JSON.stringify(columns)) return
  const refs=new Set(read.steps.flatMap(step=>step.from))
  if (refs.has('last') || !files.every((_,i)=>refs.has('f'+(i+1)))) return
  const messages=sheet && !hasRevision(context.messages) ? context.messages.slice(-1) : context.messages.slice()
  return {read,sheet,actions:plan,messages,formats:files.map(formatOf),changes}
}

/** 只认相同数量和角色的原件，映射关系与实际列由本批读取时重新核实。 */
export function sameInputs(repeat:Repeat,files:File[]) {
  if (!files.length || files.length!==repeat.formats.length) return false
  const formats=files.map(formatOf)
  const family=(type:string)=>type.replace(/^(csv|xlsx)$/,'sheet').replace(/^(txt|docx|pdf)$/,'document')
  return formats.every((type,i)=>family(type)===family(repeat.formats[i]))
}

/** 仅补传附件不允许重复执行删行、按键合并或取并集。 */
export function repeatContext(repeat:Repeat|undefined,files:File[],text:string):Context|undefined {
  if (!repeat || !repeatRequest(text) || !sameInputs(repeat,files)) return
  if (!text.trim() && (repeat.read.steps.some(step=>step.op==='unique' || step.op==='tidy' && step.key) ||
      [repeat.actions,...(repeat.changes??[]).map(item=>item.plan)].some(plan=>
        plan.steps.some(([op,,,,mode])=>op==='unique' || op==='combine' && mode==='union')))) return
  return {messages:repeat.messages,formats:files.map(formatOf),last:null}
}

/** 只接纯粹另存当前清单的请求，附加条件和否定不能被截成格式转换。 */
export function listFormat(text:string,joint?:Joint) {
  if (!joint?.delivery.groups.some(part=>part.rows.length)) return
  const value=text.normalize('NFKC').replace(/\s/g,'')
  const match=/^(?:请)?(?:帮我|给我)?(?:把|将)?(?:刚才的?|上次的?|这份|那份|当前的?|上面那份)?(清单|列表|结果|成品)?(?:直接|再|单独)?(?:生成|制作|做成|整理成|导出|另存|输出|保存|转|转换)(?:成|为)?(?:一份|一个)?(pdf|word|docx)(?:版|文档|文件)?[。!]*$/i.exec(value)
  if (!match || joint.delivery.file && !match[1] && !/另存|导出|输出|保存/.test(value)) return
  return match[2].toLowerCase()==='pdf' ? 'pdf' : 'word'
}

/** 只排版当前清单的全部可见内容。引用使用原先脱敏的位置，来源详情与待办不进入文档。 */
export async function saveList(joint:Joint,format:'pdf'|'word',signal:AbortSignal) {
  const {text,groups}=joint.delivery
  const single=groups.length===1 && groups[0].name===text
  const blocks=[
    {style:'heading',text:text+(single?'（'+groups[0].rows.length+'）':'')},
    ...groups.flatMap(group=>[
      ...(single?[]:[{style:'section',text:group.name+'（'+group.rows.length+'）'}]),
      ...group.rows.map(row=>({style:'body',text:row.title+(row.reference?'〔'+row.reference+'〕':'')+(row.url?'\n'+row.url:'')})),
    ])
  ]
  const name=text.replace(/[<>:"/\\|?*]/g,'-').slice(0,80)
  if (format==='pdf') {
    const file=await publishPdf(blocks,signal)
    return new File([file],name+'.pdf',{type:file.type})
  }
  const [{convertInWorker},{DOCX_MIME},{literal}]=await Promise.all([
    import('../../pages/tools/converters/markdown-to-docx/client'),
    import('../../pages/tools/converters/markdown-to-docx/types'),
    import('../../pages/tools/office/document-translate/model')
  ])
  const markdown=blocks.map(block=>(block.style==='heading'?'# ':block.style==='section'?'## ':'')+literal(block.text)).join('\n\n')
  return new File([await convertInWorker(markdown,'sans',signal)],name+'.docx',{type:DOCX_MIME})
}

/** 单批追问只能从上一轮分节取数。只追加用户要求和执行计划，不保留表格、链接或待办回执。 */
export function appendChange(repeat:Repeat|undefined,messages:string[],plan:Actions|undefined):Repeat|undefined {
  if (!repeat || !plan || plan.todo!==null || !plan.steps.some(([op])=>op==='previous') ||
      !plan.steps.every(([op])=>['previous','filter','sort','take','unique','combine'].includes(String(op)))) return
  const request=messages.filter(line=>line.startsWith('用户：')).join('\n')
  if (!request) return
  return {...repeat,changes:[...(repeat.changes??[]),{request,plan}]}
}

/** 另存改变最终交付格式，不改中间步骤及先前下载件。 */
export function reformat(repeat:Repeat|undefined,format:'word'|'pdf'):Repeat|undefined {
  if (!repeat) return
  const last=repeat.changes?.at(-1)
  if (!last) return {...repeat,actions:{...repeat.actions,format}}
  const changes=repeat.changes!.slice()
  changes[changes.length-1]={...last,plan:{...last.plan,format}}
  return {...repeat,changes}
}
