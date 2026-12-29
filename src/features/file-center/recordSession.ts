import { MergeError } from '../../pages/tools/office/excel-merge/table'
import type { CheckSource } from '../../pages/tools/office/sheet-reconcile/reconcile.worker'
import type { Command, Output } from './records'

/** 只有计划实际读记录时才创建线程。整个计划共享一个截止时间，取消或结束后不保留记录。 */
export function recordSession(signal: AbortSignal, mergeCells = false, english = false) {
  const deadline = Date.now() + 120000
  // 只记原件标识、体积和名称，用于核对两边累计输入限制，不延长文件内容的存活时间。
  const sources = new Map<string, Map<string, Pick<File,'size'|'name'>>>()
  let worker: Worker | undefined
  const close = () => worker?.terminate()

  /** 原件和已导出的文件按实际引用传递，其他中间记录始终留在线程里。 */
  function run(step: Command['step'], id: string, files: Map<string, File>, keep: string[], choice?: Command['choice'],complete=false) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
    const channel = worker ??= new Worker(new URL('./records.worker.ts', import.meta.url), { type: 'module' })
    const inputs = step.from.map(ref => ({ ref, file: files.get(ref) }))
    if (step.op!=='comparison' && step.op!=='structure') {
      const roots = new Map<string, Pick<File,'size'|'name'>>()
      for (const {ref,file} of inputs) {
        if (file) roots.set(ref,{size:file.size,name:file.name})
        else for (const [key,meta] of sources.get(ref) ?? []) roots.set(key,meta)
      }
      sources.set(id,roots)
    }
    return new Promise<Output>((resolve, reject) => {
      const abort = () => finish()
      const timeout = setTimeout(abort, Math.max(0, deadline - Date.now()))
      function finish(output?: Output | Pick<MergeError, 'issue' | 'detail'>) {
        clearTimeout(timeout)
        signal.removeEventListener('abort', abort)
        channel.onmessage = channel.onerror = channel.onmessageerror = null
        if (signal.aborted) reject(new DOMException('Cancelled', 'AbortError'))
        else if (output && 'issue' in output) reject(new MergeError(output.issue, output.detail))
        else if (!output || !Number.isSafeInteger(output.count) || output.count < 0) reject(new Error('invalid_file_action'))
        else resolve(output)
      }
      signal.addEventListener('abort', abort, { once: true })
      channel.onmessage = ({ data }) => finish(data)
      channel.onerror = channel.onmessageerror = abort
      try { channel.postMessage({ id, inputs, step, keep, choice, complete, mergeCells, english } satisfies Command) }
      catch { finish() }
    })
  }
  /** 已有工作簿保留原读取方式。分支记录按引用取回单元格和来源，不要求模型插入中转文件。 */
  async function forCheck(refs:string[],files:Map<string,File>,origins:Map<string,string[][]>) {
    const pair:CheckSource[]=[]
    for (const ref of refs) {
      const file=files.get(ref)
      if (file) { pair.push(file); continue }
      const inputs=Array.from(sources.get(ref)?.values() ?? [])
      const {table,origins:lines}=await run({op:'comparison',from:[ref]},ref,files,[])
      if (!inputs.length || !table || !lines) throw new Error('invalid_file_action')
      const name=inputs.map(input=>input.name).join('、')
      origins.set(ref,lines)
      pair.push({name,size:inputs.reduce((total,input)=>total+input.size,0),table:{...table,filename:name}})
    }
    return pair
  }
  return { run, close, forCheck }
}
