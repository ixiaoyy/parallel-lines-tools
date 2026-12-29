import { isFieldPath } from './jsonLayout'
import { executeTask,type FileTask,type Result } from './execute'
import { formatOf,type Context } from './intent'
import { readSnapshot } from './readSnapshot'
import { completed, type Repeat } from './workspaceRepeat'
import type { ResultItem, Projection } from './resultSource'

type Row={title:string;url:string;origins:string[];reference?:string}
export type Delivery={text:string;empty?:boolean;note?:string;file?:File;groups:{name:string;rows:Row[]}[]}
const valid=(condition:unknown)=>{if (!condition) throw new Error('invalid_file_action')}

/** 只接收本次选中的条目编号或公开链接，真实文件名和来源位置由当前页补回。 */
export function readDelivery(data:unknown,items:ResultItem[]):Delivery {
  if (!data || typeof data!=='object' || !('title' in data) || typeof data.title!=='string' ||
      !('groups' in data) || !Array.isArray(data.groups)) throw new Error('invalid_file_action')
  valid(data.title.trim() && data.title.length<=120 && data.groups.length && data.groups.length<=8)
  const file='file' in data ? data.file : undefined
  if (file!==undefined && (!(file instanceof File) || !file.size ||
      !(file.type==='application/pdf' && formatOf(file)==='pdf' ||
        file.type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document' && formatOf(file)==='docx')))
    throw new Error('invalid_file_action')
  const groups=Array.from(data.groups,group=>{
    valid(typeof group?.name==='string' && group.name.trim() && group.name.length<=120 && Array.isArray(group.rows))
    const rows=Array.from(group.rows,(ref:unknown):Row=>{
      if (typeof ref==='number' && Number.isInteger(ref) && items[ref]) return items[ref]
      if (!Array.isArray(ref) || ref.length!==2 || typeof ref[0]!=='string' || typeof ref[1]!=='string')
        throw new Error('invalid_file_action')
      return {title:ref[0],url:ref[1],origins:[]}
    })
    for (const row of rows) {
      if (!row.url) continue
      const url=new URL(row.url)
      valid(/^https?:$/.test(url.protocol) && !url.username && !url.password)
    }
    return {name:group.name as string,rows}
  })
  const note='note' in data && typeof data.note==='string' ? data.note : undefined
  return {text:data.title,note,file,groups}
}

/** 文档引用只给出可核对的段落、行号或结构路径；不带文件名、空值说明和其他字段。 */
function reference(row:ResultItem,files:File[]) {
  if (row.origins.length!==1) return ''
  const origin=row.origins[0]
  const prefix=/^第 (\d+) 份 · /.exec(origin)
  const file=prefix && files[Number(prefix[1])-1]
  if (!prefix || !file) return ''
  const start=prefix[0]+file.name+' · '
  if (!origin.startsWith(start)) return ''
  const location=origin.slice(start.length).split(/ · (?:缺少|null)：/)[0]
  if (!/^(?:第 \d+ 页 · )?第 \d+ (?:行|段)$/.test(location) &&
      !isFieldPath(location.replace(/\[\d+\]/g,'[]'))) return ''
  return prefix[0]+location
}

/** 同一端口最多读取一次材料。补答沿用本地待决计划；原件、来源和未选列不交给另一个窗口。 */
export function workspaceReview(task:FileTask,context:Context,signal:AbortSignal,repeat?:Repeat) {
  const end=task.previous?.steps.at(-1)
  // 修改下游条件时本机重新生成工作簿，不跨窗传旧表、旧列名或原始 JSON 结构。
  const rebuild=task.workspace && !task.last && context.last==='xlsx' ? task.previous : undefined
  const sheet=repeat ? repeat.sheet : (!!task.last || !!rebuild) && context.last==='xlsx' && end?.op==='export' && end.as==='xlsx'
  let phase:'initial'|'reading'|'asking'|'sent'|'saving'|'done'='initial'
  let pending:Result['pending']
  let items:Row[]=[]
  let selection:Projection|undefined
  let read=sheet && !repeat ? task.previous : undefined
  let rerun:Repeat|undefined
  async function handle(data:Record<string,unknown>,post:(data:unknown)=>void) {
    if (signal.aborted) throw new Error('file_review_cancelled')
    if (data.type==='save' && phase==='sent') {
      phase='saving'
      post('save')
      return
    }
    if (data.type==='delivery' && (phase==='sent' || phase==='saving')) {
      const delivery=readDelivery(data,items)
      // 只收完整重做的回执。字段补答以本批实际生效的读取计划为准。
      const changes=repeat?.changes
      if (data.empty===true) {
        // 没有可交付的项时保留本批材料和已验证过的重做要求，不制造空附件或旧版对照。
        valid(repeat && phase==='sent' && !delivery.file && delivery.groups.every(part=>!part.rows.length))
        rerun=completed(data,read,sheet,context,task.files,changes)
        phase='done'
        return {text:'这批没有符合条件的项目。要换一批文件，还是调整条件？',groups:[],empty:true}
      }
      if (changes?.length) valid(data.applied===changes.length)
      // 临时改选可以改动本次文档标题，但后续换批仍须基于原要求。
      const original=changes?.at(-1)?.plan.title
      const receipt=data.adjusted===true && original ? {...data,title:original} : data
      rerun=completed(receipt,read,sheet,context,task.files,changes)
      phase='done'
      return delivery
    }
    const first=data.type==='read' && phase==='initial'
    valid(first || data.type==='answer' && phase==='asking' && pending && typeof data.text==='string')
    phase='reading'
    if (first && (sheet || repeat)) {
      const {projection}=await import('./resultSource')
      const select=projection(data)
      const said=context.messages.filter(m=>m.startsWith('用户：')).map(m=>m.slice(3))
      valid(!data.decision && [...select.columns,select.link].every(name=>!name || said.some(m=>m.includes(name))))
      // 工作台不得在重做时临时扩大上次核准的取数列。
      if (repeat) {
        const source=repeat.actions.steps.find(step=>step[0]==='result')!
        valid(select.link===source[2] && JSON.stringify(select.columns)===JSON.stringify(source[1]))
      }
      selection=select
    }
    if (sheet && !repeat && task.last) {
      items=await readSnapshot(task.last,signal,selection!)
    } else {
      valid(sheet && rebuild || !context.last && (!first || repeat || data.decision))
      const result=await executeTask({files:task.files,messages:repeat || rebuild?[]:context.messages,english:task.english,workspace:!sheet,
        text:first?(rebuild?'':task.text):String(data.text),pending,previous:first?(repeat?.read ?? rebuild):undefined,
        decision:first && !repeat?data.decision:undefined,approvedLayout:first?context.layout:undefined},signal)
      if (result.pending) {
        pending=result.pending
        phase='asking'
        post({type:'question',text:result.text,details:result.details})
        return
      }
      read=result.plan
      // 从工作簿发起时，先用新材料重建工作簿，再取本次需要的列，不引用上次的文件。
      if (sheet && result.file && formatOf(result.file)==='xlsx') items=await readSnapshot(result.file,signal,selection!)
      else if (!sheet && result.items) items=result.items
      else {
        valid(result.text)
        phase='done'
        return {text:result.text,groups:[]}
      }
    }
    phase='sent'
    items=items.map((row,i)=>({...row,reference:sheet?'结果第 '+(i+2)+' 行':reference(row,task.files)}))
    post({type:'rows',rows:items.map(row=>[row.title,row.url,row.reference])})
  }
  return {sheet,handle,get rerun(){return rerun},get saving(){return phase==='saving'}}
}
