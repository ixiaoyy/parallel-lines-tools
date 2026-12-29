import {createRoot} from 'react-dom/client'
import FolderPicker from './FolderPicker'
import type {Chunk,Selection} from './folderSource'

/** 内嵌选择器只收元数据。目录权限、原件和最后一次读前检查均在工作台顶层。 */
export function mountFolder(port:MessagePort) {
  const root=createRoot(document.body.appendChild(document.createElement('div')))
  document.body.className='pf-embedded'
  let seq=0
  let pending:{id:number;done:(value:Chunk)=>void;fail:(error:Error)=>void}|undefined
  function call(message:object) {
    return new Promise<Chunk>((done,fail)=>{
      const id=++seq
      const timer=setTimeout(()=>{if (pending?.id===id) {pending=undefined;fail(new Error('timeout'))}},30000)
      pending={id,done:v=>{clearTimeout(timer);done(v)},fail:e=>{clearTimeout(timer);fail(e)}}
      port.postMessage({...message,id,until:Date.now()+30000})
    })
  }
  function close() {
    root.unmount()
    port.postMessage('cancel')
    port.close()
  }
  port.onmessage=({data})=>{
    if (data?.type!=='start') return close()
    const source={
      name:data.name,
      next:(deep?:boolean)=>call({type:'next',deep}),
      accept:async(value:Selection)=>{await call({type:'select',value})},
      close
    }
    port.onmessage=({data:reply})=>{
      if (!pending||reply?.id!==pending.id) return
      if (reply.error) pending.fail(new DOMException('read',reply.error))
      else pending.done(reply.chunk)
      pending=undefined
    }
    root.render(<FolderPicker source={source} draft={data.draft} previous={data.previous} english={false}/>)
  }
  port.postMessage('folder-ready-v1')
}
