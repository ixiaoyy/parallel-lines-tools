import { limits } from '../../../../features/documents/source'
import { needDocuments, readable } from '../../../../features/file-center/documentIntent'
import type { FileTask, Result } from '../../../../features/file-center/execute'
import type { Message } from './compare.worker'
import { htmlReport, warnings, citation, type Batch } from './report'

/** 保持发送顺序作为永久编号，只把选定基准移到本次线程的首位。任何失败都不交付部分报告。 */
export async function compareFiles(task:FileTask, base:number, normalize:boolean, signal:AbortSignal):Promise<Result> {
  const {files}=task
  const zh=!task.english
  const msg=(cn:string,en:string)=>zh?cn:en
  const errors = {
    type: msg('请选择 PDF、DOCX、UTF-8 的 TXT 或 Markdown。', 'Choose PDF, DOCX, UTF-8 TXT or Markdown.'),
    size: msg('单个文件不能超过 20 MB。', 'The per-file limit is 20 MB.'),
    large: msg('文件超过读取范围，请拆分后再比对。', 'This document exceeds the limits. Split it before comparing.'),
    protected: msg('文件受保护或不允许复制，请改用已获授权的可读副本。', 'Protected or restricted. Choose an authorized, readable copy.'),
    invalid: msg('无法读取正文，请检查格式、编码和文件是否完整。', 'Check the format, encoding and file integrity.'),
    font: msg('PDF 字体或字符映射未能读取，未生成比对结果。请检查静态资源或换用有文字层的副本。', 'Unable to load PDF font or character mapping data. Check static assets or choose a searchable copy.'),
    noText: msg('未读到正文。扫描件请先识别文字，不能据此判断没有变化。', 'No text found. Run OCR on scanned documents before comparing.'),
    complex: msg('差异过多，无法可靠完成整份比对，请分段处理。', 'Too many differences. Compare smaller sections.')
  };
  if (files.length>6 || files.reduce((sum,file)=>sum+file.size,0)>60*1024*1024)
    return {text:msg('本次未添加。最多 6 个文件，合计 60 MB，请分批处理。','Nothing added. Select up to 6 files and 60 MB in total.')}
  for (const file of files) {
    if (!readable(file)) return {text:file.name+' · '+errors.type}
    if (file.size>limits.bytes) return {text:file.name+' · '+errors.size}
  }
  if (files.length<2) return {text:msg(needDocuments,'Send 2–6 PDF, DOCX, TXT or Markdown files. The first is the reference by default.')}
  if (!Number.isSafeInteger(base) || base<1 || base>files.length)
    return {text:msg('这里只有 '+files.length+' 份文档，请指定其中一份作为基准。','Choose a reference from the '+files.length+' documents.')}
  const order=[base,...files.map((_,i)=>i+1).filter(n=>n!==base)]
  const failed=msg('未能完成比对，请检查文件或分段重试。','Could not complete comparison. Check your files or compare smaller sections.')
  signal.throwIfAborted()
  let worker:Worker|undefined
  let timer:number|undefined
  let stop:()=>void=()=>{}
  try {
    const active=new Worker(new URL('./compare.worker.ts', import.meta.url), { type: 'module' })
    worker=active
    const batch=await new Promise<Batch|string>((resolve,reject)=>{
      stop=()=>reject(signal.reason)
      signal.addEventListener('abort',stop,{once:true})
      timer=window.setTimeout(()=>resolve(msg('已等待 2 分钟，任务已停止。请拆分后重试。','Stopped after 2 minutes. Split the files and retry.')),120000)
      active.onerror=active.onmessageerror=()=>resolve(failed)
      active.onmessage=({data}:MessageEvent<Message>)=>{
        if (data.type==='error') {
          const n=order[data.index]
          resolve(n+'. '+files[n-1].name+' · '+errors[data.issue])
        } else if (data.type==='done') resolve({docs:data.docs,results:data.results,normalize,order})
      }
      active.postMessage({files:order.map(n=>files[n-1]),normalize})
    })
    if (typeof batch==='string') return {text:batch}
    const {docs,results}=batch
    const label=(i:number)=>order[i]+'. '+docs[i].name
    const details=docs.flatMap((doc,i)=>warnings(doc,zh).map(note=>label(i)+' · '+note))
    // 第一处原文只展示给当前用户，不放入对话指令、版本摘要或模型上下文。
    const excerpt=(doc:Batch['docs'][number],index:number|undefined)=>{
      if (index===undefined) return ''
      const block=doc.blocks[index]
      const text=Array.from(block.text.slice(0,96))
      return citation(doc,block,zh)+'「'+text.slice(0,42).join('')+(text.length>42?'…':'')+'」'
    }
    results.forEach(({changes},i)=>{
      const change=changes[0]
      const left=excerpt(docs[0],change?.before)
      const right=excerpt(docs[i+1],change?.after)
      const loc=left && right ? left+' → '+right : left ? msg('删除 ','Removed ')+left : msg('新增 ','Added ')+right
      details.push(label(i+1)+' · '+(changes.length ? changes.length+msg(' 处差异',' differences')+
        msg('，首处：',' · First: ')+loc : msg('已读取的正文未见差异。','No changes in the extracted text.')))
    })
    const file=new File([htmlReport(batch,zh)],msg('文档比对报告.html','document-comparison.html'),{type:'application/octet-stream'})
    task.comparison?.(batch)
    return {text:msg('已比对可读正文，基准：','Compared extracted text against ')+label(0)+
      (normalize?msg('。已忽略首尾和连续空白差异。',' · Whitespace normalized.'):''),
      details,file,plan:{steps:[{op:'compareDocs',base,normalize,from:files.map((_,i)=>'f'+(i+1))}]}}
  } catch {
    signal.throwIfAborted()
    return {text:failed}
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort',stop)
    worker?.terminate()
  }
}
