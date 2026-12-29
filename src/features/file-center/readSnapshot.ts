import type { SheetData } from '../../pages/tools/office/excel-merge/service'
import type { Projection } from './resultSource'

type Section = {name:string;sheet:SheetData}
type Entry = {title:string;url:string;origins:string[]}

/** 复核与工作台取数共用同一个成品读取线程。传入列范围时只返回选中字段和原始位置。 */
export function readSnapshot(file:File,signal:AbortSignal):Promise<Section[]>
export function readSnapshot(file:File,signal:AbortSignal,select:Projection):Promise<Entry[]>
export async function readSnapshot(file:File,signal:AbortSignal,select?:Projection):Promise<Section[]|Entry[]> {
  signal.throwIfAborted()
  const worker=new Worker(new URL('./workbookPreview.worker.ts',import.meta.url),{type:'module'})
  return new Promise((resolve,reject)=>{
    const timer=window.setTimeout(()=>finish(null),120000)
    const cancel=()=>finish(null)
    function finish(data:unknown) {
      window.clearTimeout(timer)
      worker.terminate()
      signal.removeEventListener('abort',cancel)
      if (signal.aborted) reject(signal.reason)
      else if (Array.isArray(data)) resolve(data)
      else reject(new Error(data==='missing_column'?'missing_column':'invalid_file_action'))
    }
    worker.onmessage=event=>finish(event.data)
    worker.onerror=worker.onmessageerror=cancel
    signal.addEventListener('abort',cancel,{once:true})
    try {worker.postMessage(select ? {file,select} : file)} catch {finish(null)}
  })
}
