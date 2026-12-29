import type { Context } from './intent'
import { readDelivery, type Delivery } from './workspaceReview'
import { appendChange, isActions, saveList, type Actions, type Joint } from './workspaceRepeat'

export type ListAnswer={question:string} | {delivery:Delivery;format:'list'|'pdf'|'word';both:boolean;plan?:Actions}

/** 仅定位当前对话中的材料。条件、操作、顺序和交付形式由规划器决定，原件、写入与选页另走原路径。 */
export function listIntent(text:string) {
  const value=text.normalize('NFKC').replace(/\s/g,'')
  if (/原件|原文件|原表|全部文件|原始|重新读|字段|表头|书签|收藏|待办|排期|日程|目录|(?:第|前|后|取|保留|要).{0,12}页|excel|xlsx|json|csv/i.test(value)) return
  if (/上一?批|上次那批|前一?批|两批|这两次|两次的?结果|新增|消失|少了|多了|减少|变化|差异/.test(value)) return 'both'
  if (/清单|(?:刚才的?|上次|这份|本批|这批|上面的?|上一份)(?:结果|列表|项目|条目)|第.{1,6}(?:项|条|节)|只(?:保留|看|要|留)|筛选|排除|去掉|取前|列出|包含|不含|(?:再|改为|改成)(?:去掉|取|按|保留)|排序|升序|降序/.test(value)) return 'current'
}

/** 仅标明用户原话中已点名的唯一分节序号，不把其余标题或条目送入提示词。 */
export function listMessages(text:string,sections:{name:string}[],trail:string[]=[]) {
  const named=sections.filter(part=>text.includes(part.name))
  const suffix=sections.length>1 && named.length===1 ? '（「'+named[0].name+'」是当前第 '+(sections.indexOf(named[0])+1)+' 节）' : ''
  return [...trail,'用户：'+text+suffix].slice(-6)
}

/** 只在明确追问已交付的内容时启用。模型只接收本轮对话，不带以往文件上下文。 */
export function listContext(text:string,joint:Joint):Context|undefined {
  if (!joint.trail && !listIntent(text)) return
  return {messages:listMessages(text,joint.delivery.groups,joint.trail),formats:[],last:null}
}

/** 每行在本机保留确切批次和原始位置。确认后只把已交付的标题和链接交给同浏览器的工作台。 */
export function listInput(joint:Joint,context:Context) {
  const both=context.messages.some(line=>line.startsWith('用户：') && listIntent(line)==='both') && !!joint.earlier
  const items:Delivery['groups'][number]['rows']=[]
  const rows=(delivery:Delivery,label:string)=>delivery.groups.map(group=>group.rows.map(row=>{
    items.push(both ? {...row,origins:row.origins.map(origin=>label+' · '+origin),
      reference:label+(row.reference?' · '+row.reference:'')} : row)
    return [row.title,row.url]
  }))
  const payload={type:'continue-lists',current:rows(joint.delivery,'本批'),earlier:both ? rows(joint.earlier!,'上批') : null}
  return {
    payload,
    result(data:Record<string,unknown>):ListAnswer {
      if (typeof data.question==='string' && data.question.trim() && data.question.length<=240 && Object.keys(data).length===2)
        return {question:data.question}
      // 模型不得补造行或下载件；只用回传的编号回查本地条目。
      const {format,groups,title}=data
      if (!Array.isArray(groups) || !groups.every(g=>Array.isArray(g?.rows) && g.rows.every(Number.isInteger)) ||
          !(format==='pdf' || format==='word' || format==='list')) throw new Error('invalid_file_action')
      const delivery=readDelivery({title,groups},items)
      // 旧版工作台只回行号，仍可交付，但不能把修改前的计划当成最新要求重做。
      const plan=!both && isActions(data.plan) && data.plan.title===title && data.plan.format===format ? data.plan : undefined
      return {delivery,format,both,plan}
    },
  }
}

/** 已经选出的条目可直接排版，不重复取数，也不重新申请使用额度。 */
export async function reviseList(source:Joint,context:Context,answer:ListAnswer,signal:AbortSignal) {
  if ('question' in answer) {
    const trail=[...context.messages,'助手：'+answer.question]
    return {joint:{...source,trail},delivery:{text:answer.question,groups:[]}}
  }
  const {delivery,format,both}=answer
  const repeat=both ? undefined : appendChange(source.repeat,context.messages,answer.plan)
  const joint:Joint={delivery,repeat,earlier:both?undefined:source.earlier}
  if (format!=='list' && delivery.groups.some(group=>group.rows.length)) delivery.file=await saveList(joint,format,signal)
  return {joint,delivery}
}
