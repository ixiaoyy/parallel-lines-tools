import {useEffect,useMemo,useRef,useState} from 'react'
import {localFilter,matchRows,privateQuery,readFilter,splitGoal,summary,type Filter} from './folderFilter'
import {batchLimit,type Chunk,type Row,type Selection} from './folderSource'
import {requestFileReview} from './review'
import {feedback} from './feedback'
import './folder-picker.css'

export type Source = {
  name:string
  next:(deep?:boolean)=>Promise<Chunk>
  accept:(value:Selection)=>Promise<void>
  close:()=>void
}
type Props={source:Source; draft:string; previous:string; english:boolean}
const bytes=(n:number)=>n<1000?n+' B':n<1e6?(n/1000).toFixed(1)+' KB':(n/1e6).toFixed(2)+' MB'

/** 两端共用的只读清单。子目录重扫会撤销旧选择；有未扫项时不能作为整批交付。 */
export default function FolderPicker({source,draft,previous,english}:Props) {
  const say=(zh:string,en:string)=>english?en:zh
  const initial=useMemo(()=>splitGoal(draft),[draft])
  const [goal,setGoal]=useState(initial.goal),[query,setQuery]=useState(initial.query)
  const [rule,setRule]=useState<Filter>(()=>localFilter(initial.query))
  const [deep,setDeep]=useState(false)
  const [rows,setRows]=useState<Row[]>([])
  const [visited,setVisited]=useState(0)
  const [phase,setPhase]=useState<'scanning'|'paused'|'ready'|'denied'>('scanning')
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  const [picked,setPicked]=useState<number[]>()
  const [excluded,setExcluded]=useState(false),[page,setPage]=useState(0)
  const [now,setNow]=useState(Date.now)
  const paused=useRef(false),generation=useRef(0),pending=useRef<AbortController>()
  const matched=useMemo(()=>matchRows(rows,rule,now,english),[rows,rule,now,english])
  const byId=useMemo(()=>new Map(rows.map(r=>[r.id,r])),[rows])
  const ids=picked??matched.yes.map(row=>row.id)
  const selected=ids.map(id=>byId.get(id)!)
  const limit=batchLimit(selected.map(row=>({name:row.path,size:row.size})),goal)
  const chosen=new Set(ids)
  const omitted=[...matched.no.filter(({row})=>!chosen.has(row.id)),
    ...matched.yes.filter(row=>!chosen.has(row.id)).map(row=>({row,reason:say('手动移除','Removed')}))]
  const count=excluded?omitted.length:ids.length
  const start=Math.min(page,Math.max(0,Math.ceil(count/50)-1))*50
  const complete=phase==='ready'
  const failed=rows.filter(row=>row.failed).length
  const changed=say('部分文件已发生变化，请重新核对本次处理的文件。','Some files changed. Review the selection again.')
  const denied=say('无法继续访问这个文件夹，请重新选择。','Choose the folder again to restore access.')
  const partial=say('有部分文件无法读取，请核对后再继续。','Some files could not be read. Review them before continuing.')
  const [checked,setChecked]=useState(false)
  const businessDate=/(?:季度|上月|本月|\d+月|[一二三四五六七八九十]+月份)/.test(query) && !/修改|更新|文件名|名称/.test(query)
  const [dateReviewed,setDateReviewed]=useState(false)

  function resetSelection() {
    setPage(0);setPicked(undefined);setExcluded(false);setNotice('');setChecked(false);setDateReviewed(false)
  }

  /** 每次最多推进十个扫描块，继续时从原迭代器读取，不会重复或丢失上批。 */
  async function scan(restart?:boolean) {
    const index=++generation.current
    paused.current=false
    setPhase('scanning')
    if (restart!==undefined) {
      setRows([]);setVisited(0);setDeep(restart);resetSelection();setNow(Date.now())
    }
    try {
      for (let i=0;i<10;i++) {
        const chunk=await source.next(i===0?restart:undefined)
        if (generation.current!==index) return
        setRows(old=>old.concat(chunk.rows));setVisited(chunk.visited)
        if (chunk.denied) return setPhase('denied')
        if (chunk.done) return setPhase('ready')
        await new Promise(resolve=>window.setTimeout(resolve,0))
        if (generation.current!==index) return
        if (paused.current) break
      }
      setPhase('paused')
    } catch { if (generation.current===index) setPhase('denied') }
  }
  useEffect(()=>{
    const timer=setTimeout(()=>void scan(false),0)
    return ()=>{clearTimeout(timer);generation.current++;pending.current?.abort()}
  },[])

  function apply(text:string) {
    setQuery(text);setRule(localFilter(text));resetSelection()
  }
  /** 换批默认不带入任何条件，只有点选后才复用已确认的规则，不复用上次移除的行号。 */
  function reuse() {
    const value=JSON.parse(previous)
    setQuery(value.query);setRule(readFilter(value.rule));resetSelection()
    if (value.deep!==deep) void scan(value.deep)
  }
  /** 只在直接点击后打开主站逐次确认；模型不得添加任何不在清单中的文件。 */
  async function ask() {
    const controller=new AbortController()
    pending.current=controller
    setBusy(true);setNotice('')
    try {
      const local=privateQuery(query,rows,source.name)
      const result=await requestFileReview({messages:[local.text],formats:[],last:null},controller.signal,
        {text:local.text,messages:[local.text],files:[]},undefined,undefined,true)
      if (controller.signal.aborted) return
      setRule(local.decode(result.filter));resetSelection()
    } catch(error) { if (!controller.signal.aborted) setNotice(feedback(error,english)) }
    finally {setBusy(false)}
  }

  async function accept() {
    if (!ids.length||!complete||busy||limit) return
    setBusy(true)
    try {
      // 目录名及路径不能随处理要求再次进入模型规划；保留原始筛选词仅用于本机重做。
      await source.accept({ids,rule:JSON.stringify({query,rule,deep}),goal:privateQuery(goal,rows,source.name).text})
    } catch(error) {
      setNotice(error instanceof Error && error.name==='NotAllowedError'?denied:changed)
      setBusy(false);setPhase('denied')
    }
  }
  function move(i:number,delta:number) {
    const next=ids.slice()
    next.splice(i+delta,0,...next.splice(i,1))
    setPicked(next);setPage(Math.floor((i+delta)/50))
  }
  const status=notice || (phase==='denied'?denied:!complete?'':failed?partial:
    !rows.length?say('这个文件夹里没有文件，要包含子文件夹一起查找吗？','This folder is empty. Include subfolders?'):
    !matched.yes.length && !ids.length?say('没有找到符合条件的文件，可以调整条件或重新选择文件夹。','No matches. Adjust the filter or choose another folder.'):'')
  return <div className="px-folder" onKeyDown={e=>{if (e.key==='Escape') source.close()}}>
    <header><h2 title={source.name}>{source.name}</h2>
      <button type="button" onClick={source.close} aria-label={say('关闭','Close')}>×</button></header>
    <div className="pf-controls">
      <div className="pf-line">
        <label><input type="checkbox" checked={deep} disabled={busy||phase==='scanning'} onChange={e=>void scan(e.target.checked)}/>{say('包含子文件夹','Include subfolders')}</label>
        <span role="status">{say('已扫描 ','Scanned ')}{visited}{say(' 项',' items')}</span>
        {phase==='scanning'?<button type="button" onClick={()=>{paused.current=true}}>{say('暂停','Pause')}</button>:
          <button type="button" disabled={busy} onClick={()=>void scan(phase==='paused'?undefined:deep)}>
            {phase==='paused'?say('继续扫描','Continue scan'):say('重新扫描','Rescan')}</button>}
      </div>
      <div className="pf-line">
        <input type="text" aria-label={say('筛选要求','Filter')} placeholder={say('例如：最新的 5 份 Excel，排除备份','Example: latest 5 Excel files, exclude backup')}
          value={query} disabled={busy} onChange={e=>apply(e.target.value)}/>
        <button type="button" onClick={ask} disabled={busy||!complete||!query.trim()}>{say('用 AI 理解','Ask AI')}</button>
      </div>
      <div className="pf-line pf-summary"><span>{say('实际筛选：','Applied: ')}{summary(rule,english)}</span>
        {previous && <button type="button" disabled={!complete||busy} onClick={reuse}>{say('沿用上次筛选','Reuse filter')}</button>}</div>
      {status && <p role="alert">{status}</p>}
      {limit && complete && <p>{say('单批上限：','Batch limit: ')}{limit==='20'?say('20 份','20 files'):limit}
        {say(' · 请缩小范围或分批选择',' · Narrow the selection or choose separate batches')}</p>}
      {complete && businessDate && <label><input type="checkbox" checked={dateReviewed} onChange={e=>setDateReviewed(e.target.checked)}/>
        {say('业务日期需核对内容，不能按修改时间推断。我已核对所选材料。','I checked the reporting period separately from file modification times.')}</label>}
      {complete && failed>0 && <label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{say('已核对，仅使用可读取的文件','Use readable files only')}</label>}
    </div>
    <div className="pf-tabs">
      {[false,true].map(value=><button type="button" key={String(value)} aria-pressed={excluded===value} onClick={()=>{setPage(0);setExcluded(value)}}>
        {value?say('排除项','Excluded'):say('已选','Selected')} {value?omitted.length:ids.length}</button>)}
      {complete && <button type="button" disabled={busy} onClick={()=>{setPicked(ids.length?[]:matched.yes.map(row=>row.id));setPage(0);setExcluded(!!ids.length)}}>
        {ids.length?say('清空选择','Clear'):say('全选匹配','All matches')}</button>}
      <span>{bytes(selected.reduce((n,row)=>n+row.size,0))}</span>
    </div>
    <div className="pf-list" key={start+':'+excluded}>
      {Array.from({length:Math.min(50,count-start)},(_,n)=>{
        const i=start+n
        const item=excluded?omitted[i]:undefined
        const row=item?.row??byId.get(ids[i])!
        const allowed=!row.failed && /\.(xlsx|csv|json|docx|pdf|txt|png|jpe?g|webp)$/i.test(row.path)
        return <div key={row.id} className="pf-item">
          <label><input type="checkbox" disabled={!allowed||!complete||busy} checked={!excluded}
            onChange={()=>setPicked(excluded?[...ids,row.id]:ids.filter(id=>id!==row.id))}/>
            <span><b>{row.path}</b><small>{!row.failed && bytes(row.size)+' · '+new Date(row.time).toLocaleString(english?'en':'zh-CN')}{item && ' · '+item.reason}</small></span>
          </label>
          {!excluded && <><button type="button" disabled={!i||!complete||busy} aria-label={say('上移 ','Move up ')+row.path} onClick={()=>move(i,-1)}>↑</button>
            <button type="button" disabled={i===ids.length-1||!complete||busy} aria-label={say('下移 ','Move down ')+row.path} onClick={()=>move(i,1)}>↓</button></>}
        </div>
      })}
    </div>
    {count>50 && <div className="pf-line pf-pages"><button type="button" disabled={!start} onClick={()=>setPage(start/50-1)}>‹</button>
      {start+1}–{Math.min(start+50,count)} / {count}<button type="button" disabled={start+50>=count} onClick={()=>setPage(start/50+1)}>›</button></div>}
    <footer>
      <input type="text" aria-label={say('处理要求','Task')} placeholder={say('处理要求（可回到对话后再填写）','What should we do with these files?')} disabled={busy} value={goal} onChange={e=>setGoal(e.target.value)}/>
      <div className="pf-line"><span>{say('只读 · 原件留在本机','Read only · Files stay local')}</span>
        <button type="button" onClick={source.close}>{say('取消','Cancel')}</button>
        <button type="button" className="pf-primary" disabled={!complete||!ids.length||busy||!!failed&&!checked||!!limit||businessDate&&!dateReviewed} onClick={accept}>
          {say('确认使用','Add files')} ({ids.length})</button>
      </div>
    </footer>
  </div>
}
