import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {chooseDirectory,directorySource,type Added} from './folderSource'
import type {Source} from './FolderPicker'
import './folder-picker.css'

const FolderPicker=lazy(()=>import('./FolderPicker'))
type Props={draft:string;previous:string;english:boolean;disabled:boolean;add:(value:Added)=>void}

/** 仅显式点击申请只读权限。取消、离开或切换任务不追加尚未确认的材料。 */
export default function FolderButton({draft,previous,english,disabled,add}:Props) {
  const [current,setCurrent]=useState<Source|string>()
  const dialog=useRef<HTMLDialogElement>(null)
  const seq=useRef(0)
  const release=useRef<()=>void>()
  const latest=useRef({disabled,draft,add})
  latest.current={disabled,draft,add}
  const title=english?'Choose folder':'选择文件夹'
  function close() {
    seq.current++
    release.current?.()
    release.current=undefined
    dialog.current?.close()
    setCurrent(undefined)
  }
  useEffect(()=>{
    if (current) dialog.current?.showModal()
    return ()=>{ dialog.current?.close() }
  },[current])
  useEffect(()=>{
    window.addEventListener('pagehide',close)
    return ()=>{seq.current++;release.current?.();window.removeEventListener('pagehide',close)}
  },[])
  async function open() {
    const key=++seq.current
    const valid=()=>key===seq.current&&!latest.current.disabled&&draft===latest.current.draft
    const root=await chooseDirectory()
    if (!valid()||!root) return
    if (root==='unsupported') return setCurrent(english?'Choose multiple files instead.':'当前浏览器不支持直接选择文件夹，可以改为选择多个文件。')
    if (root==='denied') return setCurrent(english?'Choose the folder again to restore access.':'无法继续访问这个文件夹，请重新选择。')
    const reader=directorySource(root)
    release.current=reader.close
    setCurrent({
      name:root.name,next:reader.next,close,
      async accept(value) {
        const result=await reader.select(value)
        if (valid()) latest.current.add(result)
        if (key===seq.current) close()
      }
    })
    // 扫描器只存在于本次选择器闭包，不在任务规则或浏览器存储中保留目录。
  }
  return <>
    <button type="button" className="fc-attach fc-folder" disabled={disabled} onClick={open} title={title} aria-label={title}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>
      <span>{title}</span>
    </button>
    {current && createPortal(<dialog ref={dialog} className="pf-modal" aria-label={title} onCancel={close}
      onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
      {typeof current==='string'?<div className="px-folder"><header><p role="alert">{current}</p><button type="button" onClick={close}>{english?'Close':'关闭'}</button></header></div>:
        <Suspense fallback={<button type="button" onClick={close}>{english?'Cancel':'取消'}</button>}>
          <FolderPicker source={current} draft={draft} previous={previous} english={english}/>
        </Suspense>}
    </dialog>,document.body)}
  </>
}
