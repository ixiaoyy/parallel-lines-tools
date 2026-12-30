import { documentReport } from './documentIntent'
import { useEffect, useRef, useState } from 'react'
import { importedLabels } from './folderSource'
import { validatePlan } from './execute'
import { formatOf, type Plan } from './intent'
import type { PhotoOutput, VersionLink } from './fileVersions'
import { readFileRecipe, type FileRecipe } from '../../pages/tools/office/excel-merge/workflowRecipe'
import { translationRequest } from './translationIntent'
import { readable } from './documentIntent'
import { limits } from '../documents/source'

const hash='#desk-file-task-v1'
const desk='https://pingxingxian.space'
type Revision = {
  last:File; version:number; summary:string; messages:string[]; plan?:Plan
  recipe?:FileRecipe; pages?:number; photos?:PhotoOutput[]
}
type Task = {files:File[];chain:Revision[]}
type TranslationDraft = {files:[File];translation:string}
const photo=(file:File)=>file instanceof File && file.size>0 &&
  ((file.type==='image/jpeg' && /\.jpe?g$/i.test(file.name)) ||
   (file.type==='image/png' && /\.png$/i.test(file.name)) ||
   (file.type==='image/webp' && /\.webp$/i.test(file.name)))
function requireValid(value:unknown):asserts value {
  if (!value) throw new Error('file_review_unavailable')
}

/** 先整批检查再创建下载地址；不解析外部链接或接受未决操作、授权和执行状态。 */
export function readDeskTask(value:unknown):Task {
  requireValid(value && typeof value==='object' && Object.keys(value).length===2 &&
    'files' in value && 'chain' in value && Array.isArray(value.files) && value.files.length &&
    Array.isArray(value.chain) && value.chain.length)
  const files:File[]=[...value.files]
  requireValid(files.every(file=>file instanceof File))
  const formats=files.map(formatOf)
  const chain:Revision[]=[]
  for (const item of value.chain) {
    requireValid(item && typeof item==='object' && Object.keys(item).length===8 &&
      Object.keys(item).every(key=>['last','version','summary','messages','plan','recipe','pages','photos'].includes(key)))
    const {last,version,summary,pages}=item
    const prior=chain.at(-1)
    requireValid(last instanceof File && last.size>0 && Number.isSafeInteger(version) && version>(prior?.version ?? 0) &&
      typeof summary==='string' && Array.isArray(item.messages) && item.messages.length<=6)
    const messages:string[]=[...item.messages]
    requireValid(messages.every(line=>typeof line==='string' && /^(用户|助手)：/.test(line)))
    // 工作台本机生成的 Word 或 PDF 自身就是起点。只认同一 File 引用的独立首版，不带源数据、规则或历史指令。
    if (item.plan===undefined) {
      requireValid(!prior && files.length===1 && files[0]===last &&
        (formatOf(last)==='docx' && last.type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
          formatOf(last)==='pdf' && last.type==='application/pdf') &&
        !messages.length && item.recipe===undefined && pages===undefined && item.photos===undefined)
      chain.push({last,version,summary,messages})
      continue
    }
    const plan=validatePlan(item.plan,formats,formatOf(prior?.last ?? last))
    const end=plan.steps.at(-1)!
    const recipe=item.recipe===undefined ? undefined : readFileRecipe(item.recipe)
    requireValid(recipe!==null && (!recipe || end.op==='export' && (recipe.type==='pingx-json-export-v1' ?
      formats.length===1 && formats[0]==='json' && end.as===recipe.as : end.as==='xlsx')))
    let photos:PhotoOutput[]|undefined
    if (end.op==='resize' || end.op==='compress') {
      requireValid(Array.isArray(item.photos) && item.photos.length>0 && item.photos.length<=20)
      const single=item.photos.length===1
      requireValid(single ? photo(last) : last.type==='application/zip' && /\.zip$/i.test(last.name))
      photos=[]
      for (const part of item.photos) {
        requireValid(part && Object.keys(part).length===4)
        const {file,width,height,source}=part
        const original=source==='last' ? prior?.last : typeof source==='string' && /^f[1-9]\d*$/.test(source) ?
          files[Number(source.slice(1))-1] : undefined
        requireValid(original && photo(original) && photo(file) && Number.isInteger(width) && width>0 &&
          Number.isInteger(height) && height>0 && width<=16384 && height<=16384 && width*height<=24000000)
        if (single) requireValid(file.name===last.name && file.size===last.size && file.type===last.type)
        photos.push({file:single ? last : file,width,height,source})
      }
    } else {
      requireValid(item.photos===undefined)
      if (end.op==='check' || end.op==='monthly' || end.op==='export' && end.as==='xlsx')
        requireValid(last.type==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && /\.xlsx$/i.test(last.name))
      else if (end.op==='compareDocs') requireValid(documentReport(last))
      else if (end.op==='export') requireValid(last.type==='text/plain' && /\.txt$/i.test(last.name))
      else requireValid(last.type==='application/pdf' && /\.pdf$/i.test(last.name))
    }
    requireValid(pages===undefined || last.type==='application/pdf' && Number.isSafeInteger(pages) && pages>0)
    chain.push({last,version,summary,messages,plan,recipe,pages,photos})
  }
  return {files,chain}
}

/** 来源协议独立解包，普通版本仍严格只收 files 与 chain。 */
export function readTaskWithSources(value:unknown):Task {
  if (!value||typeof value!=='object'||!('sources' in value)) return readDeskTask(value)
  const {sources,...base}=value
  const task=readDeskTask(base)
  requireValid(Array.isArray(sources)&&sources.length===task.files.length)
  for (const [i,label] of sources.entries()) {
    if (label===null) continue
    requireValid(typeof label==='string'&&label.endsWith('/'+task.files[i].name)&&
      label.split('/').every(part=>part!==''&&part!=='.'&&part!=='..'&&!/[\\\x00-\x1f]/.test(part)))
    importedLabels.set(task.files[i],label)
  }
  return task
}

/** 新交接只收一份原件和待编辑的目标，不收历史、模型参数或授权。 */
function readIncoming(value:unknown):Task|TranslationDraft {
  if (!value || typeof value!=='object' || !('translation' in value)) return readTaskWithSources(value)
  const {translation}=value
  requireValid(Object.keys(value).length===2 && typeof translation==='string' && translation.length<=240 &&
    !/[\r\n\t]/.test(translation) &&
    'files' in value && Array.isArray(value.files) && value.files.length===1)
  const [file]=value.files
  requireValid(file instanceof File && file.size>0 && file.size<=limits.bytes && readable(file))
  requireValid(translationRequest(translation,[file]))
  return {files:[file],translation}
}

/** 按版本重建本地会话；重叠的对话只展示一次，不重放指令或请求模型。 */
export function importDeskTask(task:Task,record:(item:Revision)=>VersionLink) {
  const turns:{text:string;files?:File[];mine?:boolean;attachment?:VersionLink;workbook?:File;recipe?:FileRecipe}[]=[]
  let before:string[]=[]
  for (const item of task.chain) {
    const {messages,last,summary,recipe}=item
    let overlap=Math.min(messages.length,before.length)
    while (overlap && !before.slice(-overlap).every((line,i)=>line===messages[i])) overlap--
    for (const line of messages.slice(overlap)) {
      turns.push({text:line.slice(3),mine:line.startsWith('用户：'),files:turns.length ? undefined : task.files})
    }
    if (!turns.length && item.plan) turns.push({text:'',mine:true,files:task.files})
    turns.push({text:summary,attachment:record(item),workbook:formatOf(last)==='xlsx' ? last : undefined,recipe})
    before=messages
  }
  return turns
}

/** 只在明确的工作台新窗口接收一次。换号时原窗口可撤销当前任务，不影响此后新开的对话。 */
export function useDeskTask(accept:(task:Task|TranslationDraft)=>void,failed:()=>void,clear:()=>void) {
  const [waiting,setWaiting]=useState(()=>location.hash===hash && location.search==='?view=files')
  const detach=useRef<()=>void>()
  useEffect(()=>{
    if (!waiting) return
    if (location.origin!=='https://tools.pingxingxian.space' || window.top!==window || !window.opener) {
      setWaiting(false)
      failed()
      return
    }
    const {port1,port2}=new MessageChannel()
    let delivered=false
    const timer=window.setTimeout(reject,20000)
    function end() {
      if (!detach.current) return
      detach.current=undefined
      window.clearTimeout(timer)
      window.removeEventListener('pagehide',leave)
      port1.postMessage('close')
      port1.close()
    }
    function leave() {
      end()
      if (delivered) clear()
    }
    function reject() {
      if (!detach.current) return
      end()
      setWaiting(false)
      if (delivered) clear()
      else failed()
    }
    detach.current=end
    window.addEventListener('pagehide',leave)
    port1.onmessageerror=reject
    port1.onmessage=({data})=>{
      if (!detach.current) return
      if (delivered) {
        if (data==='close') leave()
        return
      }
      try {
        if (location.hash!==hash || location.search!=='?view=files') return reject()
        accept(readIncoming(data))
        delivered=true
        window.clearTimeout(timer)
        setWaiting(false)
        port1.postMessage('received')
      } catch { reject() }
    }
    window.opener.postMessage('pingx-file-sources-v1',desk)
    window.opener.postMessage('pingx-translation-draft-v1',desk)
    window.opener.postMessage('pingx-file-task-ready-v1',desk,[port2])
    window.opener=null
    return end
  },[])
  return {waiting,detach:()=>detach.current?.()}
}
