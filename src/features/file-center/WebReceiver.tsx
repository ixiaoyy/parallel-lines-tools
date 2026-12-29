import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {expired,listenForClips,pastedClip,webLabel} from './webCapture'
import './web-capture.css'

type Props={disabled:boolean;english:boolean;append:(file:File)=>boolean}

/** 当前视图挂载且未处理时才接收；切换到目录、发出消息或开启另一任务就撤销。 */
export function WebReceiver({disabled,english,append}:Props) {
  const paste=useRef<HTMLDialogElement>(null)
  const [body,write]=useState('')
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
      paste.current?.showModal()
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
    <dialog onCancel={()=>write('')} className="fc-web-paste" ref={paste} aria-label={english?'Paste excerpt':'粘贴网页'}>
      <h3>{english?'Paste excerpt':'粘贴网页'}</h3>
      <textarea rows={7} value={body} onChange={event=>write(event.target.value)}
        aria-label={english?'Text excerpt':'网页摘录'} placeholder={english?'Paste text to add it as material':'在这里粘贴选中的文字，仅作为材料'}/>
      {body.length>20000&&<p>{english?'Select a shorter excerpt.':'网页内容较多，请选择需要处理的部分。'}</p>}
      <footer>
        <button type="button" onClick={()=>{write('');paste.current?.close()}}>{english?'Cancel':'取消'}</button>
        <button type="button" disabled={disabled||!body.trim()||body.length>20000} onClick={()=>{
          const file=pastedClip(body)
          if (file&&append(file)) {write('');paste.current?.close()}
        }}>{english?'Add to draft':'添加到草稿'}</button>
      </footer>
    </dialog>
    {invalid?<span role="status">{english?'Choose the receiving draft again.':expired}</span>:
      code && <span role="status">{english?'File center':'文件处理中心'} · {code}　{english?'Use the extension within 10 minutes.':'去来源页点击扩展，可连续添加 10 分钟'}</span>}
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
