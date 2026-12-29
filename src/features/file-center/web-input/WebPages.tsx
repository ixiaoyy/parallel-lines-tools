import {useEffect,useRef,useState} from 'react'
import {type Attachment} from '../webInput'
import {type Link,type PageResult,readPages} from './webSource'
import {suggestions,Preview,type Pick} from './BlockPreview'
import {materialFile} from './webDocument'
import {notTable} from './webTable'

type Props={
  entries:Link[];goal:string;slots:number;back?:()=>void;write:()=>void;close:()=>void
  add:(list:Attachment[])=>void
}

/** 只在用户核对网址后打开授权窗口。下标跟随输入次序，晚到回包不覆盖已改选项。 */
export default function WebPages({entries,goal,slots,back,write,close,add}:Props) {
  const [results,store]=useState<PageResult[]>(entries)
  const [selected,select]=useState(()=>entries.map(v=>!v.error))
  const [choices,choose]=useState<Pick[][]>(()=>entries.map(()=>[]))
  const [index,focus]=useState(0)
  const [number,preview]=useState(0)
  const [pending,busy]=useState(false)
  const [notice,tell]=useState('')
  const running=useRef<AbortController>()
  const [accepted,confirmPartial]=useState(false)
  useEffect(()=>()=>running.current?.abort(),[])
  const queue=results.flatMap((row,i)=>selected[i]&&!row.doc?[i]:[])
  const page=results[index]
  const items=choices[index]
  const pick=items[number]
  const taken=choices.flatMap((list,i)=>selected[i]?list.filter(item=>item.chosen):[])
  const errors=results.some(item=>item.error)
  const partial=errors&&results.some(item=>item.doc)
  const failed=selected.some((on,i)=>on&&results[i].error)

  function reveal(i:number) {
    focus(i)
    preview(Math.max(0,choices[i].findIndex(item=>item.chosen)))
  }
  function update(i:number,change:Partial<Pick>) {
    choose(before=>before.map((list,n)=>n===index?list.map((p,k)=>i===k?{...p,...change}:p):list))
  }
  async function start() {
    if (running.current) return
    const batch=queue.filter(i=>!results[i].error).slice(0,10)
    if(!batch.length) return
    const controller=new AbortController()
    running.current=controller
    busy(true);tell('');confirmPartial(false)
    let first=true
    try {
      await readPages(batch.map(i=>results[i]),controller.signal,(offset,result)=>{
        if (running.current!==controller||controller.signal.aborted) return
        const i=batch[offset]
        store(before=>before.map((row,n)=>n===i?result:row))
        if (result.doc) {
          const list=suggestions(result.doc,goal)
          choose(before=>before.map((old,n)=>n===i?list:old))
          if(first) {
            first=false
            focus(i);preview(Math.max(0,list.findIndex(p=>p.chosen)))
          }
        }
      })
    } catch(error) {
      if(!controller.signal.aborted) tell(error instanceof Error?error.message:'已取消。')
    } finally {
      if (running.current===controller) {busy(false);running.current=undefined}
    }
  }
  function accept() {
    if (pending||taken.length>slots||!taken.length) return
    try {
      add(taken.map(item=>({...materialFile(item.doc,item.block,item.depth),
        page:results.find(v=>v.doc===item.doc)?.doc?.page})))
    }catch(error){tell(error instanceof Error?error.message:notTable)}
  }
  const available=queue.filter(i=>!results[i].error).length
  const unread=queue.some(i=>!results[i].error)
  return <>
    <main>
      <div className="wm-row">
        <strong>{entries.some(e=>e.previous)?'刷新已用网页':'公开网页'} · {results.filter(item=>item.doc).length} / {results.length}</strong>
        {pending?<button onClick={()=>running.current?.abort()}>停止读取</button>:
          available>0&&<button className="primary" onClick={start}>核对并读取 {Math.min(10,available)} 个网址</button>}
      </div>
      <small>主站登录后按选择匿名读取，每批最多 10 个网址，每分钟最多 30 次，不扣 AI 额度。不带来源站登录信息。</small>
      <div className="wm-pages">
        {results.map((entry,i)=><div key={i} className={i===index?'wm-current':''}>
          <input type="checkbox" checked={selected[i]} aria-label={'选用第 '+(i+1)+' 个网页'} disabled={pending||!!entries[i].error}
            onChange={()=>select(s=>s.map((v,n)=>n===i?!v:v))}/>
          <button onClick={()=>reveal(i)}><b>{i+1}. {entry.doc?.title||entry.url}</b>
            {entry.doc&&<small>{entry.url}</small>}
            {entry.error&&<span>{entry.error}</span>}</button>
          {entry.error&&!entries[i].error&&!pending&&<button onClick={()=>{
            store(s=>s.map((item,n)=>n===i?entries[n]:item))
            select(s=>s.map((v,n)=>n===i||v))
            confirmPartial(false)
          }}>重新选择</button>}
        </div>)}
      </div>
      {partial&&<p role="alert">部分网页未能读取，已保留成功读取的内容。</p>}
      {page?.doc&&<>
        <div className="wm-row"><b>{index+1}. {page.doc.title}</b><small>{new URL(page.doc.source).host}</small></div>
        {page.doc.changed&&<p>网页内容已更新，可以查看与上一版的差异。</p>}
        {page.doc.previous&&!page.doc.changed&&<small>与上次读取的内容一致</small>}
        <div className="wm-choices">{items.map((item,i)=><div key={i} className={i===number?'wm-current':''}>
          <input type="checkbox" disabled={!selected[index]} checked={!!selected[index]&&item.chosen}
            aria-label={'选用 '+item.block.title} onChange={()=>{preview(i);update(i,{chosen:!item.chosen})}}/>
          <button onClick={()=>preview(i)}>{item.block.title}</button>
        </div>)}</div>
        {pick&&<Preview key={index+'-'+number} item={pick} change={depth=>update(number,{depth})}/>}
        {page.doc.previous&&<details><summary>上一次读取 · {new Date(page.doc.previous.captured).toLocaleString()}</summary>
          <pre>{page.doc.previous.body}</pre></details>}
      </>}
      {notice&&<p role="alert">{notice}</p>}
      {unread&&!pending&&taken.length>0&&<small>可继续读取下一批，或取消勾选未读取的网址后加入草稿。</small>}
    </main>
    <footer>
      {back&&<button disabled={pending} onClick={back}>改为文本</button>}
      <button disabled={pending} onClick={write}>编辑网址</button>
      {partial&&failed?<label><input type="checkbox" checked={accepted} onChange={e=>confirmPartial(e.target.checked)}/>只用成功项</label>:
        <small>本次可加入 {slots} 份</small>}
      <button onClick={close}>取消</button>
      <button className="primary" onClick={accept}
        disabled={pending||!taken.length||taken.length>slots||unread||failed&&!accepted}>加入草稿 ({taken.length})</button>
    </footer>
  </>
}
