import {useEffect,useMemo,useState} from 'react'
import {webInput,type MaterialInput,type Attachment} from '../webInput'
import {localDocument,materialFile} from './webDocument'
import {notTable} from './webTable'
import {suggestions,Preview,type Pick} from './BlockPreview'
import {candidates,type Link} from './webSource'
import WebPages from './WebPages'
import './web-review.css'

type Props={input:MaterialInput;slots:number;goal:string;close:()=>void;add:(list:Attachment[])=>void}
/** 仅确认后把勾选的区块转成附件，取消不影响当前草稿和先前成品。 */
export default function WebMaterialReview({input,slots,goal,close,add}:Props) {
  const [links,queue]=useState<Link[]>([])
  const [value,write]=useState(input.text)
  const [items,setItems]=useState<Pick[]>([])
  const [focus,setFocus]=useState(0)
  const [notice,tell]=useState('')
  const [editing,edit]=useState(!input.text&&!input.html&&!input.drop)
  const chosen=useMemo(()=>items.filter(item=>item.chosen),[items])
  function read(raw:MaterialInput,forceText=false) {
    if (raw.text.length>100000 || raw.html.length>5*1024*1024) {tell('网页内容超过本次处理范围，请选择需要的部分后添加。');edit(true);return}
    const tabular=/<(?:table|ul|ol)[\s>]/i.test(raw.html)||raw.text.includes('\t')
    let source=raw.text
    // 只有拖入单个链接或图片且没有正文、文件时，才使用网页片段提供的公开地址。
    if (raw.drop&&!tabular&&raw.html&&!/^https?:/i.test(source.trim())) {
      const holder=document.createElement('template')
      holder.innerHTML=raw.html
      const links=holder.content.querySelectorAll('a[href],img[src]')
      if (links.length===1) {
        const address=links[0].getAttribute('href')||links[0].getAttribute('src')||''
        if (/^https?:\/\//i.test(address) && (!source || source.trim()===links[0].textContent?.trim())) source=address
      }
    }
    if (!forceText && (raw.fromDraft||raw.refresh||!tabular&&(!raw.html||raw.drop))) {
      const entries=candidates(source,raw.refresh)
      if (entries.length) {queue(entries);if(!raw.text) write(source);return}
      if (/^\s*(?:[a-z][a-z0-9+.-]*:\/\/|https?:)/i.test(raw.text)) {tell('请检查网址是否完整。');edit(true);return}
    }
    try {
      const doc=localDocument(raw)
      const list=suggestions(doc,goal)
      setItems(list);setFocus(Math.max(0,list.findIndex(item=>item.chosen)))
      tell(doc.warning??'');edit(false)
    } catch(error) {
      tell(error instanceof Error?error.message:notTable)
      edit(true)
    }
  }
  useEffect(()=>{if(input.text||input.html||input.drop) read(input)},[input])
  function accept() {
    if(!chosen.length||chosen.length>slots) return
    try {add(chosen.map(item=>materialFile(item.doc,item.block,item.depth)))}
    catch(error) {tell(error instanceof Error?error.message:notTable)}
  }
  const current=items[focus]
  return <section className="wm-sheet" onKeyDown={event=>{if(event.key==='Escape') close()}}>
    <header><h2>添加网页材料</h2><button aria-label="关闭" onClick={close}>×</button></header>
    {links.length>0?<WebPages entries={links} slots={slots} goal={goal} add={add} close={close}
      back={input.refresh?undefined:()=>{queue([]);read({text:value,html:'',drop:false},true)}}
      write={()=>{queue([]);edit(true);tell('')}}/>:<>
    <main>
      {editing?<div className="wm-edit">
        <textarea autoFocus value={value} aria-label="网页材料" placeholder="粘贴公开网址、网页正文、表格或列表" onChange={e=>write(e.target.value)}
          onPaste={event=>{
            const data=webInput(event.clipboardData,false,true)
            if(!value.trim()&&data?.html) {
              event.preventDefault();write(data.text)
              read(/https?:\/\//i.test(data.text)&&!/<(?:table|article|ul|ol)[\s>]/i.test(data.html)?{...data,html:''}:data)
            }
          }} onDragOver={event=>event.preventDefault()} onDrop={event=>{
            event.preventDefault()
            const data=webInput(event.dataTransfer,true)
            if(data){write(data.text);read(data)}
          }}/>
        <button className="primary" disabled={!value.trim()} onClick={()=>read({text:value,html:'',drop:false})}>预览材料</button>
      </div>:<>
        <div className="wm-choices">{items.map((item,i)=>
          <div key={i} className={i===focus?'wm-current':''}>
            <input type="checkbox" checked={item.chosen} aria-label={'选用 '+item.block.title} onChange={()=>{
              setFocus(i);setItems(items.map((p,n)=>n===i?{...p,chosen:!p.chosen}:p))
            }}/>
            <button aria-pressed={i===focus} onClick={()=>setFocus(i)}>{item.block.title}</button>
          </div>)}</div>
        {current&&<Preview key={focus} item={current} change={depth=>setItems(items.map((p,i)=>i===focus?{...p,depth}:p))}/>}
      </>}
      {notice&&<p role="alert">{notice}</p>}
    </main>
    <footer>
      {!editing&&<button onClick={()=>{tell('');edit(true)}}>重新粘贴</button>}
      <small>本机处理 · 可再添加 {slots} 份</small>
      <button onClick={close}>取消</button>
      <button className="primary" disabled={editing||!chosen.length||chosen.length>slots} onClick={accept}>加入草稿 ({editing?0:chosen.length})</button>
    </footer></>}
  </section>
}
