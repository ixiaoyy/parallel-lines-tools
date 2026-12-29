import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {expired,listenForClips,webLabel} from './webCapture'
import './web-capture.css'

type Props={disabled:boolean;english:boolean;manual:()=>void;urls:boolean;long:boolean;previous:number
  read:()=>void;refresh:()=>void;append:(file:File)=>boolean}

/** 当前视图挂载且未处理时才接收；切换到目录、发出消息或开启另一任务就撤销。 */
export function WebReceiver({disabled,english,manual,urls,long,previous,read,refresh,append}:Props) {
  const stop=useRef<()=>void>()
  const add=useRef(append)
  const [code,show]=useState('')
  const [invalid,failed]=useState(false)
  useLayoutEffect(()=>{add.current=append})
  useLayoutEffect(()=>{
    if(disabled) stop.current?.()
    return ()=>stop.current?.()
  },[disabled])
  function toggle() {
    if (stop.current) return stop.current()
    if (!document.documentElement.hasAttribute('data-pingx-clip')) {
      manual()
      return
    }
    failed(false)
    stop.current=listenForClips(file=>{
      if(document.querySelector('dialog[open]')) return false
      let accepted=false
      // 同一消息回执前完成草稿更新，连续投递不会用上一轮闭包覆盖新附件。
      flushSync(()=>{accepted=add.current(file)})
      return accepted
    },(id,bad)=>{
      failed(bad)
      show(id)
      if(!id) stop.current=undefined
    })
  }
  return <div className="fc-web-receive">
    {invalid?<span role="status">{english?'Choose the receiving draft again.':expired}</span>:
      code && <span role="status">{english?'File center':'文件处理中心'} · {code}　{english?'Use the extension within 10 minutes.':'去来源页点击扩展，可连续添加 10 分钟'}</span>}
    {urls||long?<button type="button" disabled={disabled} onClick={read}>{urls?(english?'Read pages':'读取网页'):(english?'Attach text':'作为材料')}</button>:
      previous>0&&<button type="button" disabled={disabled} onClick={refresh}>{english?'Refresh pages':'刷新已用网页'} ({previous})</button>}
    <button type="button" className="fc-installed" disabled={disabled} onClick={manual}>{english?'Paste excerpt':'粘贴网页'}</button>
    <button type="button" data-px-receive="" disabled={disabled} onClick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18m-9 3v5m-2-2 2 2 2-2"/></svg>
      {code?(english?'Stop receiving':'停止接收'):<><span className="fc-installed">{english?'Receive pages':'接收网页'}</span>
        <span className="fc-manual">{english?'Paste excerpt':'粘贴网页'}</span></>}
    </button>
  </div>
}

/** 展开本次原文，不访问来源站点或把文字作为 HTML 渲染。 */
export function WebClip({file,english}:{file:File;english:boolean}) {
  const [preview,setPreview]=useState('')
  const label=webLabel(file)
  if (!label) return null
  return <details className="fc-web-clip" onToggle={async e=>{
    const panel=e.currentTarget
    if (!panel.open) return setPreview('')
    try {
      const body=await file.text()
      if (panel.open) setPreview(body)
    } catch {setPreview(english?'Could not complete the operation. Check the files and try again.':'无法完成处理，请重新选择文件或重试。')}
  }}>
    <summary title={label}>{file.name}<small>{label.split('/')[0]}</small></summary>
    {preview && <pre>{preview}</pre>}
  </details>
}
