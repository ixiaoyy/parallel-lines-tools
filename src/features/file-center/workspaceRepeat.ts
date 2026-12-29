import { formatOf, repeatRequest, type Context, type Plan } from './intent'
import type { Delivery } from './workspaceReview'
import { publishPdf } from './toPdf'

type Actions={steps:unknown[][];format:'list'|'word'|'pdf';title:string;sections:unknown[];todo:unknown[]|null;end:true}
export type Repeat={read:Plan;actions:Actions;sheet:boolean;messages:string[];formats:string[]}
export type Joint={delivery:Delivery;repeat?:Repeat;earlier?:Delivery;trail?:string[]}

/** 只保留成功交付的操作；不保存授权、原件、上批条目、字段预览或工作台身份。旧版回执仍可下载。 */
export function completed(data:Record<string,unknown>,read:Plan|undefined,sheet:boolean,context:Context,files:File[]):Repeat|undefined {
  const plan=data.plan as Actions|undefined
  const end=read?.steps.at(-1)
  if (!read || !plan || typeof plan!=='object' || Object.keys(plan).length!==6 || plan.end!==true ||
      !['list','word','pdf'].includes(plan.format) || plan.title!==data.title || !Array.isArray(plan.sections) ||
      !(plan.todo===null || Array.isArray(plan.todo)) || !Array.isArray(plan.steps) || plan.steps.length>16 ||
      !plan.steps.every(step=>Array.isArray(step) && typeof step[0]==='string' && step[0]!=='previous')) return
  const sources=plan.steps.filter(step=>step[0]==='result')
  if (sources.length!==1 || sources[0].length!==3) return
  const [,columns,link]=sources[0]
  if (!Array.isArray(columns) || !columns.every(c=>typeof c==='string') || typeof link!=='string') return
  if (sheet ? end?.op!=='export' || end.as!=='xlsx' :
      end?.op!=='items' || end.link!==link || JSON.stringify(end.columns)!==JSON.stringify(columns)) return
  const refs=new Set(read.steps.flatMap(step=>step.from))
  if (refs.has('last') || !files.every((_,i)=>refs.has('f'+(i+1)))) return
  const messages=sheet ? context.messages.slice(-1) : context.messages.slice()
  return {read,sheet,actions:plan,messages,formats:files.map(formatOf)}
}

/** 原件必须逐个匹配角色。仅补传附件不允许重复执行删行、按键合并或取并集。 */
export function repeatContext(repeat:Repeat|undefined,files:File[],text:string):Context|undefined {
  if (!repeat || !files.length || !repeatRequest(text) || files.length!==repeat.formats.length) return
  const formats=files.map(formatOf)
  const family=(type:string)=>type.replace(/^(csv|xlsx)$/,'sheet').replace(/^(txt|docx|pdf)$/,'document')
  if (formats.some((type,i)=>family(type)!==family(repeat.formats[i]))) return
  if (!text.trim() && (repeat.read.steps.some(step=>step.op==='unique' || step.op==='tidy' && step.key) ||
      repeat.actions.steps.some(([op,,,,mode])=>op==='unique' || op==='combine' && mode==='union'))) return
  return {messages:repeat.messages,formats,last:null}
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
